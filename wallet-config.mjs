import {accountKey,MAX_WALLETS} from './chain.mjs';

export const WALLET_KEY='flop-monitor-wallets-v2';
export const LEGACY_KEY='flop-monitor-wallets-v1';
export const TZ_KEY='flop-monitor-timezone-v1';
const labelOf=(value,i)=>typeof value==='string'&&value.trim()?value.trim().slice(0,40):'Wallet '+(i+1);

export function normalizeWallets(input){
  if(!Array.isArray(input)||input.length>MAX_WALLETS)return null;
  const rows=input.map((row,i)=>({
    address:typeof row==='string'?row:(typeof row?.address==='string'?row.address.trim():''),
    label:labelOf(row?.label,i)
  }));
  if(rows.some(w=>!accountKey(w.address))||new Set(rows.map(w=>w.address)).size!==rows.length)return null;
  return rows;
}
export function loadWallets(read){
  return normalizeWallets(read(WALLET_KEY))??normalizeWallets(read(LEGACY_KEY))??[];
}
export function timeMode(value){return value==='utc'?'utc':'local';}
