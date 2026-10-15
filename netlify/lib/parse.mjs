/* Reading Kuda credit alert emails. If a field comes out blank for your emails, adjust PARSE. */
export const PARSE = {
  session: [
    /(?:session\s*id|transaction\s*(?:id|reference|ref(?:erence)?)|txn\s*(?:id|ref)|reference(?:\s*(?:no|number))?)\s*[:#\-]?\s*([A-Za-z0-9\-]{8,40})/i,
    /\b(\d{20,32})\b/
  ],
  sender: [
    /(?:sender(?:'s)?(?:\s*name)?|received\s+from|sent\s+by|credited\s+(?:to\s+your\s+account\s+)?by)\s*[:\-]?\s*([A-Za-z][A-Za-z .,'\-]{2,59}?)(?=\s*(?:\.|,|\n|\r|narration|description|remark|session|reference|transaction|on\s|\d|$))/i,
    /\bfrom\s+([A-Za-z][A-Za-z .'\-]{2,59}?)(?=\s*(?:\.|,|\n|\r|narration|description|remark|session|reference|transaction|on\s|\d|$))/i
  ],
  narration: [/(?:narration|description|remark|note)\s*[:\-]?\s*([^\n\r]{1,120})/i]
};

export const norm = (s) => String(s || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
export const num = (s) => Number(String(s).replace(/[^0-9.]/g, "")) || 0;
export const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const pick = (text, patterns) => { for (const re of patterns) { const m = text.match(re); if (m && m[1]) return m[1]; } return ""; };
const tokens = (s) => String(s || "").toUpperCase().replace(/[^A-Z ]/g, " ").split(/\s+/).filter((w) => w.length > 1);
export function nameSim(a, b) {
  const x = tokens(a), y = tokens(b); if (!x.length || !y.length) return 0;
  return x.filter((w) => y.includes(w)).length / Math.min(x.length, y.length);
}
function firstAmount(text) {
  const re = /(?:\u20A6|NGN\s?|\bN(?=\d))\s?(\d{1,3}(?:,\d{3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)/gi; let m;
  while ((m = re.exec(text))) {
    if (/balance|fee|charge|stamp|vat|limit/i.test(text.slice(Math.max(0, m.index - 25), m.index))) continue;
    return num(m[1]);
  }
  return 0;
}
export function parseAlert(subject, body, date) {
  const text = (String(subject || "") + "\n" + String(body || "")).replace(/\u00a0/g, " ");
  const credit = /credit|received|sent you|money in|deposit|transfer from|inward/i.test(text);
  const debit = /debit(?:ed)? alert|you sent|you transferred|payment to|transfer to|outward/i.test(text);
  if (!credit || (debit && !/credit(?:ed)? alert|received|money in|sent you/i.test(text))) return null;
  const amount = firstAmount(text); if (!amount) return null;
  return {
    sessionId: pick(text, PARSE.session), amount,
    sender: pick(text, PARSE.sender).replace(/\s+/g, " ").trim(), narration: pick(text, PARSE.narration).trim(),
    time: date || new Date()
  };
}

