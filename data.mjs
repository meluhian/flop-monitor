import {accountKey,HEX32,distinctAddresses} from './chain.mjs';
export const BACKOFF_MAX=300000;
const E=10n**18n, H=3600000, DAY=24*H, CAP=100;
const SCAN='https://testnet.flopscan.io';
const ist=new Intl.DateTimeFormat('en-IN',{timeZone:'Asia/Kolkata',day:'numeric',month:'short',hour:'numeric',minute:'2-digit',hour12:true});
const atomic=(v)=>typeof v==='string'&&/^\d{1,50}$/.test(v)?BigInt(v):null;
const count=(v)=>Number.isSafeInteger(v)&&v>=0?v:null;
const time=(n)=>Number.isSafeInteger(n)&&n>0&&n<8.64e15?n:null;
const signed=(v)=>typeof v==='string'&&/^\d{1,3}(,\d{3})+$/.test(v)?atomic(v.replaceAll(',','')):atomic(v);
const decimal=(v)=>{
  if(typeof v!=='string'&&typeof v!=='number')return null;
  const s=String(v);if(!/^\d{1,18}(\.\d{1,18})?$/.test(s))return null;
  const [a,b='']=s.split('.');return BigInt(a)*E+BigInt(b.padEnd(18,'0'));
};
const wire=n=>n===null?null:String(n);
export const validAddress=v=>accountKey(v)!==null;
export function fmtIST(n){return time(n)!==null?ist.format(new Date(n)):'—';}
export function fmtTime(n,mode='local'){
  if(time(n)===null)return '—';
  return new Intl.DateTimeFormat(undefined,{...(mode==='utc'?{timeZone:'UTC'}:{}),day:'numeric',month:'short',hour:'numeric',minute:'2-digit',timeZoneName:'short'}).format(new Date(n));
}
export function dayStart(n,mode='local'){
  const d=new Date(n);
  return mode==='utc'?d.setUTCHours(0,0,0,0):d.setHours(0,0,0,0);
}

