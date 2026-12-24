import {cp,mkdir,rm} from 'node:fs/promises';
const assets=['index.html','app.css','app.mjs','data.mjs','chain.mjs','wallet-config.mjs','demo.mjs','llms.txt','manifest.webmanifest','sw.js','_headers','_routes.json','icons'];
await rm('public',{recursive:true,force:true});
await mkdir('public');
for(const file of assets) await cp(file,'public/'+file,{recursive:true});
