const VERSION='15';
const CACHE=`celtic-trip-v${VERSION}`;
const CORE=[
  './index.html',
  './manifest.webmanifest',
  `./theme.css?v=${VERSION}`,
  `./polish.css?v=${VERSION}`,
  `./itinerary.js?v=${VERSION}`,
  `./app-core.js?v=${VERSION}`,
  `./app-render.js?v=${VERSION}`,
  `./app-ui.js?v=${VERSION}`,
  './hero-art.svg',
  './app-icon-180.png'
];

self.addEventListener('install',event=>{
  event.waitUntil((async()=>{
    const cache=await caches.open(CACHE);
    // addAll is atomic. A failed refresh must leave the last working copy intact.
    const requests=CORE.map(asset=>new Request(new URL(asset,self.location.href).href,{cache:'reload'}));
    await cache.addAll(requests);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate',event=>{
  event.waitUntil((async()=>{
    const keys=await caches.keys();
    const ours=key=>/^private-trip-v[0-9]+-final$/.test(key)||key.startsWith('celtic-trip-v');
    await Promise.all(keys.filter(key=>ours(key)&&key!==CACHE).map(key=>caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch',event=>{
  if(event.request.method!=='GET')return;
  const url=new URL(event.request.url);
  if(!url.href.startsWith(self.registration.scope))return;
  if(![self.registration.scope,...CORE.map(item=>new URL(item,self.registration.scope).href)].includes(url.href)&&url.pathname!==new URL(self.registration.scope).pathname)return;

  const isTripNavigation=event.request.mode==='navigate'&&[self.registration.scope,new URL('./index.html',self.registration.scope).href].includes(url.origin+url.pathname);
  if(isTripNavigation){
    event.respondWith((async()=>{
      const cache=await caches.open(CACHE);
      const cached=await cache.match('./index.html');
      if(cached)return cached;
      try{
        const response=await fetch(event.request,{cache:'no-store'});
        if(response.ok)await cache.put('./index.html',response.clone());
        return response;
      }catch{
        return new Response(
          '<!doctype html><meta name="viewport" content="width=device-width"><title>Trip unavailable</title><p style="font:16px/1.5 system-ui;padding:24px">The Celtic Kickoff Tour is not saved on this device yet. Connect once, open the trip book, and try again.</p>',
          {status:503,headers:{'Content-Type':'text/html; charset=utf-8'}}
        );
      }
    })());
    return;
  }

  event.respondWith((async()=>{
    const cache=await caches.open(CACHE);
    const cached=await cache.match(event.request);
    if(cached)return cached;
    try{
      const response=await fetch(event.request);
      if(response.ok){
        await cache.put(event.request,response.clone()).catch(()=>{});
      }
      return response;
    }catch{
      return new Response('',{status:504,statusText:'Offline'});
    }
  })());
});

self.addEventListener('message',event=>{
  if(event.data==='SKIP_WAITING')self.skipWaiting();
});
