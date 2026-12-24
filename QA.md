# Validation record

## Scope
Private feature branch only. No pushes, tags, deployment, wallet access, real-wallet capture, faucet claim or transaction. Synthetic fixtures and browser screenshots are intentionally separate from live public RPC schema verification.

## Baseline
Node v24.24.0, baseline commit a8613d359b07cfff1241a98cf835563c11a5848a: 14 tests passed, 0 failed; npm run build passed.

## Required commands
- `npm test`: exact SS58/AccountInfo and BigInt arithmetic, strict redirect/pinned methods, voucher snapshot atomic reads, storage migration, timezone boundaries including DST, multi-wallet ranking/ties/missing balances, exact SCALE envelope parsing and fail-closed fee classification.
- `npm run build`: static assets only, includes llms.txt and updated modules.
- `node scripts/pages-upload.mjs`: local-only Direct Upload bundle. Validate generated worker syntax and asset inventory, no private addresses/captures, no R2 binary.
- `npm start`: loopback preview. Desktop and 393px mobile Chromium checks; demo only and synthetic mocked API failure states. Actual installed Safari PWA must be checked after manual deploy.

## Network and fee evidence
Fixed RPC methods: chain_getBlockHash, chain_getFinalizedHead, chain_getHeader, state_getRuntimeVersion, state_getMetadata, state_getStorage, author_pendingExtrinsics. No generic RPC input. Genesis checked; direct open decode is spec 1014058, tx version 2 and exact SHA-256 of V14 metadata. Pallet 103, call indices 0, 25, 52 only; no nested or force-open counting. Unknown versions, malformed SCALE, disabled method, 14-second timeout or 3 MB body limit cause honest unavailable/partial. Live current pool may exceed the size limit. Node-local counts are not chain-wide. The fixed-point fee multiplier is finalized, not a fee quote.

Explorer summaries do not include actualFee or dispatch error. The detail read verifies canonical finalized block, then uses an exact matching TransactionFeePaid event and exact module/error pattern (OfferNonceUsed at runtime 1014058) or settlement event. Historical runtime mappings are not independently checked. Up to six relevant signed direct calls from at most 100 rows, two detail reads in parallel per wallet; refreshed every five minutes. Unchecked rows and non-matching evidence are not fabricated. Charges are not equivalent to protocol-burned supply.

## Privacy and R2
Public browser storage has no embedded personal addresses; only documented or synthetic test accounts occur in fixtures. No local configuration file or real-wallet capture included. Scanner binary stays outside Pages bundle; atomic ETag-conditioned range reads fail closed if replaced mid-read. The scheduled R2 workflow is untouched.

## Executed v1.0.0 checks

- Node v24.24.0: 25 tests passed, 0 failed; npm run build passed; node scripts/pages-upload.mjs passed; node --check public/_worker.js passed.
- Isolated Chromium 158.0.1 (test executable only outside the repository): desktop 1360px, mobile 393px, social preview 1200px. Synthetic sample UI, timezone switching, no horizontal overflow, wallet form add/remove, active service worker offline reload, no browser JavaScript errors, no demo address storage. The mocked live path migrated a legacy two-wallet array, changed a custom label, added a third wallet, returned to one wallet and verified totals/ranks and storage. Physical Safari not tested.
- Screenshots rendered from the actual preview entry point, with synthetic-only data and no address links: desktop 1360×1433, mobile 393×2500, social preview 1200×630.
- Public live RPC: finalized metadata fingerprint matched the pinned V14 SHA-256; a bounded pending read exceeded 3 MB and/or timed out. The local network route correctly reported HTTP 200 with pending depth and direct open count unavailable, but verified fee multiplier 100× (atomic 100000000000000000000) at finalized block 1,899,766, returned in 14.017 seconds on 24 December 2026. No raw pool payload or wallet-linked data saved. A preceding standalone public observation saw 3,084 entries; this is not a current or guaranteed network count.
- The new code has not been deployed to Cloudflare. Existing production site remained unchanged.
