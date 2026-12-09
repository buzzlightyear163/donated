// DONATED: server code. Finds a token's creator, reads the creator wallet's history from Solana,
// splits it into fee claims, sells and plain transfers out, and returns where the SOL went.
import crypto from "node:crypto";

// ---------- base58 + program addresses (no dependencies) ----------
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
export function b58decode(s) {
  let n = 0n; for (const c of s) { const i = B58.indexOf(c); if (i < 0) return null; n = n * 58n + BigInt(i); }
  const out = []; while (n > 0n) { out.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of s) { if (c === "1") out.unshift(0); else break; }
  return Uint8Array.from(out);
}
export function b58encode(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let s = ""; while (n > 0n) { s = B58[Number(n % 58n)] + s; n /= 58n; }
  for (const b of bytes) { if (b === 0) s = "1" + s; else break; }
  return s;
}
const P = 2n ** 255n - 19n;
const mpow = (b, e) => { let r = 1n; b %= P; while (e > 0n) { if (e & 1n) r = r * b % P; b = b * b % P; e >>= 1n; } return r; };
const D = (-121665n * mpow(121666n, P - 2n)) % P + P;
// true if 32 bytes decode to a point on ed25519 (a real key); program addresses must be off the curve
function onCurve(bytes) {
  let y = 0n; for (let i = 31; i >= 0; i--) y = (y << 8n) | BigInt(i === 31 ? bytes[i] & 0x7f : bytes[i]);
  y %= P;
  const y2 = y * y % P, u = (y2 - 1n + P) % P, v = (D * y2 + 1n) % P;
  const x2 = u * mpow(v, P - 2n) % P;
  return x2 === 0n || mpow(x2, (P - 1n) / 2n) === 1n;
}
export function findPda(seeds, programB58) {
  const prog = b58decode(programB58);
  for (let bump = 255; bump >= 0; bump--) {
    const h = crypto.createHash("sha256");
    for (const s of seeds) h.update(s);
    h.update(Uint8Array.of(bump)); h.update(prog); h.update(Buffer.from("ProgramDerivedAddress"));
    const out = h.digest();
    if (!onCurve(out)) return b58encode(out);
  }
  throw new Error("no program address");
}

export const PUMP = "6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P";
export const PUMP_AMM = "pAMMBay6oceH9fJKBRHGP5D4bD4sWpmSwMn52FMfXEA";
export const DBC = "dbcij3LWUppWqq96dh6gJWwBifmcGfLSB5D4DuSMaqN";
export const LAUNCHLAB = "LanMV9sAd7wArD4vJFi2qDdfnVhFxYSUg6eADduJ3uj";
export const WSOL = "So11111111111111111111111111111111111111112";
// programs whose SOL payouts to the creator count as creator-fee claims
const FEE_PROGRAMS = {
  [PUMP]: "pump.fun", [PUMP_AMM]: "PumpSwap", pfeeUxB6jkeY1Hxd7CsFCAjcbHA9rWtchMGdZ6VojVZ: "pump.fun fees",
  [DBC]: "Meteora DBC", cpamdpZCGKUy5JxQXB4dcpGPiikHawvSWAd6mEn1sGG: "Meteora DAMM", [LAUNCHLAB]: "Raydium LaunchLab",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "Raydium CPMM",
};
// programs that don't make a transaction a trade (plain transfers use only these)
const PLAIN = new Set(["11111111111111111111111111111111", "ComputeBudget111111111111111111111111111111", "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA",
  "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb", "ATokenGPvbdGVxr1b2hvZbsjzkd7W9h1kU8yScbVXKNh", "MemoSq4gqABAXKb96qnH8TysNcWxMyWCqXgDLGmfcHr", "Memo1UhkJRfHyvLMcVucJwxXeuD728EqVDDwQDxFMNo"]);

