/* The payment brain for the Netlify version: the website's own transaction verification tool.
   It reads your Kuda alert emails into a ledger, then matches the transaction ID a student submits.
   Netlify's storage has no transactions, so every slot, transfer and payment is its own record,
   changed only with atomic conditional writes (onlyIfNew / onlyIfMatch). That is what keeps the
   20-slot limit and the "one transfer, one person" rule correct when two people act at once. */
import crypto from "node:crypto";
import { parseAlert, norm, num, esc, nameSim } from "./parse.mjs";

const DAY_OK = /^\d{4}-\d{2}-\d{2}$/, MONTH_OK = /^\d{4}-\d{2}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const withTimeout = (p, ms) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timed out")), ms))]);
const clean = (s, n = 100) => String(s == null ? "" : s).replace(/[\u0000-\u001f]/g, " ").trim().slice(0, n);
const rand = () => crypto.randomBytes(4).toString("hex");
const hash = (s) => crypto.createHash("sha1").update(String(s)).digest("hex").slice(0, 16);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

export function createCore({ db, env = {}, mailer, paystack, now = () => Date.now(), log = () => {} }) {
  const CAP = +env.CAP || 20, HOLD_MS = (+env.HOLD_SECONDS || 600) * 1000;
  const PRICE = { sunday: +env.PRICE_SUNDAY || 1500, weekday: +env.PRICE_WEEKDAY || 16000 };
  const MAX_AGE_MS = (+env.MAX_AGE_HOURS || 72) * 3600000;
  const SOFT = env.ALLOW_SOFT_MATCH !== "false";
  const MAX_FAILED = +env.MAX_FAILED_CLAIMS_PER_HOUR || 10, MAX_EMAIL_TRIES = 8;
  const SCHOOL = env.SCHOOL_NAME || "The King's Academy";
  const CLASS_INFO = {
    sunday:  { label: "Sunday class",    time: env.SUNDAY_TIME || "2:00 PM to 4:00 PM" },
    weekday: { label: "Weekday classes", time: env.WEEKDAY_TIME || "7:30 PM to 9:30 PM, Monday, Wednesday, Friday and Sunday" }
  };
  const links = (klass) => ({ formUrl: env.FORM_URL || "", whatsappUrl: env.WHATSAPP_GROUP || "", jitsiUrl: (klass === "sunday" ? env.JITSI_SUNDAY : env.JITSI_WEEKDAY) || "" });
  const K = {
    slot: (date, n) => `slot/${date}/${String(n).padStart(2, "0")}`,
    paid: (ref) => `paid/${ref}`, pending: (ref) => `pending/${ref}`, receipt: (ref) => `receipt/${ref}`,
    transfer: (key) => `transfer/${key}`, state: "state/imap",
    attempt: (email, t) => `attempt/${hash(email)}/${String(t).padStart(14, "0")}-${rand()}`,
    email: () => `email/${String(now()).padStart(14, "0")}-${rand()}`
  };
  const dateOk = (klass, d) => klass === "sunday" ? DAY_OK.test(String(d)) : MONTH_OK.test(String(d));

  /* ---------- best-effort note to the owner ---------- */
  async function notifyAdmin(subject, body) {
    if (!env.ADMIN_EMAIL || !mailer || !mailer.ready) return;
    try { await withTimeout(mailer.send({ to: env.ADMIN_EMAIL, subject: SCHOOL + ": " + subject, text: body, name: SCHOOL }), 4000); } catch (e) { log("admin email failed: " + e.message); }
  }

  /* ================= slots: one record each, slot/<date>/<01..CAP> ================= */
  async function snapshot(date) {
    return Promise.all(Array.from({ length: CAP }, async (_, i) => { const key = K.slot(date, i + 1); return { key, rec: await db.get(key) }; }));
  }
  const isFree = (rec, t) => !rec || (rec.data.state === "HELD" && (!rec.data.token || rec.data.expiresMs <= t));
  const write = (s, value) => s.rec ? db.putIf(s.key, value, s.rec.etag) : db.putNew(s.key, value);
  const RETRIES = 25;                         // when many people collide, each retry picks a different free slot

  async function hold(p, t) {
    if (!DAY_OK.test(String(p.date)) || !p.token) return { ok: false, reason: "invalid" };
    const token = clean(p.token, 80), value = { state: "HELD", token, expiresMs: t + HOLD_MS };
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      const snap = await snapshot(p.date);
      const mine = snap.find((s) => s.rec && s.rec.data.state === "HELD" && s.rec.data.token === token);
      if (mine) { if (await write(mine, value)) return { ok: true, secondsLeft: HOLD_MS / 1000 }; }
      else {
        const free = snap.filter((s) => isFree(s.rec, t));
        if (!free.length) return { ok: false, reason: "full" };
        if (await write(pick(free), value)) return { ok: true, secondsLeft: HOLD_MS / 1000 };
      }
      await sleep(Math.random() * 25);
    }
    return { ok: false, reason: "busy" };
  }
  async function release(p) {
    if (!DAY_OK.test(String(p.date)) || !p.token) return { ok: true };
    for (let attempt = 0; attempt < 5; attempt++) {
      const mine = (await snapshot(p.date)).find((s) => s.rec && s.rec.data.state === "HELD" && s.rec.data.token === p.token);
      if (!mine || await write(mine, { state: "HELD", token: "", expiresMs: 0 })) break;
    }
    return { ok: true };
  }
  async function status(p, t) {
    if (!DAY_OK.test(String(p.date))) return { ok: false, reason: "invalid" };
    const snap = await snapshot(p.date);
    return { ok: true, taken: snap.filter((s) => s.rec && s.rec.data.state === "PAID").length, held: snap.filter((s) => s.rec && s.rec.data.state === "HELD" && s.rec.data.token && s.rec.data.expiresMs > t).length };
  }
  /* A paying student gets their own held slot if they still have it, otherwise any free one.
     Returns { key }, { full: true } (truly no room) or { busy: true } (too many collisions, safe to retry). */
  async function takeSlot(date, token, ref, t) {
    for (let attempt = 0; attempt < RETRIES; attempt++) {
      const snap = await snapshot(date);
      const done = snap.find((s) => s.rec && s.rec.data.state === "PAID" && s.rec.data.ref === ref);
      if (done) return { key: done.key };
      const mine = token && snap.find((s) => s.rec && s.rec.data.state === "HELD" && s.rec.data.token === token);
      let target = mine;
      if (!target) { const free = snap.filter((s) => isFree(s.rec, t)); if (!free.length) return { full: true }; target = pick(free); }
      if (await write(target, { state: "PAID", ref, token: "", expiresMs: 0 })) return { key: target.key };
      await sleep(Math.random() * 25);
    }
    return { busy: true };
  }

  /* ================= receipt email: sent once, retried every minute by the scheduled function ================= */
  function receiptContent(rec, l) {
    const c = CLASS_INFO[rec.class], subject = `${SCHOOL}: payment confirmed for the ${c.label}`;
    const pretty = DAY_OK.test(String(rec.date)) ? new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "Africa/Lagos" }).format(new Date(rec.date + "T12:00:00Z")) : "";
    const when = rec.class === "sunday" && pretty ? `${pretty}, ${c.time}` : c.time;
    const btn = (url, label, bg) => url ? `<p><a href="${esc(url)}" style="display:inline-block;padding:12px 18px;background:${bg};color:#fff;text-decoration:none;font-weight:bold;border-radius:3px">${label}</a></p>` : "";
    const html = `<div style="font-family:Arial,sans-serif;max-width:520px;margin:auto;color:#0F1730"><div style="background:#0E1A45;color:#E2C26E;padding:18px 22px;font-size:20px;font-weight:bold">${esc(SCHOOL)}</div><div style="padding:22px;border:1px solid #DADFEE;border-top:0"><p>Hello ${esc(rec.name)},</p><p>Your payment has been verified. You are in.</p><table style="border-collapse:collapse;width:100%"><tr><td style="padding:6px 0;color:#4F5A7A">Class</td><td><b>${esc(c.label)}</b></td></tr><tr><td style="padding:6px 0;color:#4F5A7A">When</td><td><b>${esc(when)}</b></td></tr><tr><td style="padding:6px 0;color:#4F5A7A">Amount</td><td><b>&#8358;${Number(rec.amount).toLocaleString("en-NG")}</b></td></tr><tr><td style="padding:6px 0;color:#4F5A7A">Reference</td><td><b>${esc(rec.ref)}</b></td></tr></table><p>The class takes place in the WhatsApp group.</p>${btn(l.whatsappUrl, "Join the WhatsApp class group", "#1D2F78")}${btn(l.formUrl, "Fill in the booking form", "#B8923A")}${l.jitsiUrl ? `<p style="color:#4F5A7A">Backup link if the group is too crowded: <a href="${esc(l.jitsiUrl)}">Jitsi Meet</a></p>` : ""}<p style="color:#4F5A7A;font-size:13px">Keep this email as your receipt.</p></div></div>`;
    const text = `Hello ${rec.name}, your payment is verified. ${c.label}: ${when}. Amount ${rec.amount}. Reference ${rec.ref}.` + (l.whatsappUrl ? ` WhatsApp group: ${l.whatsappUrl}` : "") + (l.formUrl ? ` Booking form: ${l.formUrl}` : "");
    return { subject, html, text };
  }
  async function setPaid(ref, change) {
    for (let i = 0; i < 5; i++) {
      const cur = await db.get(K.paid(ref)); if (!cur) return null;
      const next = Object.assign({}, cur.data, change(cur.data));
      if (await db.putIf(K.paid(ref), next, cur.etag)) return next;
    }
    return null;
  }
  async function ensureReceipt(rec, timeoutMs = 4000) {
    if (rec.emailStatus === "SENT") return { sent: true, queued: false };
    if (rec.emailStatus === "FAILED" || !mailer || !mailer.ready || !rec.email) return { sent: false, queued: false };
    const t = now(), key = K.receipt(rec.ref);
    if (!(await db.putNew(key, { at: t }))) {                    // someone else is sending it right now
      const c = await db.get(key);
      if (!c || t - c.data.at < 120000 || !(await db.putIf(key, { at: t }, c.etag))) return { sent: false, queued: true };
    }
    const { subject, html, text } = receiptContent(rec, links(rec.class));
    try {
      await withTimeout(mailer.send({ to: rec.email, subject, html, text, name: SCHOOL, replyTo: env.ADMIN_EMAIL || undefined }), timeoutMs);
      await setPaid(rec.ref, () => ({ emailStatus: "SENT" })); await db.remove(K.pending(rec.ref));
      await db.put(K.email(), { time: new Date(now()).toISOString(), to: rec.email, subject, status: "SENT" });
      return { sent: true, queued: false };
    } catch (e) {
      const upd = await setPaid(rec.ref, (d) => ({ emailTries: (d.emailTries || 0) + 1, emailStatus: (d.emailTries || 0) + 1 >= MAX_EMAIL_TRIES ? "FAILED" : "PENDING" }));
      if (upd && upd.emailStatus === "FAILED") await db.remove(K.pending(rec.ref));
      await db.put(K.email(), { time: new Date(now()).toISOString(), to: rec.email, subject, status: "FAILED: " + e.message });
      await db.remove(key);
      return { sent: false, queued: !upd || upd.emailStatus !== "FAILED" };
    }
  }
  async function retryReceipts(deadline = now() + 20000) {          // called every minute by the scheduled function
    let sent = 0;
    for (const k of await db.list("pending/")) {
      if (now() > deadline) break;
      const r = await db.get(K.paid(k.slice("pending/".length)));
      if (!r) { await db.remove(k); continue; }
      if ((await ensureReceipt(r.data, 6000)).sent) sent++;
    }
    return sent;
  }

  /* ================= giving access after a verified payment ================= */
  async function finish(rec) {
    if (rec.status !== "PAID") return { ok: false, reason: "full", ref: rec.ref };
    const e = await ensureReceipt(rec);
    return Object.assign({ ok: true, ref: rec.ref, emailed: e.sent, emailQueued: e.queued }, links(rec.class));
  }
  async function grant(klass, date, who, ref, txn, amount, token, t) {
    const existing = await db.get(K.paid(ref));
    if (existing) return finish(existing.data);                      // already granted: safe to ask again
    if (!dateOk(klass, date)) return { ok: false, reason: "invalid" };
    const rec = { ref, class: klass, date, name: clean(who.name), email: who.email, phone: clean(who.phone, 40), status: "PAID", time: new Date(t).toISOString(), method: "transfer", txn, amount, slot: "", emailStatus: "PENDING", emailTries: 0 };
    if (klass === "sunday") {
      const s = await takeSlot(date, token, ref, t);
      if (s.busy) return { ok: false, reason: "busy" };                // nothing was recorded: the student can simply try again
      if (s.full) {
        rec.status = "OVER CAP - REFUND"; await db.putNew(K.paid(ref), rec);
        await notifyAdmin("Refund needed: class full", `${rec.name} <${rec.email}> paid ${amount} (${ref}) but the Sunday class on ${date} was already full.`);
        return { ok: false, reason: "full", ref };
      }
      rec.slot = s.key;
    }
    await db.put(K.pending(ref), { at: t });
    if (!(await db.putNew(K.paid(ref), rec))) { const r = await db.get(K.paid(ref)); return r ? finish(r.data) : { ok: false, reason: "error" }; }
    return finish(rec);
  }

  /* ================= the ledger: Kuda alert emails -> transfer/<key> records ================= */
  async function sync() {
    if (!mailer || !mailer.fetchAlerts) return 0;
    const st = await db.get(K.state), after = st ? st.data.lastUid || 0 : 0;
    const { messages, lastUid } = await mailer.fetchAlerts(after);
    let added = 0;
    for (const m of messages) {
      const a = parseAlert(m.subject, m.body, m.date); if (!a) continue;
      const sid = norm(a.sessionId), key = K.transfer(sid ? "S-" + sid : "M-" + hash(m.id));
      const rec = { sessionId: a.sessionId, amount: a.amount, sender: a.sender, narration: a.narration, time: new Date(a.time).toISOString(), gmailId: String(m.id), status: "UNCLAIMED", claimedRef: "", claimedBy: "", claimedAt: "", note: "" };
      if (await db.putNew(key, rec)) added++;                         // putNew makes repeats and duplicate alerts harmless
    }
    if (lastUid && lastUid > after) await db.put(K.state, { lastUid });
    return added;
  }
  async function addTransfer(a) {                                      // owner adds a transfer the alerts missed
    const sid = norm(a.txn), key = K.transfer(sid ? "S-" + sid : "M-manual-" + rand());
    const ok = await db.putNew(key, { sessionId: clean(a.txn), amount: num(a.amount), sender: clean(a.sender), narration: clean(a.narration || "added by hand", 120), time: new Date(a.time || now()).toISOString(), gmailId: "manual", status: "UNCLAIMED", claimedRef: "", claimedBy: "", claimedAt: "", note: "added by hand" });
    return ok ? { ok: true, key } : { ok: false, reason: "exists" };
  }

  /* ================= matching ================= */
  async function findTransfer(txn, sender, price, t) {
    let key = K.transfer("S-" + txn), rec = await db.get(key);
    if (rec) return { key, rec, how: "id" };
    if (txn.length >= 10) {                                            // allow a partly copied ID, if it points to exactly one transfer
      const hits = (await db.list("transfer/S-")).filter((k) => { const sid = k.slice("transfer/S-".length); return sid.length >= 10 && (sid.endsWith(txn) || txn.endsWith(sid)); });
      if (hits.length === 1) { rec = await db.get(hits[0]); if (rec) return { key: hits[0], rec, how: "id" }; }
    }
    if (!SOFT || !sender) return null;
    const cands = [];                                                  // alerts with no ID: match on amount + sender name + age
    for (const k of await db.list("transfer/M-")) {
      const r = await db.get(k); if (!r) continue; const d = r.data;
      if (d.status !== "UNCLAIMED" || num(d.amount) < price || t - new Date(d.time).getTime() > MAX_AGE_MS) continue;
      if (nameSim(sender, d.sender) >= 0.6) cands.push({ key: k, rec: r });
    }
    return cands.length === 1 ? Object.assign({ how: "name+amount" }, cands[0]) : null;
  }
  async function failedCount(email, t) {
    return (await db.list(`attempt/${hash(email)}/`)).filter((k) => t - Number(k.split("/")[2].split("-")[0]) < 3600000).length;
  }
  async function fail(email, reason, t, extra) { await db.put(K.attempt(email, t), { email, reason, time: new Date(t).toISOString() }); return Object.assign({ ok: false, reason }, extra || {}); }

  async function claim(p, t) {
    const klass = p.klass; if (!PRICE[klass]) return { ok: false, reason: "unknown" };
    const email = clean(p.email, 120).toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { ok: false, reason: "invalid" };
    if (await failedCount(email, t) >= MAX_FAILED) return { ok: false, reason: "too_many" };
    const txn = norm(p.txn).slice(0, 80);
    if (txn.length < 6) return fail(email, "invalid", t);
    try { await withTimeout(sync(), 4000); } catch (e) { log("sync before claim failed: " + e.message); }

    const price = PRICE[klass], m = await findTransfer(txn, p.sender, price, t);
    if (!m) return fail(email, "not_found", t);
    const d = m.rec.data, ref = "TRF-" + (norm(d.sessionId) || m.key.replace(/^transfer\/M-/, "").slice(-10).toUpperCase());
    const who = { name: p.name, email, phone: p.phone };
    if (d.status === "CLAIMED") {
      if (String(d.claimedBy).toLowerCase() === email) return grant(klass, p.date, who, ref, txn, num(d.amount), p.token, t);   // same person again, or recovering from an interruption
      await notifyAdmin("Duplicate transaction ID attempt", `${email} tried to use transaction ${txn}, already claimed by ${d.claimedBy}.`);
      return fail(email, "duplicate", t);
    }
    if (d.status !== "UNCLAIMED") return fail(email, "duplicate", t);
    if (t - new Date(d.time).getTime() > MAX_AGE_MS) return fail(email, "too_old", t);
    const paid = num(d.amount);
    if (paid < price) return fail(email, "underpaid", t, { found: paid, price });

    const notes = [];
    if (paid > price) notes.push("overpaid by " + (paid - price));
    if (m.how !== "id") notes.push("matched by name and amount");
    else if (p.sender && d.sender && nameSim(p.sender, d.sender) < 0.3) notes.push("sender name differs: bank says " + d.sender);
    /* The atomic step: exactly one request can flip this transfer from UNCLAIMED to CLAIMED. */
    const won = await db.putIf(m.key, Object.assign({}, d, { status: "CLAIMED", claimedRef: ref, claimedBy: email, claimedAt: new Date(t).toISOString(), note: notes.join("; ") }), m.rec.etag);
    if (!won) {
      const again = await db.get(m.key);
      if (again && String(again.data.claimedBy).toLowerCase() === email) return grant(klass, p.date, who, ref, txn, paid, p.token, t);
      return fail(email, "duplicate", t);
    }
    const res = await grant(klass, p.date, who, ref, txn, paid, p.token, t);
    if (!res.ok && res.reason === "full") await db.putIf(m.key, Object.assign({}, d, { status: "CLAIMED", claimedRef: ref, claimedBy: email, claimedAt: new Date(t).toISOString(), note: "CLASS FULL - REFUND; " + notes.join("; ") }), (await db.get(m.key)).etag);
    if (notes.length) await notifyAdmin("Transfer needs a quick look", `${email} / ${ref}: ${notes.join("; ")}`);
    return res;
  }

  /* ================= the public entry point used by the website ================= */
  async function handle(p) {
    const t = now();
    switch (p.action) {
      case "status":  return status(p, t);
      case "hold":    return hold(p, t);
      case "release": return release(p);
      case "claim":   return claim(p, t);
    }
    return { ok: false, reason: "unknown" };
  }

  /* ================= Excel export for the owner ================= */
  async function many(keys, limit = 12) {
    const out = []; let i = 0;
    await Promise.all(Array.from({ length: Math.min(limit, keys.length) }, async () => { while (i < keys.length) { const k = keys[i++]; const r = await db.get(k); if (r) out.push({ key: k, data: r.data }); } }));
    return out;
  }
  async function ledgerSheets() {
    const paid = (await many(await db.list("paid/"))).map((x) => x.data).sort((a, b) => String(a.time).localeCompare(String(b.time)));
    const transfers = (await many(await db.list("transfer/"))).sort((a, b) => String(a.data.time).localeCompare(String(b.data.time)));
    const slots = (await many(await db.list("slot/"))).filter((x) => x.data.state === "PAID" || (x.data.token && x.data.expiresMs > now())).sort((a, b) => a.key.localeCompare(b.key));
    const emails = (await many(await db.list("email/"))).sort((a, b) => a.key.localeCompare(b.key)).slice(-500);
    return [
      { name: "Paid", rows: [["ref", "class", "date", "name", "email", "phone", "status", "time", "method", "txn", "amount", "slot", "emailStatus"], ...paid.map((r) => [r.ref, r.class, r.date, r.name, r.email, r.phone, r.status, r.time, r.method, r.txn, r.amount, r.slot, r.emailStatus])], numeric: [10], widths: [26, 10, 12, 22, 28, 16, 20, 26, 10, 34, 10, 18, 12] },
      { name: "Transfers", rows: [["key", "sessionId", "amount", "sender", "narration", "time", "status", "claimedRef", "claimedBy", "claimedAt", "note"], ...transfers.map((x) => [x.key.replace(/^transfer\//, ""), x.data.sessionId, x.data.amount, x.data.sender, x.data.narration, x.data.time, x.data.status, x.data.claimedRef, x.data.claimedBy, x.data.claimedAt, x.data.note])], numeric: [2], widths: [30, 34, 12, 26, 28, 26, 12, 26, 28, 26, 40] },
      { name: "Slots", rows: [["slot", "state", "token", "holdExpires", "ref"], ...slots.map((s) => [s.key.replace(/^slot\//, ""), s.data.state, s.data.token || "", s.data.expiresMs ? new Date(s.data.expiresMs).toISOString() : "", s.data.ref || ""])], widths: [18, 10, 30, 26, 26] },
      { name: "Emails", rows: [["time", "to", "subject", "status"], ...emails.map((e) => [e.data.time, e.data.to, e.data.subject, e.data.status])], widths: [26, 30, 52, 36] }
    ];
  }

  return { handle, sync, addTransfer, retryReceipts, ledgerSheets };
}
