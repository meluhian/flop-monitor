import test from 'node:test';
import assert from 'node:assert/strict';
import {accountKey} from '../chain.mjs';
import {relay} from '../relay.mjs';
import {encodeSnapshot} from '../scripts/voucher-scan.mjs';
import {BALANCE_PAGE, readVoucherRank, r2VoucherSnapshot, VOUCHER_OBJECT} from '../voucher-rank.mjs';

const a = '5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY';
const b = '5C62Ck4UrFPiBtoCmeSrgF7x9yv9mn38446dhCpsi2mLHiFT';
const zero = '5C7LYpP2ZH3tpKbvVvwiVe54AapxErdPBbvkYhe6y9ZBkqWt';
const head = '0x' + 'cd'.repeat(32);
const updatedAt = Date.parse('2026-12-12T12:00Z');
const unit = 10n ** 18n;
const range = (file, offset, length) => Uint8Array.from(file.subarray(offset, offset + length)).buffer;

function fixture(aBalance, bBalance, competitors) {
  const shards = Array.from({length: 256}, () => []);
  for (const [address, balance] of [[a, aBalance], [b, bBalance]]) {
    if (!balance) continue;
    const key = accountKey(address);
    const index = Number.parseInt(key.slice(-96, -94), 16);
    shards[index].push({account: key.slice(-64), balance});
  }
  competitors.forEach((balance, i) => shards[i % 256].push({account: (i + 1).toString(16).padStart(64, '0'), balance}));
  return encodeSnapshot({head, block: 1000, updatedAt, shards});
}

test('combined balance counts holders strictly above it across snapshot pages', async () => {
  const target = 10n * unit;
  const above = BALANCE_PAGE + 1;
  const file = fixture(4n * unit, 6n * unit, [
    ...Array(above).fill(target + 1n), target, target, target - 1n
  ]);
  const ranks = await readVoucherRank((offset, length) => range(file, offset, length), [a, b]);
  assert.deepEqual(ranks, {
    addresses: [a, b], block: 1000, updatedAt, holders: above + 5,
    rank: above + 1, topPercent: 100 * (above + 1) / (above + 5),
    combinedBalance:String(target), individual:[
      {address:a,balance:String(4n*unit),rank:above+5,topPercent:100},
      {address:b,balance:String(6n*unit),rank:above+4,topPercent:100*(above+4)/(above+5)}
    ]
  });
});

test('a combined balance can exceed uint128 without overflow', async () => {
  const max = 2n ** 128n - 1n;
  const file = fixture(max, max, [max]);
  const result = await readVoucherRank((offset, length) => range(file, offset, length), [a, b]);
  assert.equal(result.rank, 1);
  assert.equal(result.topPercent, 100 / 3);
});

test('missing holders contribute zero, and a zero total has no top percentage', async () => {
  const file = fixture(8n, 0n, [7n, 8n, 9n]);
  const read = (offset, length) => range(file, offset, length);
  assert.equal((await readVoucherRank(read, [a, zero])).rank, 2);
  const none = await readVoucherRank(read, [b, zero]);
  assert.equal(none.rank, 5);
  assert.equal(none.topPercent, null);
});

test('same-origin relay reads only pinned snapshot ranges and fails closed during replacement', async () => {
  const url = address => new Request('https://example.test/api/voucher-ranks/' + a + '/' + address);
  const file = fixture(3n, 5n, [10n]);
  const reads = [];
  const snapshot = r2VoucherSnapshot({
    async get(key, options) {
      assert.equal(key, VOUCHER_OBJECT);
      reads.push(options);
      const {offset, length} = options.range;
      return {etag: 'one', body: true, arrayBuffer: async () => range(file, offset, length)};
    }
  });
  assert.equal((await relay(url(a), {voucherSnapshot: snapshot})).status, 400);
  assert.equal((await relay(url(b))).status, 503);
  const response = await relay(url(b), {voucherSnapshot: snapshot});
  assert.equal(response.status, 200);
  assert.equal((await response.json()).rank, 2);
  assert.ok(reads.length <= 7);
  assert.equal(reads[0].onlyIf, undefined);
  for (const read of reads.slice(1)) assert.deepEqual(read.onlyIf, {etagMatches: 'one'});

  const changed = r2VoucherSnapshot({
    async get(_, {onlyIf, range: {offset, length}}) {
      return onlyIf ? {etag: 'two'} : {etag: 'one', body: true, arrayBuffer: async () => range(file, offset, length)};
    }
  });
  assert.equal((await relay(url(b), {voucherSnapshot: changed})).status, 503);
});

test('single and three-wallet ranks are atomic; repeated addresses rejected',async()=>{
  const file=fixture(9n,5n,[14n,9n,8n,4n]);
  const read=(offset,length)=>range(file,offset,length);
  const single=await readVoucherRank(read,[a]);
  assert.equal(single.rank,single.individual[0].rank);
  assert.equal(single.combinedBalance,'9');
  const triple=await readVoucherRank(read,[a,b,zero]);
  assert.equal(triple.rank,1);
  assert.equal(triple.individual.length,3);
  assert.equal(triple.individual[2].rank,triple.holders+1);
  assert.equal(triple.individual[2].topPercent,null);
  await assert.rejects(readVoucherRank(read,[a,a]));
  assert.equal((await relay(new Request('https://example.test/api/voucher-ranks/'+a),{voucherSnapshot:as=>readVoucherRank(read,as)})).status,200);
});