// Causes we have receipts for. A row here is what lets a coin show "Receipts linked".
// wallet = where the project's gift-sized SOL goes; gifts/usd = what its own tracker lists, as of asOf.
export const RECEIPTS = {
  h649hRTwuLGWh68BzEq8EZqburVdLoiX8ckRcV3pump: {
    cause: "Family fundraiser (GoFundMe)", tracker: "https://justiceforliang.xyz/",
    wallet: "89QE1UnhkqKoEV8wANSFuiwuCmVkozatRuCscqmRdpVx", gifts: 22, usd: 10760, asOf: "2026-12-08",
    note: "Gift receipts are listed with GoFundMe receipt numbers on the project's own tracker. The gift-sized SOL sits in a private wallet, so the last hop is receipt-backed, not on-chain.",
  },
};
// Wallets that belong to a verified charity rail (fills "Verified on-chain"). Add addresses as they're confirmed.
export const VERIFIED_CAUSE_WALLETS = {};

export const isAddr = s => typeof s === "string" && /^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(s) && b58decode(s)?.length === 32;
const pda = (seeds, program) => findPda(seeds, program);

// ---------- RPC (Helius if a key is set, public RPC otherwise) ----------
const HISTORY = new Set(["getSignaturesForAddress", "getTransaction"]);
function heliusUrl() {
  const v = (process.env.HELIUS_RPC_URL || process.env.HELIUS_API_KEY || process.env.Donated || process.env.DONATED || "").trim();
  return !v ? null : /^https?:\/\//.test(v) ? v : `https://mainnet.helius-rpc.com/?api-key=${v}`;
}
export const rpcSource = () => (heliusUrl() ? "helius" : "public");
function rpcUrls(method, full = false) {
  const u = [], h = heliusUrl();
  if (h) u.push(h);
  if (full) { u.push("https://api.mainnet-beta.solana.com"); return u; }   // only endpoints that keep full history
  // public fallbacks. The official RPC keeps full history (needed for signatures); publicnode is fast but only keeps recent blocks,
  // so transactions go to publicnode first and whatever it no longer has goes to the official RPC.
  if (method === "getSignaturesForAddress") u.push("https://api.mainnet-beta.solana.com", "https://solana-rpc.publicnode.com");
  else u.push("https://solana-rpc.publicnode.com", "https://api.mainnet-beta.solana.com");
  return u;
}
async function post(url, body, ms = 9000) {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error("rpc http " + r.status);
  return r.json();
}
export async function rpc(method, params, ms = 9000, full = false) {
  let last;
  for (const url of rpcUrls(method, full)) {
    try { const j = await post(url, { jsonrpc: "2.0", id: 1, method, params }, ms); if (j.error) throw new Error(j.error.message); return j.result; }
    catch (e) { last = e; }
  }
  throw last;
}
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function pool(items, n, fn) { let i = 0; await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => { while (i < items.length) await fn(items[i++]); })); }
// many calls of one method: batches first, then what failed one by one, then the next endpoint
export async function rpcMany(method, list, { chunk = 10, budgetMs = 30000 } = {}) {
  const t0 = Date.now(), done = new Map(), left = () => Date.now() - t0 < budgetMs;
  for (const url of rpcUrls(method)) {
    let todo = list.map((_, i) => i).filter(i => !done.has(i));
    if (!todo.length || !left()) break;
    for (let s = 0; s < todo.length && left(); s += chunk) {
      const part = todo.slice(s, s + chunk).map(i => ({ jsonrpc: "2.0", id: i, method, params: list[i] }));
      let j = null; try { j = await post(url, part, 9000); } catch (e) { if (s === 0) console.error("rpcMany batch", method, url.replace(/api-key=.*/, "api-key=…"), e.message); }
      if (s === 0 && j && !Array.isArray(j)) console.error("rpcMany batch not array", url.replace(/api-key=.*/, "api-key=…"), JSON.stringify(j).slice(0, 200));
      if (s === 0 && Array.isArray(j) && j[0]?.error) console.error("rpcMany batch item error", url.replace(/api-key=.*/, "api-key=…"), JSON.stringify(j[0].error).slice(0, 200));
      if (Array.isArray(j)) for (const r of j) if (r && !r.error && r.result != null) done.set(r.id, r.result);
      await sleep(heliusUrl() ? 60 : 250);
    }
    todo = todo.filter(i => !done.has(i));
    await pool(todo, 2, async i => {
      if (!left()) return;
      try { const r = await post(url, { jsonrpc: "2.0", id: i, method, params: list[i] }, 10000); if (!r.error && r.result != null) done.set(i, r.result); } catch {}
      await sleep(120);
    });
  }
  return list.map((_, i) => done.get(i));
}

