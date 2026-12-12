# FLOP Monitor
Source for [FLOP Monitor](https://flop-monitor.pages.dev/), a single-page, read-only FLOP Testnet PWA. It needs no OpenAI service, subscription, wallet signer, device daemon, database, paid infrastructure or build dependencies. The hosted dashboard requires internet and the official read services; the last local snapshot is available offline and marked stale. No wallet addresses are preset on the live site.

## Run privately
Node 22+:
```sh
npm test
npm run build
npm start
```
Open the printed localhost URL and enter two public SS58 Testnet addresses. The local server binds to loopback only. If using Node 24+ on an environment that requires an HTTP proxy, run `node --use-env-proxy scripts/preview.mjs` instead of `npm start`. No private keys, wallet JSON, signing credentials or transactions are needed. The shipped source contains no preset personal wallet addresses; real-wallet test captures are deliberately excluded from the source archive.

## Rebuild the Cloudflare Pages release

The production deployment uses [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) in advanced Worker mode. GitHub stores the complete source; Cloudflare has no GitHub account access.

1. Run `npm test`, then `node scripts/pages-upload.mjs`.
2. ZIP the **contents** of `public/`, including `_worker.js` at the archive root. Do not include any local data or configured addresses.
3. In the existing Cloudflare Pages project, create a Production deployment and upload that ZIP. Verify the public home page, manifest, service worker and public `/api/limits`. This is a manual deployment by design; GitHub pushes do not change the live service.

GitHub Pages alone cannot run the same-origin relay. The official read services do not all allow browser cross-origin requests. The deployed relay allows normal redirects only within the same pinned origin and endpoint; it does not follow authentication redirects or switch upstreams.

## Combined Agent voucher rank

FLOP Monitor adds the configured Muse and Hermes **on-chain Agent voucher balances** at one finalized block. Combined Rank is one plus the number of individual holders with a strictly larger balance. Ties share the same rank. Top percentage is rank divided by the number of positive-balance holders. A zero combined balance appears immediately below the holders, without a top percentage. The timestamp is the finalized block's time in IST. The existing voucher totals track finalized Agent stream earnings.

Run the snapshot job on a single scheduled Node 22+ host. The GitHub Actions workflow refreshes twice per hour. The dashboard marks snapshots older than 45 minutes as saved. The job walks all 256 storage prefixes once per snapshot and validates the account count and total supply at the same finalized block before replacing the file. Each dashboard lookup reads only the relevant ranges from that file. While the dashboard is open, it checks the rank every five minutes and on manual refresh.

For isolated preview, keep the snapshot outside the checkout and run:

```sh
node scripts/voucher-scan.mjs /absolute/path/agent-voucher-ranks.bin
FLOP_VOUCHER_SNAPSHOT=/absolute/path/agent-voucher-ranks.bin npm start
```

For production, create a private Cloudflare R2 bucket and bind it as `VOUCHER_RANKS` on the existing Pages project. Set the repository variables `FLOP_CLOUDFLARE_ACCOUNT_ID` and `FLOP_R2_BUCKET`. Add the bucket-scoped Object Read & Write credentials as the Actions secrets `FLOP_R2_ACCESS_KEY_ID` and `FLOP_R2_SECRET_ACCESS_KEY`. The workflow serializes refreshes and uploads only a completed scan. Run it manually to seed the first production object and verify the run before deploying the dashboard. To seed from an authenticated Wrangler CLI, run:

```sh
node scripts/voucher-scan.mjs /absolute/path/agent-voucher-ranks.bin &&
  wrangler r2 object put YOUR_BUCKET/agent-voucher-ranks.bin \
    --file /absolute/path/agent-voucher-ranks.bin --remote
```

Then deploy the tested Pages package using the existing Direct Upload workflow. Keep the binary snapshot out of the Pages ZIP. Uploads replace the R2 object atomically. A failed scan leaves the last complete snapshot available, and an unavailable rank does not block the other dashboard reads.

## iPhone installation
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
