import {readCombinedRank,readDashboard,readNetwork,validAddress,fmtFlop,fmtCount,sumExact,fmtTime,dayStart,countdown,explorer,BACKOFF_MAX} from './data.mjs';
import {MAX_WALLETS} from './chain.mjs';
import {WALLET_KEY,TZ_KEY,normalizeWallets,loadWallets,timeMode} from './wallet-config.mjs';
import {makeDemo} from './demo.mjs';
const $=id=>document.getElementById(id);
const load=(key,fallback=null)=>{try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}};
const save=(key,value)=>{try{localStorage.setItem(key,JSON.stringify(value));return true;}catch{return false;}};
const CACHE='flop-monitor-data-v1', RANK_CACHE='flop-monitor-voucher-rank-v1', NETWORK_CACHE='flop-monitor-network-v1';
const RANK_REFRESH_INTERVAL=5*60*1000,RANK_MAX_AGE=45*60*1000;
const pct=new Intl.NumberFormat(undefined,{maximumFractionDigits:6});
const shareFmt=new Intl.NumberFormat(undefined,{maximumFractionDigits:2});
let wallets=loadWallets(load),mode=timeMode(load(TZ_KEY)),demo=false;
let rankSnapshot=load(RANK_CACHE),network=load(NETWORK_CACHE),state=load(CACHE);
let current=null,failures=0,paused=false,nextRun=0,generation=0,lastRefresh=0,lastRankRefresh=0,networkFailed=true,rankStatus='',visibleState=null,visibleNotice='';
const addresses=()=>wallets.map(w=>w.address);
const zone=()=>mode==='utc'?'UTC':'Local';
const stamp=n=>fmtTime(n,mode);
const UN='Unavailable',shorten=s=>typeof s==='string'&&s.length>15?s.slice(0,7)+'…'+s.slice(-6):s;
const fmt=v=>v==null?UN:fmtFlop(v),count=v=>v==null?UN:fmtCount(v);
const titleCase=s=>s?.replace(/(^|[ _.-])(\w)/g,(_,p,c)=>' '+c.toUpperCase()).trim()||UN;
function el(tag,text,cls){const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;}
function putRows(node,rows){node.replaceChildren();for(const [label,value] of rows){const dd=el('dd');if(typeof value==='string')dd.textContent=value;else dd.append(value);node.append(el('dt',label),dd);}}
function historyList(container,rows,type){
  container.replaceChildren();
  if(!Array.isArray(rows)||!rows.length){container.append(el('p',Array.isArray(rows)?'No records in this view.':'History unavailable.','empty'));return;}
  const list=el('ul',undefined,'history');
  for(const row of rows){
    const li=el('li'), left=el('span'),cls=row.status==='success'||row.status==='settled'?'ok':row.status==='failed'?'fail':'pending';
    const url=demo?null:explorer(type,row.id),link=el(url?'a':'span',row.label||shorten(row.id)||'Record');
    if(url){link.href=url;link.target='_blank';link.rel='noopener noreferrer';}
    left.append(link,el('span',' · '+titleCase(row.status),cls));if(row.amount!=null)left.append(el('span',' · '+fmt(row.amount)));
    li.append(left,el('time',stamp(row.time),'muted'));list.append(li);
  }
  container.append(list);
}
function currentRank(config){
  if(!Array.isArray(rankSnapshot?.addresses)||rankSnapshot.addresses.length!==config.length||
    !config.every((address,i)=>address===rankSnapshot.addresses[i]))return null;
  return rankSnapshot;
}
function redrawCards(labels){
  const section=$('wallets');
  if(section.children.length!==labels.length||[...section.children].some((c,i)=>c.dataset.label!==labels[i])){
    section.replaceChildren();
    for(const label of labels){const c=$('wallet-card').content.firstElementChild.cloneNode(true);c.querySelector('h2').textContent=label;c.dataset.label=label;section.append(c);}
  }
  return [...section.children];
}
function renderNetwork(data,isStale=false){
  const age=data?.at!=null?Date.now()-data.at:Infinity,stale=isStale||age>120000;
  const hasData=data?.pendingTotal!=null||data?.feeMultiplier!=null,partial=hasData&&(data.pendingTotal==null||data.openCount==null||data.feeMultiplier==null);
  $('network-badge').textContent=demo?'Synthetic':hasData?(stale?'Saved / stale':partial?'Partial':'Observed'):'Unavailable';
  $('network-badge').className='badge '+(demo?'pending':hasData&&!stale&&!partial?'ok':'pending');
  const share=data?.pendingTotal===0&&data?.openCount===0?'N/A · empty pool':data?.pendingTotal>0&&data?.openCount!=null?shareFmt.format(100*data.openCount/data.pendingTotal)+'%':UN;
  putRows($('network-metrics'),[
    ['Pending extrinsics',count(data?.pendingTotal)],['Direct computeChannel opens',count(data?.openCount)],['Open-channel share',share],
    ['Finalized fee multiplier',data?.feeMultiplier==null?UN:fmtFlop(data.feeMultiplier)+'×']
  ]);
  $('network-note').textContent=(demo?'Sample only. ':stale&&hasData?'Last saved observation. ':'')+
    (data?.at?'Observed '+stamp(data.at)+'. ':'')+'Pool is node-local, not chain-wide. '+(data?.openStatus??'Open-call decoding unavailable until runtime schema and RPC can be verified.')+
    (data?.feeBlock!=null?' Multiplier at finalized block '+fmtCount(data.feeBlock)+'.':'');
}
function display(state,notice=''){
  visibleState=state;visibleNotice=notice;
  const model=demo?makeDemo(mode):null,config=demo?model.wallets.map(w=>w.address):addresses(),labels=demo?model.labels:wallets.map(w=>w.label);
  const data=demo?model:state,compatible=Array.isArray(data?.wallets)&&data.wallets.length===config.length&&config.length>0&&data.wallets.every((w,i)=>w&&w.address===config[i]);
  const models=compatible?data.wallets:config.map(()=>({})),todayValid=compatible&&data.mode===mode&&data.day===dayStart(Date.now(),mode);
  const snapshot=demo?model.rank:currentRank(config);
  $('welcome').hidden=demo||wallets.length>0;$('demo-banner').hidden=!demo;$('setup').hidden=demo;
  $('notice').hidden=!notice||demo;$('notice').textContent=notice;
  $('refresh').disabled=demo||Boolean(current);$('timezone').textContent=zone();$('footer-tz').textContent=zone()+' time';
  $('sum-today-label').textContent='Spent today · '+zone();
  for(const [key,id] of [['balance','sum-balance'],['vouchers','sum-vouchers'],['todaySpend','sum-today']]){
    const v=(key==='todaySpend'&&!todayValid)||models.some(m=>m.stale)?null:sumExact(models.map(m=>m[key]));
    $(id).textContent=v===null?'—':fmt(v);
  }
  $('stamp').textContent=demo?'Synthetic preview · '+zone():compatible?'Last updated '+stamp(data.at):'Not updated yet · '+zone();
  redrawCards(labels).forEach((card,i)=>{
    const d=models[i],address=config[i],anchor=card.querySelector('.address'),badge=card.querySelector('.badge');
    anchor.textContent=demo?'Synthetic wallet':shorten(address)||'Wallet not set';
    const walletLink=demo?null:explorer('address',address);if(walletLink)anchor.href=walletLink;else anchor.removeAttribute('href');
    badge.textContent=demo?'Sample':compatible?(d.stale?'Stale':d.balance!=null?(d.balanceFinal?'Finalized balance':'Live · not finalized'):'Unavailable'):'Not loaded';
    badge.className='badge '+(demo||d.stale?'pending':d.balance!=null?(d.balanceFinal?'ok':'pending'):'');
    const totals=card.querySelector('.wallet-totals');totals.replaceChildren();
    for(const [label,value] of [['Balance',fmt(d.balance)],['Finalized vouchers',fmt(d.vouchers)],['Spent today · '+zone(),fmt(todayValid?d.todaySpend:null)]]){
      const group=el('div');group.append(el('span',label),el('strong',value));totals.append(group);
    }
    const last=d.latest, next=el('span',d.faucetReadyAt!=null?'Est. '+countdown(d.faucetReadyAt):(d.faucetStatus??UN),
      d.faucetReadyAt!=null?'pending':d.faucetStatus==='Likely eligible'?'ok':'');
    if(d.faucetReadyAt!=null&&!demo)next.dataset.eta=String(d.faucetReadyAt);
    const rank=Array.isArray(snapshot?.individual)?snapshot.individual.find(r=>r?.address===address):null,fees=d.feeLedger;
    const rows=[
      ['Agent voucher rank',rank?'#'+count(rank.rank)+(rank.topPercent!=null?' · top '+pct.format(rank.topPercent)+'%':'')+(demo?'':(rankStatus||Date.now()-snapshot.updatedAt>RANK_MAX_AGE)?' · saved':''):UN],
      ['Lifetime inference spend',fmt(d.lifetimeSpend)],['Paid sessions today · '+zone(),count(todayValid?d.todayInferences:null)],
      ['Recent signed tx · OK / failed',count(d.txSuccess)+' / '+count(d.txFailed)],['Channels · open / settled',count(d.channelsOpen)+' / '+count(d.channelsSettled)],
      ['Locked escrow',fmt(d.escrow)],['Recoverable refunds',fmt(d.recoverable)],
      ['OfferNonceUsed-pattern fees',fmt(fees?.nonceFees)+(fees?.nonceCount!=null?' · '+count(fees.nonceCount)+' tx':'')],['Successful-open fees',fmt(fees?.openFees)],['Settled-session fees',fmt(fees?.settleFees)],
      ['Open + settled fees charged',fmt(sumExact([fees?.openFees,fees?.settleFees]))],
      ['Fee ledger coverage',fees?fees.coverage+(fees.partial?' · partial':''):UN],
      ['Last faucet claim',d.faucetAmount==null?UN:fmt(d.faucetAmount)+(d.faucetTime?' · '+stamp(d.faucetTime):'')],
      ['Next faucet eligibility',next],['Estimated next allocation',d.faucetEstimate==null?UN:fmt(d.faucetEstimate)+' est.'],
      ['Latest transaction',last?el('span',titleCase(last.status)+' · '+stamp(last.time),last.status==='success'?'ok':last.status==='failed'?'fail':'pending'):UN]
    ];
    putRows(card.querySelector('.metrics'),rows);
    historyList(card.querySelector('.tx-list'),d.transactions,'tx');historyList(card.querySelector('.channel-list'),d.channels,'channel');
    const detail=card.querySelector('.detail-list');detail.replaceChildren();for(const note of d.notes??['Unavailable data is not zero.'])detail.append(el('p',note));
    const warning=card.querySelector('.wallet-note');warning.hidden=!d.stale;warning.textContent=d.stale?'Last saved snapshot shown. Live refresh failed.':'';
  });
  renderNetwork(demo?model.network:network,!demo&&networkFailed);
  displayRank(rankStatus);
}
function displayRank(status=''){
  const model=demo?makeDemo(mode):null,config=demo?model.wallets.map(w=>w.address):addresses(),snapshot=demo?model.rank:currentRank(config);
  $('voucher-rank').hidden=!config.length;$('rank-title').textContent=config.length===1?'Agent voucher rank':'Combined rank · hypothetical';
  $('combined-rank').textContent=snapshot?'#'+count(snapshot.rank):'—';
  $('voucher-percent').textContent=snapshot?.topPercent!=null?pct.format(snapshot.topPercent)+'%':'—';
  const stale=snapshot&&(status||Date.now()-snapshot.updatedAt>RANK_MAX_AGE);
  $('voucher-updated').textContent=snapshot?(demo?'Synthetic rank · ':stale?'Last saved rank · ':'Finalized snapshot · ')+'Block '+count(snapshot.block)+' · '+stamp(snapshot.updatedAt):status||'Loading finalized Agent voucher rank…';
}
async function refreshRank(config,gen,signal){
  try{const s=await readCombinedRank(config,signal);if(gen!==generation||signal.aborted)return;rankSnapshot=s;rankStatus='';save(RANK_CACHE,s);display(visibleState,visibleNotice);}
  catch{if(gen===generation&&!signal.aborted){rankStatus='Voucher rank unavailable';displayRank(rankStatus);}}
}
async function refreshNetwork(gen,signal){
  try{const d=await readNetwork(signal);if(gen!==generation||signal.aborted)return;network=d;networkFailed=false;save(NETWORK_CACHE,d);renderNetwork(d);}
  catch{if(gen===generation&&!signal.aborted){networkFailed=true;renderNetwork(network,true);}}
}
function staleCopy(s){return s&&Array.isArray(s.wallets)?{...s,wallets:s.wallets.map(w=>({...w,stale:true}))}:null;}
async function tick(force=false){
  if(document.hidden||paused||demo||current||(!force&&Date.now()<nextRun))return;
  if(force&&Date.now()-lastRefresh<2500)return;
  lastRefresh=Date.now();const gen=generation,config=addresses(),ctl=current=new AbortController();
  $('refresh').disabled=true;$('refresh').textContent='Refreshing…';
  const networkRead=refreshNetwork(gen,ctl.signal);
  let rankRead;
  if(config.length&&(force||lastRefresh-lastRankRefresh>=RANK_REFRESH_INTERVAL)){lastRankRefresh=lastRefresh;rankRead=refreshRank(config,gen,ctl.signal);}
  try{
    if(config.length){
      const fresh=await readDashboard(config,{signal:ctl.signal,prior:state,mode});
      if(gen!==generation)return;
      if(fresh.wallets.every(w=>w.stale||w.balance==null))throw Error('No balance could be verified');
      failures=fresh.wallets.some(w=>w.stale||w.refreshIncomplete)?failures+1:0;
      state=fresh;save(CACHE,state);display(fresh,failures?'Some data could not be refreshed. Unknown values are not counted.':'');
    }
  }catch{if(gen===generation){failures++;display(staleCopy(state),'Live data unavailable. Retrying with backoff.');}}
  finally{
    await Promise.allSettled([networkRead,rankRead]);if(current===ctl)current=null;
    $('refresh').disabled=demo;$('refresh').textContent='Refresh';
    nextRun=Math.max(Date.now()+5000,lastRefresh+Math.min(BACKOFF_MAX,30000*2**Math.min(failures,4)));
    if(gen!==generation){nextRun=0;setTimeout(()=>tick(),0);}
  }
}
function inputRow(w={}){
  const wrap=el('div',undefined,'wallet-input'),label=el('label','Custom label (optional)'),name=el('input'),addrLabel=el('label','Public SS58 address'),addr=el('input'),remove=el('button','−');
  name.type='text';name.className='label-input';name.maxLength=40;name.value=w.label??'';name.placeholder='Wallet label';name.autocomplete='off';label.append(name);
  addr.type='text';addr.className='address-input';addr.value=w.address??'';addr.required=true;addr.placeholder='Public SS58 address';addr.autocomplete='off';addr.autocapitalize='none';addr.spellcheck=false;addrLabel.append(addr);
  remove.type='button';remove.setAttribute('aria-label','Remove wallet');remove.addEventListener('click',()=>{wrap.remove();syncAdd();});
  wrap.append(label,addrLabel,remove);$('wallet-inputs').append(wrap);syncAdd();
}
function syncAdd(){$('add-wallet').disabled=$('wallet-inputs').children.length>=MAX_WALLETS;}
function resetData(){generation++;current?.abort();failures=0;nextRun=0;lastRankRefresh=0;rankStatus='';}
$('add-wallet').addEventListener('click',()=>inputRow());
$('wallet-form').addEventListener('submit',e=>{
  e.preventDefault();
  const rows=[...$('wallet-inputs').children].map(n=>({address:n.querySelector('.address-input').value,label:n.querySelector('.label-input').value}));
  const next=normalizeWallets(rows);
  if(next===null){$('setup-msg').textContent='Enter distinct, valid public SS58 addresses.';return;}
  wallets=next;demo=false;resetData();const stored=save(WALLET_KEY,wallets);state=null;rankSnapshot=null;save(CACHE,null);save(RANK_CACHE,null);
  $('setup-msg').textContent=stored?'':'This browser could not persist the setup.';
  $('setup').open=!stored||!wallets.length;display(null);tick();
});
$('refresh').addEventListener('click',()=>tick(true));
$('timezone').addEventListener('click',()=>{mode=mode==='local'?'utc':'local';save(TZ_KEY,mode);resetData();display(state);tick();});
$('demo').addEventListener('click',()=>{demo=true;resetData();display(null);});
$('exit-demo').addEventListener('click',()=>{demo=false;resetData();display(staleCopy(state));tick();});
if(wallets.length){for(const w of wallets)inputRow(w);save(WALLET_KEY,wallets);}else inputRow();
$('setup').open=!wallets.length;
display(staleCopy(state),state?'Refreshing saved snapshot.':'');
document.addEventListener('visibilitychange',()=>{if(!document.hidden){nextRun=0;tick();}});
window.addEventListener('offline',()=>{paused=true;current?.abort();display(staleCopy(state),'Offline · showing saved values, if any.');if(!demo){rankStatus='Offline';networkFailed=true;displayRank(rankStatus);renderNetwork(network,true);}});
window.addEventListener('online',()=>{paused=false;nextRun=0;tick();});
setInterval(()=>{if(document.hidden)return;for(const node of document.querySelectorAll('[data-eta]'))node.textContent='Est. '+countdown(Number(node.dataset.eta));tick();},1000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
tick();
