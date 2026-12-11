import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {relay} from '../relay.mjs';
const PORT=Number(process.env.PORT||4173);
const names=new Set(['index.html','app.css','app.mjs','data.mjs','chain.mjs','manifest.webmanifest','sw.js','icons/icon.svg','icons/touch.png','icons/icon-192.png','icons/icon-512.png']);
const mime={html:'text/html; charset=utf-8',mjs:'text/javascript',js:'text/javascript',css:'text/css',svg:'image/svg+xml',png:'image/png',webmanifest:'application/manifest+json'};
http.createServer(async (req,res)=>{
  try{
    const local=new URL(req.url,'http://127.0.0.1:'+PORT);
    if(local.pathname.startsWith('/api/')){
      const answer=await relay(new Request(local,{method:req.method}));
      res.writeHead(answer.status,Object.fromEntries(answer.headers));res.end(Buffer.from(await answer.arrayBuffer()));return;
    }
    let name=local.pathname==='/'?'index.html':local.pathname.slice(1);
    if(!names.has(name)){res.writeHead(404);res.end();return;}
    const file=new URL('../'+name,import.meta.url);
    res.writeHead(200,{'Content-Type':mime[name.split('.').at(-1)],'Cache-Control':'no-cache'});res.end(await readFile(file));
  }catch{if(!res.headersSent)res.writeHead(500);res.end();}
}).listen(PORT,'127.0.0.1',()=>console.log('Private local preview: http://127.0.0.1:'+PORT));
