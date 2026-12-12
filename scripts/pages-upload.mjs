import {readFile,writeFile} from 'node:fs/promises';
import './build.mjs';
const chain=await readFile('chain.mjs','utf8');
const server = await Promise.all(['relay.mjs', 'voucher-rank.mjs'].map(async file => {
  const code = (await readFile(file, 'utf8')).replace(/^import .*from '\.\/chain\.mjs';\r?\n/m, '');
  if (/^import /m.test(code)) throw Error('Unexpected server module import in ' + file);
  return code;
}));
await writeFile('public/_worker.js', chain+'\n'+server.join('\n')+
 "\nexport default { fetch(request, env) { return new URL(request.url).pathname.startsWith('/api/') ? relay(request, {fetcher:(url, options)=>globalThis.fetch(url, options), voucherSnapshot:r2VoucherSnapshot(env.VOUCHER_RANKS)}) : env.ASSETS.fetch(request); } };\n");
console.log('Pages direct upload: zip the contents of public/ (not the folder itself).');
