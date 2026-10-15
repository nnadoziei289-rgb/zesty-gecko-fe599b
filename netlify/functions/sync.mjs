/* Runs every minute: read new Kuda alert emails into the ledger, and retry any receipt emails that failed. */
import { getRuntime } from "../lib/runtime.mjs";

export default async () => {
  const { core } = await getRuntime();
  try { const n = await core.sync(); if (n) console.log("recorded " + n + " new transfer(s)"); } catch (e) { console.error("alert sync failed: " + e.message); }
  try { const n = await core.retryReceipts(Date.now() + 15000); if (n) console.log("sent " + n + " receipt(s)"); } catch (e) { console.error("receipt retry failed: " + e.message); }
};

export const config = { schedule: "* * * * *" };
