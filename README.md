# DONATED — Which one actually donates?

Paste a cause coin. DONATED finds its creator, reads every creator fee it claimed, follows the SOL out of the wallet and shows how much reached the cause. A board groups copies of the same cause and marks the coin that actually gives.

## What's in here
- `index.html` — the whole site (one file). `og.png` / `fav.png` — share image and favicon.
- `api/audit.js` — `GET /api/audit?ca=<mint>` runs one audit live.
- `api/_lib.js` — the chain reading: creator (pump.fun bonding curve, or the token's first transaction), fee claims, sells, plain transfers out, wallets closed after use, status.
  - `RECEIPTS` — causes with public receipts (this is what makes "Receipts linked").
  - `VERIFIED_CAUSE_WALLETS` — verified charity wallets (this is what makes "Verified on-chain").

## Fill in at launch (top of the script in index.html, `CONFIG`)
- `ca` — the $DONATED mint
- `x` — the X profile link

## Deploy
GitHub → Vercel, Framework "Other", no build command. The `api/` folder becomes serverless functions.

Optional, faster reads: add `HELIUS_API_KEY` (key from helius.dev) as an environment variable in Vercel. Without it the site uses public Solana RPC.
