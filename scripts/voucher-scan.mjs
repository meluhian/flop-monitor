import {rename, rm, writeFile} from 'node:fs/promises';
import {pathToFileURL} from 'node:url';
import {HEX32} from '../chain.mjs';
import {BALANCE_PAGE, BALANCE_SIZE, HEADER_SIZE, RECORD_SIZE, SNAPSHOT_MAGIC} from '../voucher-rank.mjs';

const RPC = 'wss://testnet.flop.network';
const GENESIS = '0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
// Assets.Account: Twox128(pallet) + Twox128(storage) + Blake2_128Concat(asset ID).
const ASSET_KEY = '8e66bd7769d86ee0f4a81afe3126cafd9eeb574d95c5fec6786b691f65a4b78ca519c5241883113a15418f44f7f076ee';
const ASSETS = '0x682a59d51ab9e48a8c8cc418ff9708d2';
const ACCOUNT = ASSETS + 'b99d880ec681799c0cf30e8886371da9' + ASSET_KEY;
const DETAILS = ASSETS + 'd34371a193a751eea5883e9553457b2e' + ASSET_KEY;
const TIMESTAMP = '0xf0c365c3cf59d671eb72da0e7a4113c49f1f0515f462cdcf84e0f1d6045dfcbb';
const PAGE_SIZE = 1000;
const uint128 = (bytes, offset = 0) => bytes.readBigUInt64LE(offset) | (bytes.readBigUInt64LE(offset + 8) << 64n);

async function openRpc() {
  const socket = new WebSocket(RPC);
  const pending = new Map();
  let id = 0;
  function disconnect() {
    for (const {reject, timer} of pending.values()) {
      clearTimeout(timer);
      reject(new Error('Voucher RPC disconnected'));
    }
    pending.clear();
  }
  socket.addEventListener('close', disconnect);
  socket.addEventListener('error', disconnect);
  socket.addEventListener('message', ({data}) => {
    const response = JSON.parse(data);
    const call = pending.get(response.id);
    if (!call) return;
    pending.delete(response.id);
    clearTimeout(call.timer);
    if (response.error) call.reject(new Error(response.error.message));
    else call.resolve(response.result);
  });
  try {
    await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('Voucher RPC connection timed out')), 15000);
      socket.addEventListener('open', () => { clearTimeout(timer); resolve(); }, {once: true});
      socket.addEventListener('error', () => { clearTimeout(timer); reject(new Error('Voucher RPC connection failed')); }, {once: true});
    });
  } catch (error) {
    socket.close();
    throw error;
  }
  return {
    close: () => socket.close(),
    call(method, params) {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Voucher RPC is closed');
      return new Promise((resolve, reject) => {
        const requestId = ++id;
        const timer = setTimeout(() => {
          pending.delete(requestId);
          reject(new Error(method + ' timed out'));
        }, 30000);
        pending.set(requestId, {resolve, reject, timer});
        socket.send(JSON.stringify({jsonrpc: '2.0', id: requestId, method, params}));
      });
    }
  };
}

async function scanShard(rpc, shard, head) {
  const prefix = ACCOUNT + shard.toString(16).padStart(2, '0');
  const rows = [];
  let cursor = null, entries = 0, supply = 0n;
  while (true) {
    const keys = await rpc('state_getKeysPaged', [prefix, PAGE_SIZE, cursor, head]);
    if (!Array.isArray(keys) || keys.length > PAGE_SIZE ||
        keys.some((key, i) => !/^0x[0-9a-f]{256}$/.test(key) || !key.startsWith(prefix) || key <= (i ? keys[i - 1] : cursor ?? ''))) {
      throw new Error('Invalid voucher key page');
    }
    if (!keys.length) break;
    const [result, ...extra] = await rpc('state_queryStorageAt', [keys, head]);
    if (extra.length || result?.block !== head || result.changes?.length !== keys.length) {
      throw new Error('Incomplete voucher balances');
    }
    const changes = new Map(result.changes);
    for (const key of keys) {
      const value = changes.get(key);
      if (!/^0x[0-9a-f]{36}$/.test(value ?? '')) throw new Error('Unsupported voucher account layout');
      const balance = uint128(Buffer.from(value.slice(2), 'hex'));
      entries++;
      supply += balance;
      if (balance > 0n) rows.push({account: key.slice(-64), balance});
    }
    if (keys.length < PAGE_SIZE) break;
    cursor = keys.at(-1);
  }
  return {rows, entries, supply};
}

