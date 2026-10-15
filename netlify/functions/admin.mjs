/* Owner-only tools. Add a transfer the alert emails missed, or read alerts right now:
     /admin/add-transfer?key=YOUR_ADMIN_KEY&amount=1500&sender=Ada%20Obi&txn=THE_TRANSACTION_ID
     /admin/sync?key=YOUR_ADMIN_KEY */
import crypto from "node:crypto";
import { getRuntime } from "../lib/runtime.mjs";

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };
const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

export default async (req) => {
  const { core, env } = await getRuntime();
  const u = new URL(req.url), p = Object.fromEntries(u.searchParams);
  const key = req.headers.get("x-admin-key") || p.key || "", admin = env.ADMIN_KEY || "";
  if (!admin || !same(key, admin)) return json({ ok: false, reason: "forbidden" }, 403);
  try {
    if (u.pathname === "/admin/sync") return json({ ok: true, added: await core.sync() });
    if (u.pathname === "/admin/add-transfer") return json(await core.addTransfer(p));
    return json({ ok: false, reason: "not_found" }, 404);
  } catch (e) { console.error(e); return json({ ok: false, reason: "error", message: String(e.message || e) }, 500); }
};

export const config = { path: "/admin/*" };
