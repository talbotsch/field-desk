// Network first for the app's own files, so updates arrive without editing this file.
// Falls back to the cached copy when offline or when the network takes longer than 3 s.
const key='desk-v2',shell=['./','index.html','app.js','sync.js','config.js','zip.js','sw.js','LICENSE.txt','192.png','180.png','512.png','manifest.webmanifest']
self.oninstall=e=>e.waitUntil(caches.open(key).then(c=>c.addAll(shell)).then(()=>self.skipWaiting()))
self.onactivate=e=>e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==key).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))
self.onfetch=e=>{let u=new URL(e.request.url);if(e.request.method!=='GET'||u.origin!==location.origin)return
let cached=()=>caches.open(key).then(c=>c.match(e.request,{ignoreSearch:true}))
let net=fetch(e.request).then(r=>{if(r.ok){let copy=r.clone();caches.open(key).then(c=>c.put(e.request,copy))}return r})
e.respondWith(Promise.race([net,new Promise(ok=>setTimeout(ok,3000))]).then(r=>r||cached().then(h=>h||net)).catch(()=>cached().then(h=>h||Response.error())))}
