// GET /api/audit?ca=<mint> → where a cause coin's creator fees and SOL went
import { audit, isAddr, send } from "./_lib.js";

export default async function handler(req, res) {
  const ca = String(req.query.ca || "").trim();
  if (!isAddr(ca)) return send(res, 400, { error: "Paste a Solana token address (CA)." });
  try {
    const out = await audit(ca);
    send(res, 200, out, "public, s-maxage=120, stale-while-revalidate=600");
  } catch (e) {
    send(res, e.code || 502, { error: e.code ? e.message : "Couldn't read the chain right now. Try again in a moment." });
  }
}
