import {readFile,writeFile} from 'node:fs/promises';
import './build.mjs';
const chain=await readFile('chain.mjs','utf8');
const relay=(await readFile('relay.mjs','utf8')).replace(/^import .*from '\.\/chain\.mjs';\r?\n/m,'');
if(relay.startsWith('import'))throw Error('Unexpected relay module format');
await writeFile('public/_worker.js', chain+'\n'+relay+
 "\nexport default { fetch(request, env) { return new URL(request.url).pathname.startsWith('/api/') ? relay(request, {fetcher:(url, options)=>globalThis.fetch(url, options)}) : env.ASSETS.fetch(request); } };\n");
console.log('Pages direct upload: zip the contents of public/ (not the folder itself).');
