import {dayStart} from './data.mjs';
const FLOP=10n**18n;
const val=(whole,frac=0n)=>String(BigInt(whole)*FLOP+frac);
export function makeDemo(mode='local',now=Date.now()){
  const wallets=[0,1].map(i=>({address:'synthetic-'+(i+1),balance:val(i?12:38),balanceFinal:true,vouchers:val(i?72:134),
    todaySpend:val(i?1:2),lifetimeSpend:val(i?26:78),todayInferences:i?3:5,txSuccess:42-i*9,txFailed:5+i,
    channelsOpen:i?1:2,channelsSettled:31-i*9,escrow:val(i?1:2),recoverable:'0',
    faucetAmount:val(10),faucetTime:now-7_200_000,faucetStatus:i?'Needs qualifying spend':'Likely eligible',faucetEstimate:i?null:val(10),
    feeLedger:{nonceFees:val(0,430000000000000000n),openFees:val(1),settleFees:val(0,230000000000000000n),coverage:'Synthetic 6 / 6',nonceCount:1},
    latest:{status:'success',time:now-30000},transactions:[{label:'Open compute channel',status:'success',time:now-30000}],
    channels:[{label:'Compute channel',amount:val(1),status:'settled',time:now-150000}],notes:['Synthetic sample only. No actual wallet or live transaction.']}));
  const rank={addresses:wallets.map(w=>w.address),rank:37,topPercent:.37,block:123456,holders:10000,updatedAt:now,individual:wallets.map((w,i)=>({address:w.address,rank:i?115:79,topPercent:i?1.15:.79,balance:w.vouchers}))};
  return {at:now,mode,day:dayStart(now,mode),labels:['Wallet 1','Wallet 2'],wallets,rank,network:{at:now,pendingTotal:186,openCount:124,feeMultiplier:val(12),feeBlock:123456,openStatus:'Synthetic direct-call count.'}};
}
