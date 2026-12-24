import {accountKey,decodeAccount,HEX32,distinctAddresses,MAX_WALLETS} from './chain.mjs';
import {isKnownRuntime,metadataMatches,FEE_KEY,decodeFeeMultiplier,countPending} from './network.mjs';
const RPC='https://testnet.flop.network';
const GENESIS='0x918abd58fb16306b30ef3886514cfaebffecb4de43e82b6f8ec4795c43cfd800';
/**
 * Browser relay for public, read-only FLOP Testnet data.
 * No forwarded headers, caller-configurable hosts, RPC writes, or credentials.
 */
const EXPLORER='https://testnet.flopscan.io';
const FAUCET='https://faucet.flop.network';
export const ADDR=/^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const ENDPOINTS=new Set(['account','vouchers','transactions','channels','spend']);
const NO_CACHE={'Cache-Control':'no-store','Content-Type':'application/json; charset=utf-8',
 'X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:NO_CACHE});
const SIZE_MAX=3_000_000;
async function readLimited(response){
  if(!response.body)throw new Error('Empty upstream response');
  const rd=response.body.getReader(), decoder=new TextDecoder();
  let text='', count=0;
  try {
    for(;;){
      const {done,value}=await rd.read(); if(done)break;
      count+=value.byteLength; if(count>SIZE_MAX)throw new Error('Oversize upstream response');
      text+=decoder.decode(value,{stream:true});
    }
    return JSON.parse(text+decoder.decode());
  }finally{await rd.cancel().catch(()=>{});}
}
export function buildUpstream(route, address){
  if(route==='limits'&&!address)return FAUCET+'/limits';
  if(route==='chain'&&!address)return FAUCET+'/chain';
  if(!ENDPOINTS.has(route)||!ADDR.test(address??''))return null;
  if(route==='channels')return EXPLORER+'/api/compute-channels?agent='+address+'&limit=100&offset=0';
  if(route==='spend')return EXPLORER+'/api/accounts/'+address+'/inference-spend';
  if(route==='transactions')return EXPLORER+'/api/accounts/'+address+'/transactions?limit=100&offset=0';
  return EXPLORER+'/api/accounts/'+address+(route==='account'?'':'/'+route);
}
async function officialFetch(target, options, fetcher){
  const from=new URL(target);
  let current=from;
  for(let i=0;i<3;i++){
    const res=await fetcher(current.href,{...options,redirect:'manual'});
    if(![301,302,303,307,308].includes(res.status))return res;
    const dest=res.headers.get('location');
    if(!dest)throw new Error('Upstream redirect has no target');
    const next=new URL(dest,current);
    const path=(p)=>p.replace(/\/$/,'')||'/';
    if(next.origin!==from.origin||path(next.pathname)!==path(from.pathname)||next.search!==from.search||next.username||next.password||next.hash||
      (options.method==='POST'&&![307,308].includes(res.status)))
      throw new Error('Upstream redirect outside pinned request');
    if(current.href===next.href)throw new Error('Upstream redirect loop');
    current=next;
  }
  throw new Error('Upstream redirect limit');
}
async function rpc(items,fetcher,signal){
  const payload=items.map(([method,params],i)=>({jsonrpc:'2.0',id:i+1,method,params}));
  const r=await officialFetch(RPC,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal},fetcher);
  if(!r.ok)throw new Error('RPC unavailable');
  const j=await readLimited(r);
  return payload.map(x=>{const row=Array.isArray(j)&&j.find(y=>y.id===x.id);if(!row||!Object.hasOwn(row,'result'))throw new Error('RPC result unavailable');return row.result;});
}
async function readHead(fetcher,signal){
  const [genesis,head]=await rpc([['chain_getBlockHash',[0]],['chain_getFinalizedHead',[]]],fetcher,signal);
  if(genesis!==GENESIS||!HEX32.test(head??''))throw new Error('Wrong network or missing finality');
  return head;
}
async function finalBalance(address,fetcher,signal){
  const key=accountKey(address);if(!key)return json({error:'Invalid FLOP address'},400);
  const head=await readHead(fetcher,signal);
  const [storage,header]=await rpc([['state_getStorage',[key,head]],['chain_getHeader',[head]]],fetcher,signal);
  if(!/^0x[0-9a-f]{1,12}$/i.test(header?.number??''))throw new Error('Missing finalized height');
  return json({address,head,blockNumber:Number(header.number),...decodeAccount(storage)});
}
async function manyBalances(addresses,fetcher,signal){
  if(!distinctAddresses(addresses))return json({error:'Invalid FLOP addresses'},400);
  const keys=addresses.map(accountKey);
  const head=await readHead(fetcher,signal);
  const values=await rpc([...keys.map(k=>['state_getStorage',[k,head]]),['chain_getHeader',[head]]],fetcher,signal);
  const header=values.pop();
  if(!/^0x[0-9a-f]{1,12}$/i.test(header?.number??''))throw new Error('Missing finalized height');
  return json(values.flatMap((storage,i)=>{try{return [{address:addresses[i],head,blockNumber:Number(header.number),...decodeAccount(storage)}];}catch{return [];}}));
}
const decimalFee=(v)=>typeof v==='string'&&/^\d{1,50}$/.test(v)?v:
  typeof v==='string'&&/^\d{1,3}(,\d{3})+$/.test(v)?v.replaceAll(',',''):null;