export function fmtCount(n){return count(n)!==null?n.toLocaleString():'—';}
export function fmtFlop(v){
  const n=typeof v==='bigint'?v:atomic(v);if(n===null)return '—';
  const whole=n/E, frac=String(n%E).padStart(18,'0').slice(0,6).replace(/0+$/,'');
  if(n>0n&&whole===0n&&!frac)return '<0.000001';
  return whole.toLocaleString()+(frac?'.'+frac:'');
}
export function sumExact(xs){const nums=xs.map(atomic);return !nums.length||nums.some(x=>x===null)?null:String(nums.reduce((s,v)=>s+v,0n));}
export function istStart(n){return Math.floor((n+5.5*H)/DAY)*DAY-5.5*H;}
export function countdown(eta,n=Date.now()){
  const ms=Math.max(0,eta-n);if(ms===0)return 'Window cleared; recheck';
  const sec=Math.ceil(ms/1000), h=Math.floor(sec/3600), m=Math.floor(sec%3600/60);
  return (h?h+'h ':'')+(m?m+'m ':'')+(h?'':sec%60+'s');
}
export function explorer(kind,id){
  if(kind==='address'&&validAddress(id))return SCAN+'/account/'+id;
  if(!HEX32.test(id??''))return null;
  return kind==='tx'?SCAN+'/transactions/'+id:kind==='channel'?SCAN+'/channels/'+id:null;
}
function numericSum(xs){return xs.some(x=>x===null)?null:xs.reduce((a,b)=>a+b,0n);}
const goodTx=(r)=>r&&HEX32.test(r.hash??'')&&HEX32.test(r.blockHash??'')&&time(r.timestamp)!==null&&typeof r.success==='boolean';
const labelOf=(r)=>{if(r.section==='computeChannel'&&String(r.method??'').startsWith('open'))return 'Open compute channel';if(r.section==='computeChannel'&&r.method==='timeout')return 'Channel timeout';return [r.section,r.method].filter(Boolean).join('.')||'Transaction';};
export function summarizeChannels(response,address,now,mode='local'){
  const d=response?.data, p=response?.pagination;
  if(!Array.isArray(d)||p?.offset!==0||!(p?.hasMore===true||p?.hasMore===false)||d.some(x=>x.agent!==address||!HEX32.test(x.channelId??''))||new Set(d.map(x=>x.channelId)).size!==d.length)return null;
  const complete=p.hasMore===false&&p.total===d.length;
  const confirmed=d.filter(x=>x.observationHead==='finalized');
  const paid=confirmed.filter(x=>x.status==='settled'&&x.paymentStatus==='PAID');
  const today=paid.filter(x=>time(x.settlement?.timestamp)!==null&&x.settlement.timestamp>=dayStart(now,mode)&&x.settlement.timestamp<=now+120000);
  const completePaid=complete&&paid.every(x=>time(x.settlement?.timestamp)!==null);
  const miner=x=>atomic(x.minerPaid);
  const gross=x=>x.cooperative===true?atomic(x.escrow):null;
  const locked=confirmed.filter(x=>x.paymentStatus==='LOCKED');
  const refunded=confirmed.filter(x=>x.paymentStatus==='REFUNDED');
  return {complete,paid,settled:complete?paid.length:null,open:complete?confirmed.filter(x=>x.status==='open').length:null,
    escrow:complete?wire(numericSum(locked.map(x=>atomic(x.escrow)))):null,
    recoverable:complete&&locked.length===0?'0':null,
    returned:complete?wire(numericSum(refunded.map(x=>atomic(x.refunded)))):null,
    todayMiner:completePaid?wire(numericSum(today.map(miner))):null,
    todayGross:completePaid?wire(numericSum(today.map(gross))):null,
    lifetimeGross:complete?wire(numericSum(paid.map(gross))):null,
    lifetimeMiner:complete?wire(numericSum(paid.map(miner))):null,
    todaySessions:completePaid?today.length:null,
    history:d.slice().sort((a,b)=>(b.updatedAt??0)-(a.updatedAt??0)).slice(0,10).map(x=>({id:x.channelId,
      label:x.status==='open'?'Open channel':x.paymentStatus==='REFUNDED'?'Refunded channel':'Compute channel',
      amount:x.paymentStatus==='PAID'?wire(gross(x)):x.paymentStatus==='REFUNDED'?wire(atomic(x.refunded)):wire(atomic(x.escrow)),
      time:time(x.settlement?.timestamp??x.updatedAt??x.openedAt),
      status:x.observationHead!=='finalized'?'unfinalized':x.paymentStatus==='REFUNDED'?'refunded':x.paymentStatus==='PAID'?'settled':x.paymentStatus==='LOCKED'?'locked':x.status}))
  };
}
export function transferGrant(row,address,signer){
  if(!goodTx(row)||!row.success||row.sender!==signer)return null;
  const matching=(c)=>c?.section==='balances'&&['transferKeepAlive','transferAllowDeath'].includes(c.method)&&
    (c.args?.dest?.Id??c.args?.dest?.id??c.args?.dest)===address;
  if(row.section==='utility'&&row.method==='batchAll'&&Array.isArray(row.params?.[0])){
    const a=row.params[0].filter(matching);
    if(a.length===1)return signed(a[0].args.value);
  }
  if(row.section==='balances'&&['transferKeepAlive','transferAllowDeath'].includes(row.method)&&
    (row.params?.[0]?.Id??row.params?.[0]?.id??row.params?.[0])===address)return signed(row.params?.[1]);
  return null;
}
export function faucetRule(limits,now){
  const f=limits?.faucet?.agent;
  const asOf=typeof limits?.asOf==='string'?Date.parse(limits.asOf):limits?.asOf;
  if(limits?.network!=='testnet'||limits?.stale!==false||!Number.isFinite(asOf)||now-asOf>10*60000||asOf>now+120000)return null;
  const base=decimal(f?.refillFlop),cap=decimal(f?.rolling24HourCapFlop),min=decimal(f?.minimumRefillSpendFlop);
  if(base===null||cap===null||min===null||!Number.isSafeInteger(f?.refillSpendMultiplier)||!validAddress(limits.faucet?.signer??''))return null;
  return {base,cap,min,multiplier:BigInt(f.refillSpendMultiplier),signer:limits.faucet.signer,open:limits.faucet.status==='open'&&limits.faucet.funded===true&&f.queue?.accepting===true};
}
const endpoint=(route,id)=>new URL('./api/'+route+(id?'/'+id:''),location.href).href;
async function get(route,id,signal){
  const r=await fetch(endpoint(route,id),{signal,cache:'no-store',credentials:'omit',headers:{Accept:'application/json'}});
  if(!r.ok)throw new Error('Official read unavailable');
  return r.json();
}
export async function readCombinedRank(addresses, signal) {
  if(!distinctAddresses(addresses))throw new Error('Invalid wallets');
  const result = await get('voucher-ranks', addresses.join('/'), signal);
  if (!Array.isArray(result?.addresses) || result.addresses.length !== addresses.length ||
      !addresses.every((address, i) => address === result.addresses[i]) ||
      count(result.holders) === null || count(result.rank) === null || result.rank < 1 ||
      result.rank > result.holders + 1 || time(result.updatedAt) === null ||
      result.updatedAt > Date.now() + 120000 || count(result.block) === null) {
    throw new Error('Invalid voucher rank snapshot');
  }
  const expected = result.rank <= result.holders ? 100 * result.rank / result.holders : null;
  if (result.topPercent !== expected) throw new Error('Invalid voucher rank percentage');
  if(!Array.isArray(result.individual)||result.individual.length!==addresses.length||atomic(result.combinedBalance)===null||
    result.individual.some((row,i)=>row.address!==addresses[i]||atomic(row.balance)===null||count(row.rank)===null||row.rank<1||row.rank>result.holders+1||
    row.topPercent!==(row.rank<=result.holders?100*row.rank/result.holders:null))||
    result.combinedBalance!==sumExact(result.individual.map(x=>x.balance))) throw new Error('Invalid individual voucher ranks');
  return result;
}
export async function readNetwork(signal){
  const r=await get('network-health',null,signal);
  if(time(r?.at)===null||r.at>Date.now()+120000||
    r.pendingTotal!==null&&count(r.pendingTotal)===null||
    r.openCount!==null&&(count(r.openCount)===null||r.pendingTotal===null||r.openCount>r.pendingTotal)||
    r.feeMultiplier!==null&&atomic(r.feeMultiplier)===null||
    r.feeBlock!==null&&count(r.feeBlock)===null||
    typeof r.openStatus!=='string')throw Error('Invalid network observation');
  return r;
}
let limitsCache=null;
const getLimits=async(signal)=>{
  if(limitsCache&&Date.now()-limitsCache.at<60000)return limitsCache.value;
  const value=await get('limits',null,signal);limitsCache={at:Date.now(),value};return value;
};
const safe=async p=>{try{return await p;}catch{return null;}};
const finalCache=new Map();
async function txFinal(id,signal){
  if(finalCache.has(id))return finalCache.get(id);
  const value=await safe(get('tx-final',id,signal));
  if(value?.finalized===true&&value.hash===id){
    if(finalCache.size>180)finalCache.delete(finalCache.keys().next().value);
    finalCache.set(id,value);
  }
  return value;
}
function txState(row,proof){
  const s=row.success?'success':'failed';
  return proof?.hash===row.hash&&proof.finalized===true?s:'included, '+s;
}
const FEE_DETAIL_CAP=6, FEE_REFRESH_MS=300000;
const OPEN_CALLS=new Set(['openChannel','openChannelWithOffer','openChannelWithProfiledOffer']);
const SETTLE_CALLS=new Set(['settle','certificateSettle','finalize']);
export function ledgerCandidates(rows,address){
  if(!Array.isArray(rows))return [];
  return rows.filter(r=>r.sender===address&&r.section==='computeChannel'&&
    (OPEN_CALLS.has(r.method)||r.success&&SETTLE_CALLS.has(r.method))).slice(0,FEE_DETAIL_CAP);
}
export function summarizeFeeLedger(rows,proofs,address,at=Date.now()){
  if(!Array.isArray(rows))return null;
  const candidates=ledgerCandidates(rows,address);
  const totalRelevant=rows.filter(r=>r.sender===address&&r.section==='computeChannel'&&
    (OPEN_CALLS.has(r.method)||r.success&&SETTLE_CALLS.has(r.method))).length;
  const sums={nonceFees:0n,openFees:0n,settleFees:0n}, missing={nonceFees:false,openFees:false,settleFees:false};
  let verified=0,nonceCount=0;
  for(const row of candidates){
    const p=proofs.get(row.hash),e=p?.feeEvidence;
    const kind=OPEN_CALLS.has(row.method)?row.success?'openFees':'nonceFees':'settleFees';
    const exact=p?.hash===row.hash&&p.finalized===true&&p.success===row.success&&
      e?.sender===address&&e.section===row.section&&e.method===row.method;
    if(!exact||atomic(e.fee)===null||kind==='nonceFees'&&!e.completeFailure){missing[kind]=true;continue;}
    verified++;
    if(kind==='nonceFees'&&!e.offerNonceUsed)continue;
    if(kind==='settleFees'&&!e.settled)continue;
    sums[kind]+=atomic(e.fee);
    if(kind==='nonceFees')nonceCount++;
  }
  return {...Object.fromEntries(Object.entries(sums).map(([k,v])=>[k,missing[k]?null:String(v)])),
    nonceCount:missing.nonceFees?null:nonceCount,at,coverage:verified+' / '+candidates.length+' checked · '+totalRelevant+' indexed relevant',
    partial:verified<candidates.length||candidates.length<totalRelevant||rows.length>=CAP};
}
async function feeLedger(rows,address,signal,old,now){
  if(!Array.isArray(rows))return old?{...old,coverage:old.coverage.startsWith('Saved')?old.coverage:'Saved · '+old.coverage}:null;
  if(old&&Number.isSafeInteger(old.at)&&now-old.at<FEE_REFRESH_MS&&!old.coverage.startsWith('Saved'))return old;
  const candidates=ledgerCandidates(rows,address),proofs=new Map();
  // Two detailed/canonical reads at a time, only once per five minutes per wallet.
  for(let i=0;i<candidates.length;i+=2){
    const batch=candidates.slice(i,i+2);
    const values=await Promise.all(batch.map(r=>txFinal(r.hash,signal)));
    batch.forEach((r,j)=>proofs.set(r.hash,values[j]));
  }
  return summarizeFeeLedger(rows,proofs,address,now);
}
export async function readDashboard(addresses,{signal,prior,mode='local'}={}){
  if(!distinctAddresses(addresses))throw new Error('Invalid wallets');
  const now=Date.now(), lim= safe(getLimits(signal));
  const both=safe(get('balances',addresses.join('/'),signal));
  const wallets=[];
  async function readWallet(address){
    const [balance,vouch,txs,c,limits,spend]=await Promise.all([
      both.then(xs=>xs?.find?.(x=>x.address===address)??safe(get('account',address,signal))),safe(get('vouchers',address,signal)),safe(get('transactions',address,signal)),
      safe(get('channels',address,signal)),lim,safe(get('spend',address,signal))
    ]);
    const old=prior?.wallets?.find(w=>w.address===address);
    const finalizedBalance=balance?.address===address&&HEX32.test(balance.head??'')&&atomic(balance.free)!==null;
    const explorerBalance=balance?.address===address&&balance.liveBalance===true&&atomic(balance.balance)!==null;
    const haveBalance=finalizedBalance||explorerBalance;
    const txRows=Array.isArray(txs)&&txs.every(goodTx)?[...new Map(txs.map(r=>[r.hash,r])).values()].sort((a,b)=>b.timestamp-a.timestamp):null;
    const channels=summarizeChannels(c,address,now,mode);
    const agent=vouch?.address===address&&vouch?.head==='finalized'&&count(vouch?.finalizedBlock)!==null&&Array.isArray(vouch?.streams)
      ?wire(numericSum(vouch.streams.filter(s=>s.source==='Agent').map(s=>atomic(s.totalUnits)))):null;
    const rules=faucetRule(limits,now);
    const notes=[
      finalizedBalance?'Free balance at finalized block '+balance.blockNumber+'. Reserved funds excluded.':explorerBalance?'Free balance is live on FLOPScan; RPC finality was unavailable.':'Free balance could not be read.',
      'FLOPScan voucher totals include only the finalized Agent stream.',
      'Compute spend is the full finalized cooperative escrow paid, including its internal split but excluding extrinsic fees. Non-cooperative gross is withheld unless verifiable.',
      'Successful inference count means settled paid sessions, not individual turns.',
      'Transaction counts cover signed records in the retrieved FLOPScan page (up to 100), not lifetime totals.',
    ];
    if(channels?.returned!==null&&channels?.returned!==undefined)notes.push('Already refunded: '+fmtFlop(channels.returned)+' FLOP. Not counted as recoverable.');
    if(channels?.recoverable===null)notes.push('Explorer does not expose live timeout eligibility for locked escrow.');
    if(channels&&!channels.complete)notes.push('Channel history is incomplete. Dependent totals are withheld.');
    if(spend?.address===address&&atomic(spend.totalSpentRaw)!==null&&channels?.lifetimeMiner!==null&&channels?.lifetimeMiner!==undefined&&spend.totalSpentRaw!==channels.lifetimeMiner)
      notes.push('Explorer’s aggregate spend differs from the miner-payment sum. It is not used as gross spend.');
    const candidate=rules&&txRows?.find(r=>transferGrant(r,address,rules.signer)!==null);
    const newest=txRows?.[0];
    const [latestProof,grantProof]=await Promise.all([newest?safe(txFinal(newest.hash,signal)):null,
      candidate&&candidate.hash!==newest?.hash?safe(txFinal(candidate.hash,signal)):null]);
    const grantFinal=candidate&&(grantProof??(candidate.hash===newest?.hash?latestProof:null))?.finalized===true;
    // A settled channel's payment is not evidence of the faucet's gross/payer attribution.
    // Cap and finally available queue room cannot be proven from a finite explorer page.
    let faucetStatus=rules?'Not publicly verified':'Rules unavailable', faucetEstimate=null, faucetReadyAt=null;
    if(rules&&grantFinal&&channels?.complete&&txRows&&txRows.length<CAP){
      const allGrants=txRows.filter(r=>transferGrant(r,address,rules.signer)!==null);
      // The recent finalized grant anchors the estimate. Older grants are observed, not signed API receipts.
      const recent=allGrants.filter(r=>r.timestamp>now-DAY&&r.timestamp<=now);
      const used=numericSum(recent.map(r=>transferGrant(r,address,rules.signer)));
      const remaining=used===null?null:rules.cap-used;
      const anchor=(grantProof??latestProof)?.blockNumber;
      const later=channels.paid.filter(x=>(Number.isSafeInteger(anchor)&&Number.isSafeInteger(x.settlement?.blockNumber)?x.settlement.blockNumber>anchor:x.settlement?.timestamp>candidate.timestamp)&&x.settlement?.timestamp<=now);
      const knownTimes=channels.paid.every(x=>time(x.settlement?.timestamp)!==null);
      const miner=numericSum(later.map(x=>atomic(x.minerPaid)));
      const gross=numericSum(later.map(x=>x.cooperative===true?atomic(x.escrow):null));
      if(knownTimes&&miner!==null&&gross!==null&&remaining!==null){
        if(!rules.open)faucetStatus='Faucet busy or paused';
        else if(miner<rules.min)faucetStatus='Needs qualifying spend';
        else if(remaining<2n*E){
          let room=remaining;
          for(const grant of [...recent].reverse()){
            room+=transferGrant(grant,address,rules.signer);
            if(room>=2n*E){faucetReadyAt=grant.timestamp+DAY;break;}
          }
          faucetStatus='Estimated rolling window';
        }else{
          faucetStatus='Likely eligible';
          const desired=(gross*rules.multiplier>rules.base?gross*rules.multiplier:rules.base);
          faucetEstimate=String((desired<remaining?desired:remaining)/E*E);
        }
      }
    }
    if(rules)notes.push('Refills: at least '+fmtFlop(String(rules.min))+' FLOP of finalized miner-paid spend since the prior grant; '+rules.multiplier+'× qualifying gross spend with '+fmtFlop(String(rules.base))+' FLOP base and '+fmtFlop(String(rules.cap))+' FLOP rolling cap. No fixed cooldown for a qualifying refill.');
    if(candidate)notes.push('Most recent faucet transfer is from the current official signer; classification is based on the recipient transfer, not a private claim receipt.');
    notes.push('Eligibility and allocation are estimates from visible transfers and finalized channels. Floor to whole FLOP for display. Off-chain and sponsored attribution, queue and service caps can differ. No fixed timer is invented.');
    const walletsTx=txRows?.filter(r=>r.sender===address);
    const fees=await feeLedger(txRows,address,signal,old?.feeLedger,now);
    if(fees)notes.push('Fee ledger: latest six relevant signed opens/settlements in the indexed 100-row page, canonical finality and matching payer required. OfferNonceUsed pattern is Module 103 / 0x34000000, mapped at runtime 1014058; historical mapping is not independently checked. Fees are charged, not proof of token destruction. Unknown fee evidence withholds the affected subtotal.');
    const latest=newest?{id:newest.hash,time:newest.timestamp,status:txState(newest,latestProof),label:labelOf(newest)}:null;
    const transactions=txRows?.slice(0,10).map(r=>({id:r.hash,time:r.timestamp,status:txState(r,finalCache.get(r.hash)),label:
      rules&&transferGrant(r,address,rules.signer)!==null?'Faucet transfer':labelOf(r)}))??null;
    const result={address,at:now,stale:!haveBalance&&Boolean(old?.balance!=null),refreshIncomplete:!vouch||!txRows||!channels,
      balance:finalizedBalance?balance.free:explorerBalance?balance.balance:old?.balance??null,balanceFinal:finalizedBalance,vouchers:agent,todaySpend:channels?.todayGross??null,
      lifetimeSpend:channels?.lifetimeGross??null,todayInferences:channels?.todaySessions??null,txSuccess:walletsTx?walletsTx.filter(t=>t.success).length:null,
      txFailed:walletsTx?walletsTx.filter(t=>!t.success).length:null,channelsOpen:channels?.open??null,channelsSettled:channels?.settled??null,
      escrow:channels?.escrow??null,recoverable:channels?.recoverable??null,feeLedger:fees,faucetAmount:grantFinal?wire(transferGrant(candidate,address,rules.signer)):null,
      faucetTime:grantFinal?candidate.timestamp:null,faucetReadyAt,faucetStatus,faucetEstimate,latest,transactions,channels:channels?.history??null,notes};
    return result;
  }
  // Bound concurrent wallet queries; the balance batch uses one finalized head.
  for(let i=0;i<addresses.length;i+=3)wallets.push(...await Promise.all(addresses.slice(i,i+3).map(readWallet)));
  return {at:now,day:dayStart(now,mode),mode,wallets};
}
