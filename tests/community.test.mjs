import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,cp,mkdtemp,rm,readdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {normalizeWallets,loadWallets,WALLET_KEY,LEGACY_KEY,timeMode} from '../wallet-config.mjs';
import {dayStart,fmtTime,summarizeFeeLedger,ledgerCandidates} from '../data.mjs';
import {decodeDirectOpen,countPending,decodeFeeMultiplier,isKnownRuntime,FEE_KEY} from '../network.mjs';
import {txFeeEvidence,relay} from '../relay.mjs';
import {makeDemo} from '../demo.mjs';
const a='5GrwvaEF5zXb26Fz9rcQpDWS57CtERHpNehXCPcNoHGKutQY', b='5C62Ck4UrFPiBtoCmeSrgF7x9yv9mn38446dhCpsi2mLHiFT';
const c='5C7LYpP2ZH3tpKbvVvwiVe54AapxErdPBbvkYhe6y9ZBkqWt';
const hash=x=>'0x'+x.repeat(64),now=Date.parse('2026-12-24T01:30Z');
test('wallet storage migration, labels, duplicates, cap and empty list',()=>{
  assert.deepEqual(loadWallets(k=>k===LEGACY_KEY?[a,b]:null),[{address:a,label:'Wallet 1'},{address:b,label:'Wallet 2'}]);
  assert.deepEqual(loadWallets(k=>k===WALLET_KEY?[]:[a,b]),[]);
  assert.deepEqual(normalizeWallets([{address:' '+a+' ',label:' Research '},{address:b,label:'x'.repeat(50)},c]),[
    {address:a,label:'Research'},{address:b,label:'x'.repeat(40)},{address:c,label:'Wallet 3'}]);
  assert.equal(normalizeWallets([a,a]),null);assert.equal(normalizeWallets(Array(9).fill(a)),null);
  assert.equal(normalizeWallets(['invalid']),null);assert.equal(timeMode('IST'),'local');
});
test('UTC and browser-local day boundaries including DST',()=>{
  const before=process.env.TZ;try{
    process.env.TZ='Asia/Kolkata';
    assert.equal(dayStart(Date.parse('2026-12-11T18:30:05Z'),'local'),Date.parse('2026-12-11T18:30:00Z'));
    assert.equal(dayStart(now,'utc'),Date.parse('2026-12-24T00:00Z'));
    process.env.TZ='America/New_York';
    assert.equal(dayStart(Date.parse('2026-03-08T20:30Z'),'local'),Date.parse('2026-03-08T05:00Z'));
    assert.equal(dayStart(Date.parse('2026-03-09T02:30Z'),'local'),Date.parse('2026-03-08T05:00Z'));
    assert.match(fmtTime(now,'utc'),/UTC/i);
  }finally{if(before===undefined)delete process.env.TZ;else process.env.TZ=before;}
});
const compact=n=>n<64?[n<<2]:[(n<<2|1)&255,n>>6];
function envelope(body){return '0x'+Buffer.from([...compact(body.length),...body]).toString('hex');}
const signed=(pallet,call,{sig=1,era=[0],nonce=[0],tip=[0],mode=0}={})=>envelope([0x84,0,...Array(32).fill(1),sig,...Array(sig>=2?65:64).fill(2),...era,...nonce,...tip,mode,pallet,call,0]);
test('direct open counts exact v4 envelope and signed extension order',()=>{
  for(const call of [0,25,52])assert.equal(decodeDirectOpen(signed(103,call)),true);
  assert.equal(decodeDirectOpen(signed(103,52,{sig:2,era:[1,3],nonce:[1,1],tip:[1,1],mode:1})),true);
  assert.equal(decodeDirectOpen(envelope([0x04,103,0,0])),true);
  assert.equal(decodeDirectOpen(signed(103,9)),false);
  assert.equal(decodeDirectOpen(signed(1,0)),false);
  assert.equal(decodeDirectOpen(signed(103,52,{mode:2})),null);
  assert.equal(decodeDirectOpen('0x0084'),null);
  assert.equal(decodeDirectOpen(envelope([0x85,103,0])),null);
  assert.equal(countPending([signed(103,52),signed(1,0)],true).openCount,1);
  assert.deepEqual(countPending([],true).pendingTotal,0);
  assert.equal(countPending([signed(103,52)],false).openCount,null);
  assert.equal(countPending([signed(103,52),'0x0084'],true).openCount,null);
  assert.equal(countPending(null,true).pendingTotal,null);
});
test('fixed point fee multiplier is exact and runtime gate rejects changed spec',()=>{
  const raw=Buffer.alloc(16);raw.writeBigUInt64LE(100000000000000000000n&((1n<<64n)-1n));raw.writeBigUInt64LE(100000000000000000000n>>64n,8);
  assert.equal(decodeFeeMultiplier('0x'+raw.toString('hex')),'100000000000000000000');
  assert.equal(decodeFeeMultiplier('0x00'),null);
  assert.ok(isKnownRuntime({specName:'flop-testnet',specVersion:1014058,transactionVersion:2}));
  assert.ok(!isKnownRuntime({specName:'flop-testnet',specVersion:1014059,transactionVersion:2}));
});
const row=(i,method,success=true)=>({sender:a,section:'computeChannel',method,success,hash:hash(i),blockHash:hash('d'),timestamp:now});
const feeEvent=(fee,who=a)=>({section:'transactionPayment',method:'TransactionFeePaid',data:{who,actualFee:fee}});
const failEvent=error=>({section:'system',method:'ExtrinsicFailed',data:{dispatchError:{Module:{index:'103',error}}}});
test('fee evidence classifies exact 103/0x34000000 and matching actualFee payer only',()=>{
  const failed=row('1','openChannelWithOffer',false),good=row('2','openChannelWithProfiledOffer');
  assert.deepEqual(txFeeEvidence({...failed,events:[feeEvent('1,000,000,000,000,000,001'),failEvent('0x34000000')]}),{
    sender:a,section:'computeChannel',method:failed.method,fee:'1000000000000000001',completeFailure:true,offerNonceUsed:true,settled:false});
  assert.equal(txFeeEvidence({...failed,events:[feeEvent('1'),failEvent('0x84000000')]}).offerNonceUsed,false);
  assert.equal(txFeeEvidence({...good,events:[feeEvent('1',b)]}).fee,null);
  assert.equal(txFeeEvidence({...good,events:[feeEvent('1'),feeEvent('2')]}).fee,null);
});
test('fee ledger is exact, finalized, bounded, and unknown evidence is not zero',()=>{
  const rows=[row('1','openChannelWithOffer',false),row('2','openChannelWithProfiledOffer'),row('3','settle'),row('4','openChannel',false),row('5','forceSettle')];
  const proofs=new Map(rows.slice(0,4).map((r,i)=>[r.hash,{hash:r.hash,finalized:true,success:r.success,feeEvidence:txFeeEvidence({...r,events:[feeEvent(String(10n**18n+BigInt(i))),...(i===0?[failEvent('0x34000000')]:i===3?[failEvent('0x84000000')]:i===2?[{section:'computeChannel',method:'Settled'}]:[])]})}]));
  const ledger=summarizeFeeLedger(rows,proofs,a,now);
  assert.equal(ledger.nonceFees,'1000000000000000000');assert.equal(ledger.nonceCount,1);
  assert.equal(ledger.openFees,'1000000000000000001');assert.equal(ledger.settleFees,'1000000000000000002');
  assert.equal(ledger.partial,false);
  proofs.get(rows[1].hash).finalized=false;
  assert.equal(summarizeFeeLedger(rows,proofs,a,now).openFees,null);
  assert.equal(ledgerCandidates(Array(8).fill(rows[0]),a).length,6);
  assert.equal(summarizeFeeLedger(Array(8).fill(rows[0]),proofs,a,now).partial,true);
});
test('network route has fixed read methods and unavailable RPC remains honest',async()=>{
  const genesis='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800',head=hash('1');
  const allowed={chain_getBlockHash:genesis,chain_getFinalizedHead:head,chain_getHeader:{number:'0x123'},state_getRuntimeVersion:{specName:'flop-testnet',specVersion:999,transactionVersion:2}};
  const r=await relay(new Request('https://example.test/api/network-health'),{fetcher:async(u,opt)=>{
    assert.equal(u,'https://testnet.flop.network/');assert.equal(opt.method,'POST');
    return Response.json(JSON.parse(opt.body).map(req=>{
      if(req.method==='state_getStorage')assert.deepEqual(req.params,[FEE_KEY,head]);
      if(req.method==='author_pendingExtrinsics')return {id:req.id,error:{code:-32601}};
      if(req.method==='state_getStorage')return {id:req.id,result:'0x'+'00'.repeat(16)};
      assert.ok(Object.hasOwn(allowed,req.method));return {id:req.id,result:allowed[req.method]};
    }));
  }});
  assert.equal(r.status,200);const result=await r.json();assert.equal(result.pendingTotal,null);assert.equal(result.openCount,null);assert.equal(result.feeMultiplier,null);
  const partial=await relay(new Request('https://example.test/api/network-health'),{fetcher:async(u,opt)=>Response.json(JSON.parse(opt.body).map(req=>({id:req.id,result:req.method==='author_pendingExtrinsics'?[signed(103,52)]:req.method==='state_getStorage'?null:allowed[req.method]})))});
  const depth=await partial.json();assert.equal(depth.pendingTotal,1);assert.equal(depth.openCount,null);assert.ok(!JSON.stringify(depth).includes(signed(103,52)));
});
test('synthetic preview does not use real SS58 or explorer links; llms.txt and static files are in build',async()=>{
  const model=makeDemo('utc',now);assert.equal(model.wallets.length,2);assert.ok(model.wallets.every(w=>w.address.startsWith('synthetic-')));
  assert.match(await readFile(new URL('../llms.txt',import.meta.url),'utf8'),/\/api\/network-health/);
  const build=await readFile(new URL('../scripts/build.mjs',import.meta.url),'utf8');assert.match(build,/llms\.txt/);
  const shell=await readFile(new URL('../sw.js',import.meta.url),'utf8');assert.match(shell,/shell-v5-community/);assert.match(shell,/wallet-config\.mjs/);
});

