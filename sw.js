const SHELL="flop-monitor-shell-v5-community";
const FILES=["./","./index.html","./app.css","./app.mjs","./data.mjs","./chain.mjs","./wallet-config.mjs","./demo.mjs","./llms.txt","./manifest.webmanifest","./icons/icon.svg","./icons/icon-192.png","./icons/icon-512.png","./icons/touch.png","./icons/preview.png"];
self.addEventListener("install",e=>e.waitUntil(caches.open(SHELL).then(c=>c.addAll(FILES)).then(()=>self.skipWaiting())));
self.addEventListener("activate",e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k.startsWith("flop-monitor-shell-")&&k!==SHELL).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener("fetch",e=>{const u=new URL(e.request.url);if(e.request.method!=="GET"||u.origin!==self.location.origin||!u.href.startsWith(self.registration.scope))return;
if(e.request.mode==="navigate"){e.respondWith(fetch(e.request).catch(()=>caches.match("./")));return;}
const relative="./"+u.pathname.slice(new URL(self.registration.scope).pathname.length);
if(!FILES.includes(relative))return;
e.respondWith(caches.match(e.request).then(found=>found||fetch(e.request)));});