// ---------- token + creator ----------
export async function getMint(ca) {
  const r = await rpc("getAccountInfo", [ca, { encoding: "jsonParsed" }]);
  const p = r?.value?.data?.parsed;
  if (!p || p.type !== "mint") return null;
  return { decimals: p.info.decimals, supply: Number(p.info.supply) / 10 ** p.info.decimals, program: r.value.owner };
}
// pump.fun: the bonding-curve account stores the creator (offset 49) and whether the curve is complete (offset 48)
async function pumpCreator(ca) {
  const bc = pda([Buffer.from("bonding-curve"), b58decode(ca)], PUMP);
  const r = await rpc("getAccountInfo", [bc, { encoding: "base64" }]);
  if (!r?.value || r.value.owner !== PUMP) return null;
  const d = Buffer.from(r.value.data[0], "base64");
  if (d.length < 81) return null;
  const creator = b58encode(d.subarray(49, 81));
  if (creator === "11111111111111111111111111111111") return null;
  return { venue: "pump.fun", creator, bonded: d[48] === 1, curve: bc };
}
// anything else: the fee payer of the mint's first transaction
async function firstTxCreator(ca, budgetMs) {
  const t0 = Date.now(); let before, oldest = null, pages = 0;
  while (Date.now() - t0 < budgetMs && pages < 40) {
    let sigs; try { sigs = await rpc("getSignaturesForAddress", [ca, { limit: 1000, ...(before ? { before } : {}) }], 15000, true); } catch { return { partial: true, pages }; }
    pages++;
    if (!sigs.length) break;
    oldest = sigs[sigs.length - 1]; before = oldest.signature;
    if (sigs.length < 1000) { oldest.final = true; break; }
  }
  if (!oldest?.final) return { partial: true, pages };
  const tx = await rpc("getTransaction", [oldest.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0 }]);
  if (!tx) return { partial: true, pages };
  const keys = tx.transaction.message.accountKeys.map(k => (typeof k === "string" ? k : k.pubkey));
  const progs = new Set([...tx.transaction.message.instructions, ...(tx.meta?.innerInstructions || []).flatMap(x => x.instructions)].map(x => x.programId));
  const venue = progs.has(PUMP) ? "pump.fun" : progs.has(DBC) ? "Meteora DBC" : progs.has(LAUNCHLAB) ? "Raydium LaunchLab" : "Own mint";
  return { venue, creator: keys[0], createdAt: tx.blockTime || oldest.blockTime || null };
}

// ---------- one transaction from the creator wallet ----------
export function analyze(tx, wallet, mint) {
  if (!tx || !tx.meta || tx.meta.err) return null;
  const msg = tx.transaction.message, meta = tx.meta;
  const keys = msg.accountKeys.map(k => (typeof k === "string" ? k : k.pubkey));
  const i = keys.indexOf(wallet); if (i < 0) return null;
  const pre = meta.preTokenBalances || [], postB = meta.postTokenBalances || [];
  const held = (bal, m, o) => bal.filter(b => b.mint === m && b.owner === o).reduce((s, b) => s + BigInt(b.uiTokenAmount.amount), 0n);
  const tok = held(postB, mint, wallet) - held(pre, mint, wallet);
  let sol = (meta.postBalances[i] - meta.preBalances[i]) / 1e9;
  if (i === 0) sol += (meta.fee || 0) / 1e9;
  sol += Number(held(postB, WSOL, wallet) - held(pre, WSOL, wallet)) / 1e9;
  const ins = [...msg.instructions, ...(meta.innerInstructions || []).flatMap(x => x.instructions)];
  const progs = new Set(ins.map(x => x.programId));
  const plain = [...progs].every(p => PLAIN.has(p));
  const sys = ins.filter(x => x.program === "system" && x.parsed?.type === "transfer");
  const outs = sys.filter(x => x.parsed.info.source === wallet && x.parsed.info.destination !== wallet).map(x => ({ to: x.parsed.info.destination, sol: x.parsed.info.lamports / 1e9 }));
  const t = tx.blockTime || 0, sig = tx.transaction.signatures[0];
  const via = [...progs].map(p => FEE_PROGRAMS[p]).find(Boolean);
  if (plain && outs.length) return { k: "out", outs, t, sig };
  if (plain && sol > 0.0005) return { k: "in", sol, t, sig, from: sys.filter(x => x.parsed.info.destination === wallet).length };
  if (tok === 0n && via && sol > 0.0005) return { k: "claim", sol, via, t, sig };
  if (tok < 0n && sol > 0.0005) return { k: "sell", sol, t, sig };
  if (tok > 0n && sol < -0.0005) return { k: "buy", sol: -sol, t, sig };
  return null;
}

