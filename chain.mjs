// Substrate SS58 and System.Account encoding, scoped to FLOP Testnet's AccountId32.
const M=(1n<<64n)-1n;
const IV=[0x6a09e667f3bcc908n,0xbb67ae8584caa73bn,0x3c6ef372fe94f82bn,0xa54ff53a5f1d36f1n,0x510e527fade682d1n,0x9b05688c2b3e6c1fn,0x1f83d9abfb41bd6bn,0x5be0cd19137e2179n];
const S=[[0,1,2,3,4,5,6,7,8,9,10,11,12,13,14,15],[14,10,4,8,9,15,13,6,1,12,0,2,11,7,5,3],[11,8,12,0,5,2,15,13,10,14,3,6,7,1,9,4],[7,9,3,1,13,12,11,14,2,6,5,10,4,0,15,8],[9,0,5,7,2,4,10,15,14,1,11,12,6,8,3,13],[2,12,6,10,0,11,8,3,4,13,7,5,15,14,1,9],[12,5,1,15,14,13,4,10,0,7,6,3,9,2,8,11],[13,11,7,14,12,1,3,9,5,0,15,4,8,6,2,10],[6,15,14,9,11,3,0,8,12,2,13,7,1,4,10,5],[10,2,8,4,7,6,1,5,15,11,9,14,3,12,13,0]];
const rot=(x,k)=>(x>>k)|(x<<(64n-k)&M);
export function blakeShort(input,out){
  if(input.length>128||out<1||out>64)throw new TypeError('Only single-block BLAKE2b is supported');

  const h=IV.slice(), w=Array(16).fill(0n); h[0]^=0x01010000n^BigInt(out);
  for(let i=0;i<input.length;i++) w[i>>3]|=BigInt(input[i])<<BigInt(8*(i%8));
  const v=h.concat(IV);v[12]^=BigInt(input.length);v[14]^=M;
  function g(a,b,c,d,x,y){v[a]=(v[a]+v[b]+x)&M;v[d]=rot(v[d]^v[a],32n);v[c]=(v[c]+v[d])&M;v[b]=rot(v[b]^v[c],24n);v[a]=(v[a]+v[b]+y)&M;v[d]=rot(v[d]^v[a],16n);v[c]=(v[c]+v[d])&M;v[b]=rot(v[b]^v[c],63n);}
  for(let r=0;r<12;r++){const s=S[r%10];g(0,4,8,12,w[s[0]],w[s[1]]);g(1,5,9,13,w[s[2]],w[s[3]]);g(2,6,10,14,w[s[4]],w[s[5]]);g(3,7,11,15,w[s[6]],w[s[7]]);g(0,5,10,15,w[s[8]],w[s[9]]);g(1,6,11,12,w[s[10]],w[s[11]]);g(2,7,8,13,w[s[12]],w[s[13]]);g(3,4,9,14,w[s[14]],w[s[15]]);}
  const mixed=h.map((x,i)=>x^v[i]^v[i+8]);
  return Uint8Array.from({length:out},(_,i)=>Number(mixed[i>>3]>>BigInt(8*(i%8))&255n));
}
export const HEX32=/^0x[0-9a-f]{64}$/i;
const BASE58='123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
export const SHAPE=/^5[1-9A-HJ-NP-Za-km-z]{47}$/;
const hex=a=>Array.from(a,b=>b.toString(16).padStart(2,'0')).join('');
export function accountKey(address){
  if(typeof address!=='string'||!SHAPE.test(address))return null;
  let n=0n;for(const c of address)n=n*58n+BigInt(BASE58.indexOf(c));
  const bytes=new Uint8Array(35);
  for(let i=34;i>=0;i--){bytes[i]=Number(n&255n);n>>=8n;}
  if(n!==0n||bytes[0]!==42)return null;
  const prefixed=new Uint8Array(40);prefixed.set(new TextEncoder().encode('SS58PRE'));prefixed.set(bytes.subarray(0,33),7);
  const ck=blakeShort(prefixed,64);
  if(ck[0]!==bytes[33]||ck[1]!==bytes[34])return null;
  const pub=bytes.subarray(1,33);
  return '0x26aa394eea5630e07c48ae0c9558cef7b99d880ec681799c0cf30e8886371da9'+hex(blakeShort(pub,16))+hex(pub);
}
export function decodeAccount(storage){
  if(storage===null)throw new Error('No verified System.Account storage');
  if(typeof storage!=='string'||!/^0x[0-9a-f]{160}$/i.test(storage))throw new Error('Unsupported System.Account layout');
  const read=(start,len)=>BigInt('0x'+(storage.slice(2+start*2,2+(start+len)*2).match(/../g).reverse().join('')));
  return {free:String(read(16,16)),reserved:String(read(32,16)),nonce:Number(read(0,4))};
}

// Bound a dashboard's RPC fan-out and R2 reads on the free Pages tier.
export const MAX_WALLETS=8;
export function distinctAddresses(addresses){
  return Array.isArray(addresses)&&addresses.length>=1&&addresses.length<=MAX_WALLETS&&
    addresses.every(a=>accountKey(a)!==null)&&new Set(addresses).size===addresses.length;
}
