import test from 'node:test';
import assert from 'node:assert/strict';
import {accountKey,blakeShort,decodeAccount} from '../chain.mjs';
import {buildUpstream,relay} from '../relay.mjs';
import {summarizeChannels,istStart,sumExact,fmtFlop,countdown,explorer,faucetRule,transferGrant} from '../data.mjs';
const w='5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY'; // Substrate public Alice, a documented test account
const x=(c)=>'0x'+c.repeat(64);
const now=Date.parse('2026-12-11T18:30:05Z');
const p={limit:100,offset:0,hasMore:false,total:3};
const rows=[
 {agent:w,channelId:x('a'),status:'settled',paymentStatus:'PAID',observationHead:'finalized',cooperative:true,escrow:'980000000000000000',minerPaid:'833000000000000000',settlement:{timestamp:now-1000}},
 {agent:w,channelId:x('b'),status:'open',paymentStatus:'LOCKED',escrow:'2000000000000000000',observationHead:'finalized',openedAt:now-30_000},
 {agent:w,channelId:x('c'),status:'timedout',paymentStatus:'REFUNDED',escrow:'800000000000000000',refunded:'800000000000000000',observationHead:'finalized',updatedAt:now-60_000},
];
test('BLAKE2b-128 known vector and malformed account rejection',()=>{
 assert.equal(Buffer.from(blakeShort(new Uint8Array(),16)).toString('hex'),'cae66941d9efbd404e4d88758ea67670');
 assert.equal(accountKey('not an address'),null);
 const alice=accountKey(w);assert.ok(alice?.endsWith('d43593c715fdd31c61141abd04a99fd6822c8558854ccde39a5684e7a56da27d'));
 assert.ok(alice?.startsWith('0x26aa394eea5630e07c48ae0c9558cef7b99d880ec681799c0cf30e8886371da9'));assert.equal(alice.length,162);
 assert.equal(accountKey(w.slice(0,-1)+'1'),null);
});
test('System.Account avoids floating point and reserved as free',()=>{
 const b=Buffer.alloc(80);b.writeUInt32LE(17);b.writeBigUInt64LE(5n,16);b.writeBigUInt64LE(1n,24);b.writeBigUInt64LE(22n,32);
 assert.deepEqual(decodeAccount('0x'+b.toString('hex')),{nonce:17,free:'18446744073709551621',reserved:'22'});
 assert.throws(()=>decodeAccount('0x42'));
 assert.throws(()=>decodeAccount(null));
});
test('IST midnight, exact totals, precision and countdown',()=>{
 assert.equal(istStart(now),Date.parse('2026-12-11T18:30:00Z'));
 assert.equal(istStart(now-6000),Date.parse('2026-12-10T18:30:00Z'));
 assert.equal(sumExact(['10000000000000000001','20000000000000000001']),'30000000000000000002');
 assert.equal(sumExact(['0',null]),null); assert.equal(fmtFlop('1'),'<0.000001'); assert.equal(countdown(now+90_000,now),'1m 30s');
});
test('settled gross, miner payment and locked/returned funds are independent',()=>{
 const z=summarizeChannels({data:rows,pagination:p},w,now,'utc');
 assert.equal(z.todayGross,'980000000000000000');assert.equal(z.todayMiner,'833000000000000000');
 assert.equal(z.escrow,'2000000000000000000');assert.equal(z.returned,'800000000000000000');
 assert.equal(z.recoverable,null);assert.equal(z.todaySessions,1);assert.equal(z.open,1);assert.equal(z.settled,1);
});
test('an incomplete wallet page cannot masquerade as totals',()=>{
 assert.equal(summarizeChannels({data:rows,pagination:{...p,hasMore:true}},w,now,'utc').todayGross,null);
 assert.equal(summarizeChannels({data:[...rows,rows[0]],pagination:p},w,now),null);
});
test('non-cooperative gross withheld; unfinalized channel excluded',()=>{
 const d=rows.map((r,i)=>i===0?{...r,cooperative:false}:r);
 assert.equal(summarizeChannels({data:d,pagination:p},w,now).lifetimeGross,null);
 d[0]={...d[0],observationHead:'best'};
 assert.equal(summarizeChannels({data:d,pagination:p},w,now).lifetimeGross,'0');
});
test('official signed-source payout is parsed for the exact recipient only',()=>{
 const t={hash:x('a'),blockHash:x('b'),timestamp:now,success:true,section:'utility',method:'batchAll',sender:w,params:[[{section:'balances',method:'transferKeepAlive',args:{dest:{Id:w},value:'10,000,000,000,000,000,000'}}]]};
 assert.equal(transferGrant(t,w,w),10n**19n); assert.equal(transferGrant({...t,success:false},w,w),null);
 assert.equal(transferGrant(t,w,'someone else'),null);
 const j={network:'testnet',stale:false,asOf:new Date(now).toISOString(),faucet:{signer:w,status:'open',funded:true,agent:{minimumRefillSpendFlop:'0.425',refillFlop:10,rolling24HourCapFlop:1000,refillSpendMultiplier:2,queue:{accepting:true}}}};
 assert.equal(faucetRule(j,now).min,425000000000000000n);assert.equal(faucetRule({...j,stale:true},now),null);
});
test('links and relay allow fixed official public reads only',async()=>{
 assert.equal(explorer('channel',x('a')),'https://testnet.flopscan.io/channels/'+x('a'));
 assert.equal(explorer('tx','javascript:alert(1)'),null);
 assert.equal(buildUpstream('channels',w),'https://testnet.flopscan.io/api/compute-channels?agent='+w+'&limit=100&offset=0');
 const forbidden=async()=>{throw new Error('Unexpected origin');};
 assert.equal((await relay(new Request('https://example.test/api/chain',{method:'POST'}),{fetcher:forbidden})).status,405);
 for(const path of ['/api/http/evil','/api/limits?url=https://evil.test','/api/claim/'+w]) assert.ok((await relay(new Request('https://example.test'+path),{fetcher:forbidden})).status>=400);
 const response=await relay(new Request('https://example.test/api/limits'),{fetcher:async(u,opt)=>{
   assert.equal(u,'https://faucet.flop.network/limits');assert.equal(opt.redirect,'manual');return Response.json({test:true});
 }});
 assert.equal(response.status,200);assert.deepEqual(await response.json(),{test:true});
});
test('RPC relay verifies genesis, finalized block and uses read methods only',async()=>{
 const genesis='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800', head=x('1');
 const response=await relay(new Request('https://example.test/api/final-balance/'+w),{fetcher:async(u,opt)=>{
   assert.equal(u,'https://testnet.flop.network/');assert.equal(opt.method,'POST');
   const rows=JSON.parse(opt.body).map(r=>{
     const results={chain_getBlockHash:genesis,chain_getFinalizedHead:head,state_getStorage:'0x'+'00'.repeat(80),chain_getHeader:{number:'0x1a'}};
     assert.ok(Object.hasOwn(results,r.method));
     if(r.method==='state_getStorage')assert.deepEqual(r.params,[accountKey(w),head]);
     return {id:r.id,result:results[r.method]};
   });return Response.json(rows);
 }});
 assert.equal(response.status,200);assert.equal((await response.json()).blockNumber,26);
});

test('relay will neither follow an external redirect nor a same-domain auth redirect',async()=>{
 for(const location of ['https://other.example/limits','/auth']){
   let calls=0;
   const response=await relay(new Request('https://example.test/api/limits'),{fetcher:async()=>{calls++;return new Response('',{status:302,headers:{location}});}});
   assert.equal(response.status,502);assert.equal(calls,1);
 }
});