// ---------- DexScreener (name, image, SOL price) ----------
async function dexPairs(addr) { const r = await fetch(`https://api.dexscreener.com/tokens/v1/solana/${addr}`, { signal: AbortSignal.timeout(8000) }); const a = await r.json(); return Array.isArray(a) ? a : []; }
const byLiq = (x, y) => (y.liquidity?.usd || 0) - (x.liquidity?.usd || 0);
export async function market(ca) {
  let solUsd = null, m = {};
  try {
    const p = (await dexPairs(ca)).filter(x => x.baseToken?.address === ca).sort(byLiq)[0];
    if (p) {
      m = { symbol: p.baseToken.symbol, name: p.baseToken.name, mcap: p.marketCap || p.fdv || null, image: p.info?.imageUrl || null, url: p.url, sites: (p.info?.websites || []).map(w => w.url).slice(0, 3) };
      if (p.quoteToken?.address === WSOL && +p.priceNative > 0) solUsd = +p.priceUsd / +p.priceNative;
    }
  } catch {}
  if (!solUsd) try { const s = (await dexPairs(WSOL)).filter(x => x.baseToken?.address === WSOL && /USD/.test(x.quoteToken?.symbol || "")).sort(byLiq)[0]; solUsd = +s.priceUsd || null; } catch {}
  return { ...m, solUsd };
}