export function encodeSnapshot({head, block, updatedAt, shards}) {
  const ranked = shards.flat().map(row => row.balance).sort((a, b) => a === b ? 0 : a > b ? -1 : 1);
  const pages = Math.ceil(ranked.length / BALANCE_PAGE);
  const balancesStart = HEADER_SIZE + pages * BALANCE_SIZE;
  const accountsStart = balancesStart + ranked.length * BALANCE_SIZE;
  const file = Buffer.alloc(accountsStart + ranked.length * RECORD_SIZE);
  const writeBalance = (balance, offset) => {
    file.writeBigUInt64LE(BigInt.asUintN(64, balance), offset);
    file.writeBigUInt64LE(balance >> 64n, offset + 8);
  };
  ranked.forEach((balance, i) => writeBalance(balance, balancesStart + i * BALANCE_SIZE));
  for (let page = 0; page < pages; page++) {
    const last = Math.min((page + 1) * BALANCE_PAGE, ranked.length) - 1;
    writeBalance(ranked[last], HEADER_SIZE + page * BALANCE_SIZE);
  }
  file.write(SNAPSHOT_MAGIC, 0, 'ascii');
  file.write(head.slice(2), 8, 'hex');
  file.writeDoubleLE(updatedAt, 40);
  file.writeUInt32LE(block, 48);
  file.writeUInt32LE(ranked.length, 52);
  let offset = accountsStart;
  shards.forEach((rows, shard) => {
    file.writeUInt32LE(offset, 56 + shard * 4);
    rows.sort((a, b) => a.account < b.account ? -1 : a.account === b.account ? 0 : 1);
    for (const row of rows) {
      file.write(row.account, offset, 'hex');
      writeBalance(row.balance, offset + 32);
      offset += RECORD_SIZE;
    }
  });
  file.writeUInt32LE(offset, 56 + 256 * 4);
  return file;
}

async function refresh(output) {
  const rpc = await openRpc();
  const temp = output + '.' + process.pid + '.tmp';
  try {
    const [genesis, head] = await Promise.all([rpc.call('chain_getBlockHash', [0]), rpc.call('chain_getFinalizedHead', [])]);
    if (genesis !== GENESIS || !HEX32.test(head ?? '')) throw new Error('Unexpected voucher chain');
    const [header, details, timestamp] = await Promise.all([
      rpc.call('chain_getHeader', [head]),
      rpc.call('state_getStorage', [DETAILS, head]),
      rpc.call('state_getStorage', [TIMESTAMP, head])
    ]);
    if (!/^0x[0-9a-f]{1,8}$/.test(header?.number ?? '') ||
        !/^0x[0-9a-f]{380}$/.test(details ?? '') || !/^0x[0-9a-f]{16}$/.test(timestamp ?? '')) {
      throw new Error('Missing finalized voucher asset metadata');
    }
    const block = Number(header.number), updatedAt = Number(Buffer.from(timestamp.slice(2), 'hex').readBigUInt64LE());
    if (!Number.isSafeInteger(updatedAt) || updatedAt <= 0 || updatedAt > Date.now() + 120000) {
      throw new Error('Invalid finalized voucher timestamp');
    }
    const asset = Buffer.from(details.slice(2), 'hex');
    const expected = asset.readUInt32LE(177), expectedSupply = uint128(asset, 128);
    console.log(`Scanning finalized block ${block} (${expected} asset accounts)`);
    const shards = new Array(256);
    let nextShard = 0, completed = 0, entries = 0, supply = 0n;
    try {
      await Promise.all(Array.from({length: 12}, async () => {
        while (nextShard < shards.length) {
          const shard = nextShard++;
          const result = await scanShard(rpc.call, shard, head);
          shards[shard] = result.rows;
          entries += result.entries;
          supply += result.supply;
          if (++completed % 32 === 0) console.log(`Scanned ${completed}/256 prefixes`);
        }
      }));
    } catch (error) {
      nextShard = shards.length;
      throw error;
    }
    if (entries !== expected || supply !== expectedSupply) throw new Error('Voucher balances do not reconcile to finalized asset details');
    const file = encodeSnapshot({head, block, updatedAt, shards});
    await writeFile(temp, file, {flag: 'wx'});
    await rename(temp, output);
    console.log(`Saved ${file.readUInt32LE(52)} positive balances at finalized block ${block}`);
  } finally {
    rpc.close();
    await rm(temp, {force: true});
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const output = process.argv[2];
  if (!output) throw new Error('Usage: node scripts/voucher-scan.mjs <snapshot path>');
  await refresh(output);
}
