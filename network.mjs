// Verified FLOP finalized metadata V14 at specVersion 1014058, txVersion 2.
// Guarded by exact metadata SHA-256 at the relay; never search raw payload for call bytes.
export const NETWORK_SPEC=1014058;
export const NETWORK_TX=2;
export const NETWORK_METADATA_SHA='55a6acd2ef7620dac32a8757fbf3184dc1cb5cb9ffffc4c3261171e3e54785cf';
export const FEE_KEY='0x3f1467a096bcd71a5b6a0c8155e208103f2edf3bdf381debe331ab7446addfdc';
export const isKnownRuntime=(v)=>v?.specName==='flop-testnet'&&v.specVersion===NETWORK_SPEC&&v.transactionVersion===NETWORK_TX;
export async function metadataMatches(raw){
  if(typeof raw!=='string'||!/^0x(?:[0-9a-f]{2})+$/i.test(raw)||raw.length>3_000_000)return false;
  const bytes=new Uint8Array((raw.length-2)/2);
  for(let i=0;i<bytes.length;i++)bytes[i]=Number.parseInt(raw.slice(2+i*2,4+i*2),16);
  const digest=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('')===NETWORK_METADATA_SHA;
}
export function decodeFeeMultiplier(raw){
  if(typeof raw!=='string'||!/^0x[0-9a-f]{32}$/i.test(raw))return null;
  return String(BigInt('0x'+raw.slice(2).match(/../g).reverse().join('')));
}
export function decodeDirectOpen(raw){
  // Accept exact SCALE v4 signed/unsigned extrinsics only. Reject unknown extensions or
  // unsupported address variants rather than guessing the position of the call.
  if(typeof raw!=='string'||!/^0x(?:[0-9a-f]{2})+$/i.test(raw)||raw.length>3_000_000)return null;
  const length=(raw.length-2)/2;
  let pos=0;const take=()=>{if(pos>=length)throw Error('Truncated');const offset=2+2*pos++;return Number.parseInt(raw.slice(offset,offset+2),16);};
  const skip=n=>{if(!Number.isSafeInteger(n)||n<0||pos+n>length)throw Error('Truncated');pos+=n;};
  function compact(max=16){
    const first=take(),mode=first&3;
    if(mode===0)return BigInt(first>>2);
    let value=BigInt(first);
    if(mode===1||mode===2){
      const len=mode===1?2:4;for(let i=1;i<len;i++)value|=BigInt(take())<<BigInt(i*8);
      value>>=2n;if(value<(mode===1?64n:16384n))throw Error('Noncanonical compact');return value;
    }
    const len=(first>>2)+4;if(len>max)throw Error('Unsupported compact');
    value=0n;for(let i=0;i<len;i++)value|=BigInt(take())<<BigInt(i*8);
    if(value<1073741824n||value<(1n<<BigInt((len-1)*8)))throw Error('Noncanonical compact');return value;
  }
  try{
    if(compact(4)!==BigInt(length-pos))return null;
    const version=take();
    if(version===0x84){
      const address=take();
      if(address===0||address===3)skip(32);else if(address===4)skip(20);
      else if(address===1){const n=compact(4);if(n>0xffffffffn)return null;}
      else if(address===2){const n=compact(4);if(n>BigInt(length-pos))return null;skip(Number(n));}
      else return null;
      const sig=take();if(sig>3)return null;skip(sig===0||sig===1?64:65);
      if(take()!==0)skip(1); // CheckMortality Era
      if(compact(4)>0xffffffffn)return null; // CheckNonce
      compact(16); // ChargeTransactionPayment tip
      const mode=take();if(mode>1)return null; // CheckMetadataHash Mode
    }else if(version!==0x04)return null;
    const pallet=take(),call=take();
    return pallet===103&&[0,25,52].includes(call);
  }catch{return null;}
}
export function countPending(pool,verifiedLayout){
  if(!Array.isArray(pool)||pool.some(x=>typeof x!=='string'))return {pendingTotal:null,openCount:null,openStatus:'RPC pending pool unavailable.'};
  const pendingTotal=pool.length;
  if(!verifiedLayout)return {pendingTotal,openCount:null,openStatus:'Open-call decoding disabled: runtime layout unverified.'};
  let openCount=0;
  for(const row of pool){
    const open=decodeDirectOpen(row);
    if(open===null)return {pendingTotal,openCount:null,openStatus:'Open-call count withheld: unsupported extrinsic envelope.'};
    if(open)openCount++;
  }
  return {pendingTotal,openCount,openStatus:'Verified direct v4 open-channel calls only; nested batch/proxy calls excluded.'};
}