export function txFeeEvidence(row){
  if(!Array.isArray(row?.events)||!accountKey(row.sender))return null;
  const paid=row.events.filter(e=>e?.section==='transactionPayment'&&e.method==='TransactionFeePaid');
  const matched=paid.length===1&&paid[0].data?.who===row.sender?decimalFee(paid[0].data.actualFee):null;
  const failures=row.events.filter(e=>e?.section==='system'&&e.method==='ExtrinsicFailed');
  const module=failures.length===1?failures[0].data?.dispatchError?.Module:null;
  const dispatch=failures[0]?.data?.dispatchError;
  const otherErrors=new Set(['Other','CannotLookup','BadOrigin','ConsumerRemaining','NoProviders','TooManyConsumers','Token','Arithmetic','Transactional','Exhausted','Corruption','Unavailable','RootNotAllowed']);
  const completeModule=module&&/^\d+$/.test(String(module.index))&&/^0x[0-9a-f]{8}$/i.test(module.error??'');
  const knownOther=typeof dispatch==='string'?otherErrors.has(dispatch):
    dispatch&&Object.keys(dispatch).length===1&&otherErrors.has(Object.keys(dispatch)[0]);
  const completeFailure=row.success===true||failures.length===1&&Boolean(completeModule||knownOther);
  return {sender:row.sender,section:row.section,method:row.method,fee:matched,completeFailure,
    offerNonceUsed:row.success===false&&String(module?.index)==='103'&&module?.error==='0x34000000',
    settled:row.success===true&&row.events.some(e=>e?.section==='computeChannel'&&['Settled','CertificateSettled'].includes(e.method))};
}
async function txFinal(hash,fetcher,signal){
  const t=await officialFetch(EXPLORER+'/api/transactions/'+hash,{method:'GET',signal},fetcher);
  if(!t.ok)throw new Error('Explorer transaction unavailable');
  const row=await readLimited(t);
  if(row.hash!==hash||!Number.isSafeInteger(row.blockNumber)||row.blockNumber<0||!HEX32.test(row.blockHash??'')||typeof row.success!=='boolean')throw new Error('Invalid transaction evidence');
  const head=await readHead(fetcher,signal);
  const [header,canon]=await rpc([['chain_getHeader',[head]],['chain_getBlockHash',[row.blockNumber]]],fetcher,signal);
  if(!/^0x[0-9a-f]{1,12}$/i.test(header?.number??''))throw new Error('Missing finalized height');
  return json({hash,blockNumber:row.blockNumber,finalized:row.blockNumber<=Number(header.number)&&canon===row.blockHash,success:row.success,timestamp:row.timestamp,feeEvidence:txFeeEvidence(row)});
}
// Independent bounded results; a disabled/oversized pending RPC never hides a verified fee.
let knownLayout=false, networkCache=null;
async function networkHealth(fetcher,signal,cacheNetwork){
  const started=Date.now();
  if(cacheNetwork&&networkCache&&started-networkCache.at<45000)return json(networkCache);
  const head=await readHead(fetcher,signal);
  const safe=async p=>{try{return await p;}catch{return null;}};
  // Small finalized fee evidence first; do not let a large mempool read
  // starve the independent multiplier or its finalized block header.
  const state=await safe(rpc([['state_getRuntimeVersion',[head]],['state_getRuntimeVersion',[]],
    ['chain_getHeader',[head]],['state_getStorage',[FEE_KEY,head]]],fetcher,signal));
  const [finalVersion,bestVersion,header,rawMultiplier]=state??[];
  const feeBlock=/^0x[0-9a-f]{1,12}$/i.test(header?.number??'')?Number(header.number):null;
  const feeMultiplier=isKnownRuntime(finalVersion)&&feeBlock!==null?decodeFeeMultiplier(rawMultiplier):null;
  let layout=isKnownRuntime(finalVersion)&&isKnownRuntime(bestVersion);
  // A missing metadata result disables call classification, not observed depth.
  const pool=safe(rpc([['author_pendingExtrinsics',[]]],fetcher,signal));
  if(layout&&!knownLayout){
    const metadata=await safe(rpc([['state_getMetadata',[head]]],fetcher,signal));
    knownLayout=Boolean(await safe(metadataMatches(metadata?.[0])));
  }
  layout=layout&&knownLayout;
  const pending=await pool;
  // An upgrade between the initial version observation and the pool read is
  // treated as unknown layout. Pool depth remains available.
  if(layout&&Array.isArray(pending?.[0])){
    const post=await safe(rpc([['state_getRuntimeVersion',[]]],fetcher,signal));
    layout=isKnownRuntime(post?.[0]);
  }
  const result={at:started,...countPending(pending?.[0],layout),feeMultiplier,
    feeBlock:feeMultiplier!==null?feeBlock:null};
  if(cacheNetwork)networkCache=result;
  return json(result);
}
export async function relay(request,{fetcher=fetch,voucherSnapshot,cacheNetwork=fetcher===fetch}={}){
  const u=new URL(request.url); if(request.method!=='GET')return json({error:'GET only'},405);
  if(u.search||u.hash)return json({error:'Query not supported'},400);
  const parts=u.pathname.split('/').filter(Boolean);
  if(parts.length<2||parts.length>2+MAX_WALLETS||parts[0]!=='api')return json({error:'Unknown path'},404);
  if(parts[1]==='voucher-ranks'){
    const addresses=parts.slice(2);
    if(!distinctAddresses(addresses)){
      return json({error:'Distinct public FLOP addresses required'},400);
    }
    try{
      if(voucherSnapshot)return json(await voucherSnapshot(addresses));
    }catch{
      // Keep the rest of the dashboard independent of snapshot availability.
    }
    return json({error:'Voucher rank snapshot unavailable'},503);
  }
  const target=buildUpstream(parts[1],parts[2]);
  const many=parts[1]==='balances'&&distinctAddresses(parts.slice(2));
  if(parts.length>3&&!many)return json({error:'Unsupported public read'},404);
  const isBalance=parts[1]==='final-balance'&&ADDR.test(parts[2]??'');
  const isTx=parts[1]==='tx-final'&&HEX32.test(parts[2]??'');
  const isNetwork=parts[1]==='network-health'&&parts.length===2;
  if(!target&&!isBalance&&!isTx&&!many&&!isNetwork)return json({error:'Unsupported public read'},404);
  const ctl=new AbortController(), timer=setTimeout(()=>ctl.abort(),14000);
  try{
    if(isNetwork)return await networkHealth(fetcher,ctl.signal,cacheNetwork);
    if(many)return await manyBalances(parts.slice(2),fetcher,ctl.signal);
    if(isBalance)return await finalBalance(parts[2],fetcher,ctl.signal);
    if(isTx)return await txFinal(parts[2],fetcher,ctl.signal);
    const r=await officialFetch(target,{method:'GET',headers:{Accept:'application/json'},signal:ctl.signal},fetcher);
    if(!r.ok)return json({error:'Official source unavailable',upstreamStatus:r.status},r.status===429?429:502);
    if(!String(r.headers.get('content-type')).includes('json'))return json({error:'Official source did not return JSON'},502);
    return json(await readLimited(r));
  }catch(e){
    const msg=String(e?.message??'');
    const reason=ctl.signal.aborted?'timeout':/illegal invocation/i.test(msg)?'runtime invocation':
      /outside pinned/.test(msg)?'upstream redirect outside pinned source':/redirect/i.test(msg)?'unexpected upstream redirect':/json|parse|syntax/i.test(msg)?'invalid upstream JSON':
      /rate|429|connections/i.test(msg)?'upstream rate limit':/network|fetch|connection|dns/i.test(msg)?'upstream connection':
      /storage|height|finality|official|wrong network|RPC/i.test(msg)?'unverified official data':'runtime or upstream error';
    return json({error:'Official source unavailable or timed out',reason},502);
  }
  finally{clearTimeout(timer);}
}