test('known finalized fee multiplier survives disabled pending and unverified metadata',async()=>{
  const genesis='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800',head=hash('1');
  const fixed={chain_getBlockHash:genesis,chain_getFinalizedHead:head,chain_getHeader:{number:'0x123'},
    state_getRuntimeVersion:{specName:'flop-testnet',specVersion:1014058,transactionVersion:2},
    state_getMetadata:'0x1234',state_getStorage:'0x000064a7b3b6e00c0100000000000000'};
  const response=await relay(new Request('https://example.test/api/network-health'),{fetcher:async(_,opt)=>Response.json(JSON.parse(opt.body).map(req=>
    req.method==='author_pendingExtrinsics'?{id:req.id,error:{code:-32601}}:{id:req.id,result:fixed[req.method]}))});
  const r=await response.json();assert.equal(response.status,200);assert.equal(r.pendingTotal,null);assert.equal(r.openCount,null);
  assert.equal(r.feeBlock,0x123);assert.equal(r.feeMultiplier,decodeFeeMultiplier(fixed.state_getStorage));
});
test('actual static build includes llms.txt, demo, service worker and no snapshot binary',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'flop-static-test-'));
  try{
    for(const name of ['index.html','app.css','app.mjs','data.mjs','chain.mjs','wallet-config.mjs','demo.mjs','llms.txt','manifest.webmanifest','sw.js','_headers','_routes.json','icons','scripts/build.mjs']){
      await cp(new URL('../'+name,import.meta.url),join(dir,name),{recursive:true});
    }
    execFileSync(process.execPath,['scripts/build.mjs'],{cwd:dir});
    for(const path of ['llms.txt','demo.mjs','wallet-config.mjs','sw.js','icons/preview.png'])assert.ok((await readFile(join(dir,'public',path))).length);
    const all=await readdir(join(dir,'public'),{recursive:true});assert.ok(all.every(p=>!p.endsWith('.bin')));
  }finally{await rm(dir,{recursive:true,force:true});}
});
