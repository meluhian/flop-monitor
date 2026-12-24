# FLOP Monitor

[![CI](https://github.com/meluhian/flop-monitor/actions/workflows/ci.yml/badge.svg)](https://github.com/meluhian/flop-monitor/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-green.svg)](LICENSE)

A read-only, zero-dependency FLOP Testnet dashboard for desktop and mobile PWA. Monitor multiple wallets, finalized Agent voucher ranks from a 256-prefix R2 snapshot, faucet eligibility estimates, pending open-channel congestion and `OfferNonceUsed` fee charges.

**Live site:** [flop-monitor.pages.dev](https://flop-monitor.pages.dev/). Direct Upload is manual, so the deployed revision can differ from the repository. Try **View synthetic demo** without an address, or add one to eight public SS58 addresses with optional labels. All screenshots below show synthetic sample data.

[Desktop demo](docs/screenshots/desktop.png) · [Mobile demo](docs/screenshots/mobile.png)

![Desktop synthetic demo](docs/screenshots/desktop.png)

<details><summary>Mobile synthetic demo</summary>

![Mobile synthetic demo](docs/screenshots/mobile.png)

</details>

## Architecture & security guarantees

| Component | Guarantee or boundary |
| --- | --- |
| Browser | Public addresses only; no signer, key input, seed, transaction, claim, analytics or third-party scripts. |
| PWA | Dependency-free native ESM; local configuration and labelled offline snapshots. Local / UTC toggle controls displayed timestamps and calendar day. |
| Relay | GET routes pinned to official FLOP Testnet RPC, FLOPScan and faucet locations. No arbitrary URLs, credential forwarding, generic RPC or redirects to another origin/path. |
| Amounts | 18-decimal integer/BigInt arithmetic for balances, voucher units and fees. Formatting may truncate display precision, never accounting. |
| Chain | Expected genesis `0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800`; finalized head and canonical block checks. Fallback explorer balances explicitly labelled live, not finalized. |
| R2 ranking | One verified 256-prefix snapshot, atomic ETag-conditioned range reads; no snapshot binary in the web bundle. |
| Privacy | Configuration stays on this device, but public-address queries can be visible in hosting/upstream logs. Tests and imagery use synthetic fixtures. |

## Run locally

Node 22+:

```sh
npm test
npm run build
npm start
```

Open the printed loopback URL. Add one to eight distinct public testnet addresses or enter synthetic demo mode. Existing v1 localStorage address arrays migrate to generic labels without requiring re-entry. The demo is isolated from saved wallets and does not request their data. If using Node 24+ in an environment that requires an HTTP proxy, use `node --use-env-proxy scripts/preview.mjs`. No installation, account, key or signer is necessary.

## Cloudflare Pages Direct Upload

The deployment uses [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/) in advanced Worker mode. GitHub stores the complete source; Cloudflare has no GitHub account access.

1. Run `npm test`, then `node scripts/pages-upload.mjs`. This command **only builds files**, never uploads.
2. ZIP the **contents** of `public/`, including `_worker.js` at the archive root. Do not include local data, addresses or a rank snapshot.
3. In the existing Pages project, create a Production deployment and upload the ZIP. Verify the home page, manifest, service worker, `/llms.txt` and read-only public `/api/limits` and `/api/network-health`. No GitHub push changes production by itself.

GitHub Pages alone cannot run the same-origin relay. Official read services do not all allow browser CORS. The relay allows only pinned origin/endpoint redirects, never authentication redirects or upstream switching.

## R2 Voucher Rank Scanner

Agent voucher rank uses on-chain Agent voucher **balances**, not the explorer's cumulative stream earnings. Individual ranks are one plus the number of positive-balance holders with strictly more units. Combined rank is the hypothetical rank of the sum among that same holder population; configured wallets are not removed from the snapshot. Ties share rank. Top percentage divides by positive-balance holder count; a rank below all holders has no top percentage. All values and ranks use the same finalized block. The separate wallet voucher total is the finalized Agent stream.

The Node scanner walks 256 storage prefixes and reconciles account count and total supply at a single finalized block. The separate twice-hourly GitHub Actions workflow atomically replaces the completed binary in private R2. The dashboard reads the header, only relevant address-shard ranges, the page index and necessary balance pages, reusing ranges and requiring the same ETag. It refreshes ranks every five minutes and on manual refresh; snapshots older than 45 minutes are marked saved.

For isolated preview, keep the snapshot outside the checkout:

```sh
node scripts/voucher-scan.mjs ../agent-voucher-ranks.bin
FLOP_VOUCHER_SNAPSHOT=../agent-voucher-ranks.bin npm start
```

Store the file outside the repository or delete it after preview; the Pages builder never includes it. In production, bind a private R2 bucket as `VOUCHER_RANKS` on the existing Pages project. Set repository variables `FLOP_CLOUDFLARE_ACCOUNT_ID` and `FLOP_R2_BUCKET` and bucket-scoped Object Read & Write Actions secrets `FLOP_R2_ACCESS_KEY_ID` and `FLOP_R2_SECRET_ACCESS_KEY`. Values are never included in source. Run the existing workflow manually to seed the first binary if needed. Optionally upload the completed scan with authenticated Wrangler:

```sh
wrangler r2 object put YOUR_BUCKET/agent-voucher-ranks.bin --file ../agent-voucher-ranks.bin --remote
```

The scanner, snapshot format and existing R2 workflow are unchanged in v1.0.0. Failed scans preserve the previous object; unavailable ranks never block other wallet data.

## Network & Fee Health

- The fixed `GET /api/network-health` route checks `chain_getBlockHash(0)`, `chain_getFinalizedHead`, `chain_getHeader`, `state_getRuntimeVersion` at finalized and best head (best checked again after a successful pool read), `state_getMetadata` at the finalized head, `author_pendingExtrinsics` (no parameters), and the fixed `TransactionPayment.NextFeeMultiplier` storage key via `state_getStorage`. Only a summary reaches the browser. The relay retains its 14-second timeout and 3 MB response bound. It caches only the public summary for 45 seconds per worker instance.
- Pending total is the responding RPC node's pool depth, not network-wide. Direct `computeChannel.openChannel*` calls are counted only for exact verified runtime 1014058 / transaction version 2 / metadata V14 (pinned SHA-256), SCALE v4 signed and unsigned envelope. The decoder parses compact length, address/signature variants and signed extensions before checking pallet 103, calls 0, 25, 52. No byte searching; nested utility/proxy calls and force opens excluded. Unknown envelope/runtime, disabled RPC, malformed or oversized response: count/share unavailable. The fee multiplier is a 16-byte fixed-point value at the version-checked finalized head; it is read before the potentially large pool query. It is not a transaction fee quote. Unavailable pool data does not invalidate an independently verified multiplier.
- Fee ledger selects the latest six relevant signed direct opens or successful settlement/finalize calls within the at-most-100-row indexed wallet history. Direct detail queries (two at a time, refreshed every five minutes per wallet) verify canonical finalized block and matching `TransactionFeePaid.who`; charge is `actualFee` in atomic units. Failed open classification requires exact `system.ExtrinsicFailed.dispatchError.Module.index = 103` and `error = 0x34000000`. That identifier maps to OfferNonceUsed at runtime 1014058; historical runtime mappings are not independently checked. Successful settlement must emit `computeChannel.Settled` or `CertificateSettled`. Unknown evidence withholds the affected subtotal. Coverage is displayed explicitly; capped or incomplete windows are marked partial. Charges are not a claim about how much supply was protocol-burned, and exclude escrow/miner payments/refunds.
- Representative open-channel fees depend on transaction call and signed length; the app reports multiplier without estimating a specific transaction fee.

## iPhone PWA install

1. Open the verified HTTPS URL in Safari.
2. Tap Share, then **Add to Home Screen**. If shown, switch on **Open as Web App**, then tap **Add**. [Apple guide](https://support.apple.com/guide/iphone/open-as-web-app-iphea86e5236/27/ios/27).
3. Launch from the Home Screen icon, paste public addresses in **Wallet setup**, and save. Installed app storage may be separate from Safari. [WebKit](https://webkit.org/blog/14787/webkit-features-in-safari-17-2/).
4. Refresh targets 30 seconds between starts while open and visible, with backoff up to five minutes. Wallet queries are batched three at a time; up to eight addresses keeps network/R2 work bounded. Safari may suspend a hidden app; no background monitor or iOS push service.

## Data definitions and limits

- [FLOP Testnet](https://docs.flop.network/networks/testnet), [official domains](https://docs.flop.network/docs/official-links), [FLOPScan](https://testnet.flopscan.io/) and [official faucet](https://faucet.flop.network/). Fixed public explorer routes may change; unsupported schemas produce unknown results.
- Core balances use genesis verification, a finalized head shared across balances and System.Account free. Reserved funds and channel escrow are excluded. If RPC fails, a marked live FLOPScan balance may be shown.
- Voucher totals: finalized Agent stream only, not predictions, cash or future distribution. Combined totals are withheld when any wallet is missing or stale.
- Paid cooperative sessions spend their full escrow per [official direct-session rules](https://docs.flop.network/docs/send-to-specific-miner), separately from extrinsic fees. Non-cooperative gross is not inferred. Today is a local browser or UTC calendar day based on settlement timestamps; count paid sessions, not turns. Never infer gross from the explorer's aggregate. Incomplete channel pages (over 100 rows) withhold dependent totals.
- Open, settled and locked-escrow figures use finalized observations. Refunded means already returned. No recoverable sum is inferred for open channels lacking authoritative timeout/claimability data.
- Recent signed transaction counts cover at most 100 indexed rows, not lifetime totals. Latest and faucet transaction finality is checked against canonical block and finalized head; other records are included, not necessarily finalized. Local pending requests absent from the explorer cannot be seen.
- Faucet last grant is a matching successful transfer to the selected recipient from the current official faucet signer, direct or inside a checked batchAll. Estimates use current adaptive refill base, minimum settled miner-paid spend, qualifying gross-spend multiplier and rolling cap where available. No fixed address cooldown is invented. Estimated countdown appears only when visible recent grants exhaust rolling allowance. Spend prerequisite, service busy, and unknown are shown separately. No private receipt, claim authority, queue result or off-chain attribution is implied. [Live official limits](https://faucet.flop.network/limits).
- The browser calls same-origin read-only routes, not arbitrary RPC. The relay performs only pinned chain/storage POST reads and official public GET requests. No credentials or analytics.
- Last updated marks dashboard observation, not every source's block time. Transient rate limits and partial data are normal; unavailable and stale are not zero. See [llms.txt](llms.txt) for a short endpoint index.

## Maintenance

Static shell assets require a service worker cache version bump. Keep protocol fixtures synthetic, and review upstream limits before increasing polling or pagination. The CI workflow runs tests, static build and local-only Pages bundle build on pushes and PRs to main. Physical Safari Home Screen acceptance still needs a manual test after deployment.
