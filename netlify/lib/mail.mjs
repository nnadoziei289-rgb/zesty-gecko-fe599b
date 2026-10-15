/* Email, both ways. Sending receipts uses SMTP; reading your Kuda alerts uses IMAP.
   A Gmail address with an App Password works for both. The libraries load only when needed. */
export function createMailer(env) {
  const ready = !!(env.SMTP_HOST && env.SMTP_USER && env.SMTP_PASS);
  const imapUser = env.IMAP_USER || env.SMTP_USER, imapPass = env.IMAP_PASS || env.SMTP_PASS;
  const imapReady = !!(env.IMAP_HOST && imapUser && imapPass);
  let transport = null;

  return {
    ready, imapReady,
    async send(m) {
      if (!ready) throw new Error("SMTP is not configured");
      if (!transport) {
        const nodemailer = (await import("nodemailer")).default;
        transport = nodemailer.createTransport({
          host: env.SMTP_HOST, port: Number(env.SMTP_PORT || 465), secure: String(env.SMTP_SECURE || "true") !== "false",
          auth: { user: env.SMTP_USER, pass: env.SMTP_PASS }
        });
      }
      await transport.sendMail({
        from: `"${m.name || env.SCHOOL_NAME || "The King's Academy"}" <${env.SMTP_FROM || env.SMTP_USER}>`,
        to: m.to, subject: m.subject, html: m.html, text: m.text, replyTo: m.replyTo
      });
    },

    /* Returns the Kuda alert emails that arrived after the last one we saw: { messages: [{ id, subject, body, date }], lastUid } */
    async fetchAlerts(afterUid = 0) {
      if (!imapReady) return { messages: [], lastUid: afterUid };
      const { ImapFlow } = await import("imapflow");
      const { simpleParser } = await import("mailparser");
      const client = new ImapFlow({ host: env.IMAP_HOST, port: Number(env.IMAP_PORT || 993), secure: true, logger: false, auth: { user: imapUser, pass: imapPass } });
      const messages = []; let lastUid = afterUid;
      await client.connect();
      const lock = await client.getMailboxLock("INBOX");
      try {
        const from = env.ALERT_FROM || "kuda";
        const query = afterUid ? { uid: `${afterUid + 1}:*`, from } : { since: new Date(Date.now() - (Number(env.ALERT_DAYS) || 3) * 86400000), from };
        const uids = ((await client.search(query, { uid: true })) || []).filter((u) => u > afterUid).sort((a, b) => a - b).slice(0, 25);
        for (const uid of uids) {
          const msg = await client.fetchOne(uid, { source: true }, { uid: true });
          const parsed = await simpleParser(msg.source);
          messages.push({ id: parsed.messageId || "uid-" + uid, subject: parsed.subject || "", body: parsed.text || "", date: parsed.date || new Date() });
          lastUid = Math.max(lastUid, uid);
        }
      } finally { lock.release(); await client.logout().catch(() => {}); }
      return { messages, lastUid };
    }
  };
}
