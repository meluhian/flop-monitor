import {accountKey} from './chain.mjs';

export const SNAPSHOT_MAGIC = 'FVOUCH02';
export const HEADER_SIZE = 56 + 257 * 4;
export const RECORD_SIZE = 48;
export const BALANCE_SIZE = 16;
export const BALANCE_PAGE = 1024;
export const VOUCHER_OBJECT = 'agent-voucher-ranks.bin';

export function readVoucherBalance(view, offset) {
  return view.getBigUint64(offset, true) | (view.getBigUint64(offset + 8, true) << 64n);
}

function findBalance(view, account) {
  let low = 0, high = view.byteLength / RECORD_SIZE;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const offset = middle * RECORD_SIZE;
    let order = 0;
    for (let i = 0; i < account.length && order === 0; i++) {
      order = view.getUint8(offset + i) - account[i];
    }
    if (order === 0) return readVoucherBalance(view, offset + 32);
    if (order < 0) low = middle + 1;
    else high = middle;
  }
  return 0n;
}

// Descending balances: the first value <= target gives the count strictly above it.
function countAbove(view, target) {
  let low = 0, high = view.byteLength / BALANCE_SIZE;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (readVoucherBalance(view, middle * BALANCE_SIZE) > target) low = middle + 1;
    else high = middle;
  }
  return low;
}

export async function readVoucherRank(read, addresses) {
  async function readView(offset, length) {
    const bytes = await read(offset, length);
    if (bytes.byteLength !== length) throw new Error('Incomplete voucher snapshot');
    return new DataView(bytes);
  }
  const header = await readView(0, HEADER_SIZE);
  if (new TextDecoder().decode(new Uint8Array(header.buffer, 0, 8)) !== SNAPSHOT_MAGIC) {
    throw new Error('Invalid voucher snapshot header');
  }
  const updatedAt = header.getFloat64(40, true);
  const block = header.getUint32(48, true);
  const holders = header.getUint32(52, true);
  const pages = Math.ceil(holders / BALANCE_PAGE);
  const indexBytes = pages * BALANCE_SIZE;
  const balancesStart = HEADER_SIZE + indexBytes;
  const accountsStart = balancesStart + holders * BALANCE_SIZE;
  const offsets = Array.from({length: 257}, (_, i) => header.getUint32(56 + i * 4, true));
  if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || offsets[0] !== accountsStart ||
      offsets.at(-1) !== accountsStart + holders * RECORD_SIZE ||
      offsets.some((offset, i) => i && (offset < offsets[i - 1] || (offset - offsets[i - 1]) % RECORD_SIZE))) {
    throw new Error('Invalid voucher snapshot index');
  }
  const shards = new Map();
  const balances = await Promise.all(addresses.map(async (address) => {
    const key = accountKey(address);
    if (!key) throw new Error('Invalid voucher wallet');
    const shard = Number.parseInt(key.slice(-96, -94), 16);
    const account = Uint8Array.from(key.slice(-64).match(/../g), byte => Number.parseInt(byte, 16));
    const start = offsets[shard], size = offsets[shard + 1] - start;
    if (!size) return 0n;
    if (!shards.has(shard)) shards.set(shard, readView(start, size));
    return findBalance(await shards.get(shard), account);
  }));

  const combined = balances.reduce((sum, balance) => sum + balance, 0n);
  let rank = holders + 1;
  if (combined > 0n) {
    const index = await readView(HEADER_SIZE, indexBytes);
    const page = countAbove(index, combined);
    if (page < pages) {
      const preceding = page * BALANCE_PAGE;
      const size = Math.min(holders - preceding, BALANCE_PAGE);
      const values = await readView(balancesStart + preceding * BALANCE_SIZE, size * BALANCE_SIZE);
      rank = preceding + countAbove(values, combined) + 1;
    }
  }
  return {addresses, block, updatedAt, holders, rank, topPercent: rank <= holders ? 100 * rank / holders : null};
}

export function r2VoucherSnapshot(bucket) {
  if (!bucket) return undefined;
  return async (addresses) => {
    let version;
    return readVoucherRank(async (offset, length) => {
      const object = await bucket.get(VOUCHER_OBJECT, {
        range: {offset, length},
        ...(version ? {onlyIf: {etagMatches: version}} : {})
      });
      if (!object?.body || (version && version !== object.etag)) throw new Error('Voucher snapshot unavailable');
      version = object.etag;
      return object.arrayBuffer();
    }, addresses);
  };
}
