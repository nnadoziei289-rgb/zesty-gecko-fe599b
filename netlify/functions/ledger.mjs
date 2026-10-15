/* Owner-only Excel download: https://YOUR-SITE/ledger.xlsx?key=YOUR_ADMIN_KEY */
import crypto from "node:crypto";
import { getRuntime } from "../lib/runtime.mjs";
import * as xlsx from "../lib/xlsx.mjs";

const same = (a, b) => { const x = Buffer.from(String(a)), y = Buffer.from(String(b)); return x.length === y.length && crypto.timingSafeEqual(x, y); };

export default async (req) => {
  const { core, env } = await getRuntime();
  const key = req.headers.get("x-admin-key") || new URL(req.url).searchParams.get("key") || "";
  const admin = env.ADMIN_KEY || "";
  if (!admin || !same(key, admin)) return new Response(JSON.stringify({ ok: false, reason: "forbidden" }), { status: 403, headers: { "Content-Type": "application/json" } });
  return new Response(xlsx.write(await core.ledgerSheets()), {
    status: 200,
    headers: { "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "Content-Disposition": 'attachment; filename="kings-academy-ledger.xlsx"', "Cache-Control": "no-store" }
  });
};

export const config = { path: "/ledger.xlsx" };
