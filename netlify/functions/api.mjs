/* The website talks to this: /api?action=status|hold|release|confirm */
import { getRuntime } from "../lib/runtime.mjs";

export default async (req) => {
  const { core, env } = await getRuntime();
  const origin = env.ALLOWED_ORIGIN;                       // only needed if the website lives on a different address
  const cors = origin ? { "Access-Control-Allow-Origin": origin } : {};
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: Object.assign({ "Access-Control-Allow-Methods": "GET, OPTIONS", "Access-Control-Max-Age": "86400" }, cors) });
  try {
    const p = Object.fromEntries(new URL(req.url).searchParams);
    return new Response(JSON.stringify(await core.handle(p)), { status: 200, headers: Object.assign({ "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" }, cors) });
  } catch (e) {
    console.error(e);
    return new Response(JSON.stringify({ ok: false, reason: "error" }), { status: 500, headers: Object.assign({ "Content-Type": "application/json" }, cors) });
  }
};

export const config = { path: "/api" };
