# FLOP Monitor
Private staging bundle for a single-page, read-only FLOP Testnet PWA. It needs no OpenAI service, subscription, wallet signer, device daemon, database, paid infrastructure or build dependencies. The hosted dashboard requires internet and the official read services; the last local snapshot is available offline and marked stale. No public URL exists until owner approval and hosting verification.

## Run privately
Node 22+:
```sh
npm test
npm run build
npm start
```
Open the printed localhost URL and enter two public SS58 Testnet addresses. The local server binds to loopback only. If using Node 24+ on an environment that requires an HTTP proxy, run `node --use-env-proxy scripts/preview.mjs` instead of `npm start`. No private keys, wallet JSON, signing credentials or transactions are needed. The shipped source contains no preset personal wallet addresses; real-wallet test captures are deliberately excluded from the source archive.

## Deployment, after owner approval only
Use the owner's GitHub repository and [Cloudflare Pages Free with Pages Functions](https://developers.cloudflare.com/pages/functions/pricing/). Connect just this repo or use the official direct-upload CLI from an authenticated Cloudflare account. Git integration settings: production branch `main`, framework None, build command `npm run build`, output directory `public`. Keep `functions/` at the repository root. `_routes.json` isolates Function invocation to the API only. The actual assigned pages.dev URL must be verified after creation; do not guess. No credit card, paid add-on or private key should be requested. If landing on an account requiring payment, stop and ask.

[GitHub Pages](https://docs.github.com/en/pages/getting-started-with-github-pages) can serve static assets for a public repo on GitHub Free, but it cannot run this same-origin relay. Official FLOPScan and FLOP Testnet HTTP RPC did not grant browser CORS for the proposed Pages origin; a deployment of static files alone will not work. Cloudflare Pages with the Function is preferred over two hosting services. No proxies are used to bypass upstream rate limits or challenges. Leave the app unopened if not using it, and respect any upstream limits.

## iPhone installation, after public URL is verified
1. Open the verified HTTPS URL in Safari.
2. Tap Share, then **Add to Home Screen**. If shown, switch on **Open as Web App**, then tap **Add**. [Apple guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27).
3. Launch FLOP Monitor from the new Home Screen icon, then paste the two public addresses in **Wallet setup** and save once. Do this in the installed app: [WebKit documents](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/) why website local storage does not carry over. No device needs to stay powered on.
4. Refresh checks current reads while open and visible, targeting 30 seconds between starts. It will back off after failures and Safari may suspend a hidden app. This is not a background/iOS push monitor.

## Data definitions and limits
- [FLOP Testnet](https://docs.flop.network/networks/testnet), [official domains](https://docs.flop.network/docs/official-links), [FLOPScan](https://testnet.flopscan.io/) and [official faucet](https://faucet.flop.network/). Read-only API is implemented using exact fixed routes observed in first-party FLOPScan. These explorer routes are not independently versioned; if schema changes, unknown values will be withheld.
- Core balances use verified chain genesis, a finalized head and System.Account free (18-decimal integer, not double). If RPC fails, explicitly marked live FLOPScan balance can be shown. Reserved funds and channel escrow are not added back to balance.
- Vouchers are finalized Agent stream units only. Not predictions, cash, or a promise of mainnet distribution. Combined values are withheld when either constituent is missing.
- Paid cooperative sessions spend their full escrow per [official direct-session rules](https://docs.flop.network/docs/send-to-specific-miner), separately from extrinsic fees. Non-cooperative gross is not inferred. Today is an IST calendar day based on settlement timestamp. Count paid settled sessions, not individual turns. Never use the public explorer spend aggregate to assume gross. Incomplete channel pagination with over 100 rows withholds dependent totals by design.
- Open, settled and escrow figures come from finalized observations. "Refunded" is already returned, not currently recoverable. No amount is marked recoverable for an open channel lacking authoritative timeout/claimability data. Channel history can display less recent rows than underlying data.
- Senders' recent successful and failed extrinsics are counted from at most 100 indexed rows, not lifetime totals, and do not attest total pagination completeness. Latest and faucet transaction finality is checked against the canonical block hash and finalized head when both sources respond. Other entries not verified against the canonical chain are marked included, not finalized. The app cannot see local pending requests that have not reached the explorer.
- Faucet last grant: successful matching transfer to the selected recipient from the current official faucet signer; handled inside checked batchAll as well as direct transfer. The estimate follows the official current adaptive starter/minimum-spend/multiplier parameters and rolling allowance where visible. It is a conservative estimate, not an authorization, promised allocation, or shared-queue result. Current refill rules have no fixed address cooldown after qualifying spend. An estimated countdown appears only when recent visible grants fill the remaining allowance; otherwise show the spend prerequisite or unknown. Dashboard never calls a claim endpoint or receipt-auth endpoint. See [live public limits](https://faucet.flop.network/limits) and curl the official faucet root with Accept: text/plain for rules.
- Remembered SS58 addresses and last snapshot remain in this device's local storage. The relay receives public addresses to query official data; these may appear in hosting/upstream logs. No analytics, no third-party script, no forwarded credentials, no arbitrary URL handling, no generic RPC. The browser uses same-origin GET; the relay's only JSON-RPC POST operations are chain/storage reads from a fixed RPC origin. No controls for spending, signing, faucet claims, unattended polling or trade automation.
- Last-updated marks latest dashboard observation, not blockchain timestamps for every source. Transient FLOPScan 503 or RPC 429 do occur; data is clearly partial/stale when affected. Historical numeric values are not built into public assets.

## Maintenance
Bump the service worker shell cache name when changing static assets. Run tests and built asset checks after changes. Keep protocol and faucet fixtures synthetic. Review source limits before increasing pagination or refresh rate. An actual Safari Home Screen acceptance test is still required after deployment.