// ---------- the audit ----------
export async function audit(ca, { maxTx = 450 } = {}) {
  const t0 = Date.now();
  const mintInfo = await getMint(ca);
  if (!mintInfo) throw Object.assign(new Error("That address isn't a token mint on Solana."), { code: 400 });
  const [mk, pumpC] = await Promise.all([market(ca), pumpCreator(ca).catch(() => null)]);
  const who = pumpC || (await firstTxCreator(ca, 20000));
  if (!who.creator) return { ca, market: mk, mint: mintInfo, partial: true, status: { k: "unknown", label: "Creator not found yet" }, note: "This token has too many transactions to find its creator in one pass. Try again in a minute.", source: rpcSource() };
  const creator = who.creator;

  // the creator wallet's recent history (newest first)
  let sigs; try { sigs = await rpc("getSignaturesForAddress", [creator, { limit: 1000 }], 15000, true); } catch { sigs = await rpc("getSignaturesForAddress", [creator, { limit: 1000 }]); }
  const complete = sigs.length < 1000;
  sigs = sigs.filter(s => !s.err).slice(0, maxTx);
  const txs = await rpcMany("getTransaction", sigs.map(s => [s.signature, { encoding: "jsonParsed", maxSupportedTransactionVersion: 0, commitment: "confirmed" }]), { budgetMs: Math.max(8000, 48000 - (Date.now() - t0)) });
  const read = txs.filter(Boolean).length;
  const ev = txs.map(t => analyze(t, creator, ca)).filter(Boolean);

  const claims = ev.filter(e => e.k === "claim");
  const sells = ev.filter(e => e.k === "sell");
  const ins = ev.filter(e => e.k === "in");
  const dest = new Map();
  for (const e of ev.filter(e => e.k === "out")) for (const o of e.outs) {
    if (o.sol < 0.01) continue;
    const d = dest.get(o.to) || { to: o.to, sol: 0, n: 0, first: e.t, last: e.t, sig: e.sig };
    d.sol += o.sol; d.n++; d.first = Math.min(d.first, e.t); d.last = Math.max(d.last, e.t); dest.set(o.to, d);
  }
  let outs = [...dest.values()].sort((a, b) => b.sol - a.sol);
  const outSol = outs.reduce((s, d) => s + d.sol, 0);
  outs = outs.slice(0, 8);
  // which destinations still exist (closed = a wallet emptied and closed after use)
  const accs = await rpc("getMultipleAccounts", [[creator, ...outs.map(o => o.to)], { encoding: "base64", dataSlice: { offset: 0, length: 0 } }]).catch(() => null);
  const bal = accs?.value?.[0] ? accs.value[0].lamports / 1e9 : null;
  outs.forEach((o, i) => { const a = accs?.value?.[i + 1]; o.closed = a === null; o.balance = a ? a.lamports / 1e9 : 0; });

  const rec = RECEIPTS[ca] || null;
  outs.forEach(o => { if (rec && o.to === rec.wallet) o.label = "Gift wallet (receipts listed)"; else if (VERIFIED_CAUSE_WALLETS[o.to]) o.label = VERIFIED_CAUSE_WALLETS[o.to]; });
  const claimSol = claims.reduce((s, e) => s + e.sol, 0), sellSol = sells.reduce((s, e) => s + e.sol, 0);
  const verified = outs.filter(o => VERIFIED_CAUSE_WALLETS[o.to]).reduce((s, o) => s + o.sol, 0);
  const solUsd = mk.solUsd || null;
  let status;
  if (verified > 0.01) status = { k: "verified", label: "Verified on-chain" };
  else if (rec) status = { k: "receipts", label: "Receipts linked" };
  else if (claimSol > 0.01 && outSol >= claimSol * 0.25) status = { k: "sent", label: "Sent on, receipt missing" };
  else if (claimSol > 0.01) status = { k: "held", label: "Held in wallet" };
  else status = { k: "none", label: "No transfer found" };
  const notes = [];
  if (!claimSol && outSol > 1) notes.push(`${outSol.toFixed(2)} SOL left the creator wallet in plain transfers, none of it from fee claims.`);
  if (outs.some(o => o.closed && o.sol > 1)) notes.push("Some receiving wallets were closed after the SOL arrived.");
  if (sellSol > 1) notes.push(`The creator wallet sold this token for ${sellSol.toFixed(2)} SOL.`);
  if (rec) notes.push(rec.note);
  if (read < sigs.length) notes.push(`Read ${read} of ${sigs.length} transactions this time, so the figures are a floor. Run the check again for more.`);
  const firstOut = outs.length ? Math.min(...outs.map(o => o.first)) : null;
  return {
    ca, market: mk, mint: mintInfo, venue: who.venue, creator, bonded: who.bonded ?? null, createdAt: who.createdAt || null,
    fees: { sol: claimSol, n: claims.length, usd: solUsd ? claimSol * solUsd : null, via: [...new Set(claims.map(c => c.via))] },
    sold: { sol: sellSol, n: sells.length }, received: { sol: ins.reduce((s, e) => s + e.sol, 0), n: ins.length },
    out: { sol: outSol, to: outs, minutesAfterLaunch: who.createdAt && firstOut ? Math.round((firstOut - who.createdAt) / 60) : null },
    balance: bal, receipts: rec, reachedPct: rec && claimSol && solUsd && complete && read === sigs.length ? Math.min(100, Math.round((rec.usd / (claimSol * solUsd)) * 100)) : rec ? null : verified && claimSol ? Math.min(100, Math.round((verified / claimSol) * 100)) : 0,
    status, notes, scanned: read, total: sigs.length, complete: complete && read === sigs.length, source: rpcSource(), auditedAt: Math.floor(Date.now() / 1000), ms: Date.now() - t0,
  };
}

export function send(res, code, body, cache = "no-store") { res.setHeader("Cache-Control", cache); res.status(code).json(body); }
