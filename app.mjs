import { readCombinedRank, readDashboard, validAddress, fmtFlop, fmtCount, sumExact, fmtIST, countdown, explorer, BACKOFF_MAX } from './data.mjs';
const $ = (id) => document.getElementById(id);
const load = (key, fallback) => {try {return JSON.parse(localStorage.getItem(key)) ?? fallback;}catch{return fallback;}};
const save = (key, value) => {try {localStorage.setItem(key,JSON.stringify(value)); return true;}catch{return false;}};
const KEY = 'flop-monitor-wallets-v1', CACHE = 'flop-monitor-data-v1';
const NAMES = ['Muse','Hermes'];
const RANK_CACHE = 'flop-monitor-voucher-rank-v1';
const RANK_REFRESH_INTERVAL = 5 * 60 * 1000;
const RANK_MAX_AGE = 45 * 60 * 1000;
const percentile = new Intl.NumberFormat('en-IN', {maximumFractionDigits: 6});
let rankSnapshot = load(RANK_CACHE, null);
let addresses = load(KEY, []);
if(!Array.isArray(addresses)||addresses.length!==2||!addresses.every(validAddress)) addresses=[];
let state = load(CACHE, null), current = null, failures = 0, paused = false, nextRun = 0, generation=0;
let lastRefresh = 0, lastRankRefresh = 0;
const params = new URLSearchParams(location.hash.slice(1));
const seeded = ['muse','hermes'].map(k=>params.get(k));
if(seeded.every(validAddress)&&seeded[0]!==seeded[1]){
  addresses=seeded;
  save(KEY,addresses);
  history.replaceState(null,'',location.pathname+location.search);
}
function el(tag, text, cls) {
  const node=document.createElement(tag); if(text!==undefined) node.textContent=text;
  if(cls)node.className=cls; return node;
}
const UN='Unavailable';
const cards=NAMES.map((name)=>{
  const c=$('wallet-card').content.firstElementChild.cloneNode(true);
  c.querySelector('h2').textContent=name; $('wallets').append(c); return c;
});
const shorten = (s) => typeof s==='string'&&s.length>15 ? s.slice(0,7)+'…'+s.slice(-6) : s;
const fmt = (v) => v===null||v===undefined?UN:fmtFlop(v);
const count = (v) => v===null||v===undefined?UN:fmtCount(v);
const titleCase = (s) => s?.replace(/(^|[ _.-])(\w)/g,(_,prefix,c)=>' '+c.toUpperCase()).trim() || UN;
function historyList(container, rows, type) {
  container.replaceChildren();
  if(!Array.isArray(rows)||!rows.length){
    container.append(el('p',Array.isArray(rows)?'No records in this view.':'History unavailable.','empty'));return;
  }
  const list=el('ul',undefined,'history');
  for(const row of rows){
    const li=el('li'), left=el('span'), cls=row.status==='success'||row.status==='settled'?'ok':row.status==='failed'?'fail':'pending';
    const url=explorer(type,row.id);
    const link=el(url?'a':'span',row.label||shorten(row.id)||'Record');
    if(url){link.href=url;link.target='_blank';link.rel='noopener noreferrer';}
    left.append(link,el('span',' · '+titleCase(row.status),cls));
    if(row.amount!=null)left.append(el('span',' · '+fmt(row.amount)));
    li.append(left,el('time',fmtIST(row.time),'muted')); list.append(li);
  }
  container.append(list);
}
function display(state, snapshotNotice=''){
  $('notice').hidden=!snapshotNotice; $('notice').textContent=snapshotNotice;
  const compatible = state?.wallets?.length===2 && addresses.length===2 && state.wallets.every((w,i)=>w.address===addresses[i]);
  const models=compatible?state.wallets:[{},{}];
  const sums = [['balance','sum-balance',fmt],['vouchers','sum-vouchers',fmt],['todaySpend','sum-today',fmt]];
  for(const [key,id,format] of sums){const v=models.some(m=>m.stale)?null:sumExact(models.map(m=>m[key]));$(''+id).textContent=v===null?'—':format(v);}
  $('stamp').textContent=compatible?'Last updated '+fmtIST(state.at)+' IST':'Not updated yet · IST';
  cards.forEach((card,i)=>{
    const d=models[i], address=addresses[i];
    const anchor=card.querySelector('.address'), badge=card.querySelector('.badge');
    anchor.textContent=shorten(address)||'Wallet not set';
    const walletLink=explorer('address',address);
    if(walletLink) anchor.href=walletLink;else anchor.removeAttribute('href');
    badge.textContent=compatible?(d.stale?'Stale':d.balance!=null?(d.balanceFinal?'Finalized balance':'Live · not finalized'):'Unavailable'):'Not loaded';
    badge.className='badge '+(d.stale?'pending':d.balance!=null?(d.balanceFinal?'ok':'pending'):'');
    const totals=card.querySelector('.wallet-totals'); totals.replaceChildren();
    for(const [label,value] of [['Balance',fmt(d.balance)],['Vouchers',fmt(d.vouchers)],['Spent today',fmt(d.todaySpend)]]){
      const group=el('div');group.append(el('span',label),el('strong',value));totals.append(group);
    }
    const lines=card.querySelector('.metrics'); lines.replaceChildren();
    const last=d.latest;
    const next = el('span',d.faucetReadyAt!=null?'Est. '+countdown(d.faucetReadyAt):(d.faucetStatus??UN),d.faucetReadyAt!=null?'pending':'');
    if(d.faucetReadyAt!=null)next.dataset.eta=String(d.faucetReadyAt);
    const rows=[
      ['Lifetime inference spend',fmt(d.lifetimeSpend)],['Paid inference sessions today',count(d.todayInferences)],
      ['Recent signed tx · OK / failed',count(d.txSuccess)+' / '+count(d.txFailed)],
      ['Channels · open / settled',count(d.channelsOpen)+' / '+count(d.channelsSettled)],
      ['Locked escrow',fmt(d.escrow)],['Recoverable refunds',fmt(d.recoverable)],
      ['Last faucet claim',d.faucetAmount==null?UN:fmt(d.faucetAmount)+(d.faucetTime?' · '+fmtIST(d.faucetTime):'')],
      ['Next faucet eligibility',next], ['Estimated next allocation',d.faucetEstimate==null?UN:fmt(d.faucetEstimate)+' est.'],
      ['Latest transaction', last?el('span',titleCase(last.status)+' · '+fmtIST(last.time),last.status==='success'?'ok':last.status==='failed'?'fail':'pending'):UN],
    ];
    for(const [label,value] of rows){
      const desc=el('dd'); if(typeof value==='string')desc.textContent=value;else desc.append(value);
      lines.append(el('dt',label),desc);
    }
    historyList(card.querySelector('.tx-list'),d.transactions,'tx'); historyList(card.querySelector('.channel-list'),d.channels,'channel');
    const detail=card.querySelector('.detail-list');detail.replaceChildren(); 
    for(const note of d.notes??['Unavailable data is not zero.'])detail.append(el('p',note));
    const warning=card.querySelector('.wallet-note');
    warning.hidden=!d.stale; warning.textContent=d.stale?'Last verified snapshot shown. Live refresh failed.':'';
  });
}
function displayRank(status = '') {
  $('voucher-rank').hidden = addresses.length !== 2;
  const snapshot = rankSnapshot?.addresses?.length === 2 &&
    addresses.every((address, i) => address === rankSnapshot.addresses[i]) ? rankSnapshot : null;
  $('combined-rank').textContent = snapshot ? '#' + fmtCount(snapshot.rank) : '—';
  $('voucher-percent').textContent = snapshot?.topPercent != null ? percentile.format(snapshot.topPercent) + '%' : '—';
  const stale = snapshot && (status || Date.now() - snapshot.updatedAt > RANK_MAX_AGE);
  $('voucher-updated').textContent = snapshot ?
    (stale ? 'Last saved rank · ' : '') + 'Updated ' + fmtIST(snapshot.updatedAt) + ' IST' :
    status || 'Loading finalized Agent voucher rank…';
}
async function refreshRank(config, gen, signal) {
  try {
    const snapshot = await readCombinedRank(config, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    if (gen !== generation || signal.aborted) return;
    rankSnapshot = snapshot;
    save(RANK_CACHE, snapshot);
    displayRank();
  } catch {
    if (gen === generation && !signal.aborted) displayRank('Voucher rank unavailable');
  }
}
function staleCopy(s){
  return s&&{...s,wallets:s.wallets.map(w=>({...w,stale:true}))};
}
async function tick(force=false) {
  if(document.hidden||paused||addresses.length!==2||current||(!force&&Date.now()<nextRun))return;
  if(force&&Date.now()-lastRefresh<2500)return;
  lastRefresh=Date.now();
  const gen=generation, config=addresses.slice();
  current=new AbortController();
  const ctl=current; $('refresh').disabled=true;
  $('refresh').textContent='Refreshing…';
  let rankRead;
  if (force || lastRefresh - lastRankRefresh >= RANK_REFRESH_INTERVAL) {
    lastRankRefresh=lastRefresh;
    rankRead=refreshRank(config,gen,ctl.signal);
  }
  try{
    const fresh=await readDashboard(config,{signal:ctl.signal,prior:state});
    if(gen!==generation)return;
    if(fresh.wallets.every(w=>w.stale||w.balance==null))throw new Error('No wallet balance could be verified');
    failures=fresh.wallets.some(w=>w.stale||w.refreshIncomplete)?failures+1:0;
    state=fresh; save(CACHE,state);
    display(fresh,failures?'Some data could not be refreshed. Unavailable values aren’t counted.':'');
  }catch(e){
    if(gen!==generation)return;
    failures++;
    display(staleCopy(state),'Live data is unavailable. Retrying with backoff.');
  }finally{
    await rankRead;
    if(current===ctl)current=null;
    $('refresh').disabled=false; $('refresh').textContent='Refresh';
    nextRun=Math.max(Date.now()+5000,lastRefresh+Math.min(BACKOFF_MAX,30000*2**Math.min(failures,4)));
    if(gen!==generation){nextRun=0; setTimeout(()=>tick(),0);}
  }
}
$('refresh').addEventListener('click',()=>tick(true));
$('wallet-form').addEventListener('submit',(e)=>{
  e.preventDefault();
  const next=[$('w0').value.trim(),$('w1').value.trim()];
  if(!next.every(validAddress)||next[0]===next[1]){$('setup-msg').textContent='Enter two distinct public FLOP SS58 addresses.';return;}
  addresses=next; generation++; current?.abort(); failures=0;nextRun=0;lastRankRefresh=0;
  const stored=save(KEY,addresses); state=null;save(CACHE,null);display(null);displayRank();
  $('setup-msg').textContent=stored?'':'Safari could not persist this setup.';
  if(stored)$('setup').open=false;
  tick();
});
addresses.forEach((a,i)=>$('w'+i).value=a);
$('setup').open=!addresses.length;
display(staleCopy(state),state?'Refreshing the last saved snapshot.':'');
displayRank(rankSnapshot?'Refreshing voucher rank':'');
document.addEventListener('visibilitychange',()=>{if(!document.hidden){nextRun=0;tick();}});
window.addEventListener('offline',()=>{paused=true;current?.abort();displayRank('Offline');display(staleCopy(state),'Offline. Showing the last saved snapshot, if any.');});
window.addEventListener('online',()=>{paused=false;nextRun=0;tick();});
setInterval(()=>{
  if(document.hidden)return;
  for(const node of document.querySelectorAll('[data-eta]'))node.textContent='Est. '+countdown(Number(node.dataset.eta));
  tick();
},1000);
if('serviceWorker' in navigator)navigator.serviceWorker.register('./sw.js').catch(()=>{});
tick();
