/* Wires the pieces together once per function instance. Settings come from Netlify's environment variables. */
import { createDb } from "./db.mjs";
import { createCore } from "./core.mjs";
import { createMailer } from "./mail.mjs";

export const env = new Proxy({}, {
  get(_, k) {
    if (typeof k !== "string") return undefined;
    try { const v = globalThis.Netlify && Netlify.env && Netlify.env.get(k); if (v !== undefined && v !== null) return v; } catch (e) { /* fall through */ }
    return process.env[k];
  }
});

let cached = null;
export function setRuntimeForTests(rt) { cached = rt; }
export async function getRuntime() {
  if (cached) return cached;
  const { getStore } = await import("@netlify/blobs");
  const db = createDb(getStore({ name: "ka-ledger", consistency: "strong" }));
  const core = createCore({ db, env, mailer: createMailer(env), log: (m) => console.log(m) });
  cached = { core, env, db };
  return cached;
}
