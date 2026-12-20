const {createServer}=require('node:http'),{spawn}=require('node:child_process'),assert=require('node:assert/strict');
const {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os'),{join}=require('node:path');
(async()=>{
const fixture=mkdtempSync(join(tmpdir(),'beeeval-proxy-'));
const videoPath='/test/1027.mp4';
const cues=[{start:0,end:1,text:{zh:'小微同學'}}];
for(const dir of ['dist','private','cache']) mkdirSync(join(fixture,dir));
copyFileSync('server/dist/index.mjs',join(fixture,'dist/index.mjs'));
writeFileSync(join(fixture,'private/video-subtitles.json'),JSON.stringify({[videoPath]:cues}));
let paidTier='plus',translationRequests=0;
const upstream=createServer((req,res)=>{
 if(req.url==='/api/auth/me'){
  const tier={'Bearer paid':paidTier,'Bearer trial':'trial','Bearer free':'free'}[req.headers.authorization];
  res.writeHead(tier?200:401,{'content-type':'application/json'});
  res.end(JSON.stringify(tier?{role:'viewer',membership_tier:tier}:{detail:'unauthorized'}));
 }
 else if(req.url==='/api/video/stream/sign'){res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({path:videoPath,url:'/signed-video',subtitles:[{text:{zh:'must be filtered'}}],subtitle_ticket:'upstream-ticket'}));}
 else if(req.url==='/api/translate'){translationRequests++;res.writeHead(200,{'content-type':'application/json'});res.end(JSON.stringify({translated:'Xiao Wei',target_lang:'en'}));}
 else if(req.url==='/api/video/case-search?limit=30'){assert.equal(req.headers.authorization,'Bearer mock-session');res.writeHead(200,{'content-type':'application/json'});res.end('{"data":[],"total":0,"offset":0,"limit":30}');}
 else if(req.url.startsWith('/api/video/all-results')){assert.fail('Normal page reads must not warm a full-bank index');}
 else if(req.url==='/api/video/stream'){assert.equal(req.headers.range,'bytes=0-3');res.writeHead(206,{'Content-Type':'video/mp4','Content-Range':'bytes 0-3/8'});res.end('test');}
 else if(req.url==='/api/admin/users'){assert.equal(req.method,'POST');assert.equal(req.headers.authorization,'Bearer mock-only');assert.equal(req.headers.origin,'https://www.beeeval.com');assert.equal(req.headers.referer,'https://www.beeeval.com/light/');let s='';req.on('data',c=>s+=c);req.on('end',()=>{assert.equal(s,'{}');res.writeHead(403);res.end('{}');});}
 else {res.writeHead(404);res.end();}
});await new Promise(r=>upstream.listen(0,'127.0.0.1',r));
const probe=createServer();await new Promise(r=>probe.listen(0,'127.0.0.1',r));const port=probe.address().port;await new Promise(r=>probe.close(r));
const child=spawn(process.execPath,[join(fixture,'dist/index.mjs')],{env:{...process.env,PORT:String(port),STATE_DIRECTORY:join(fixture,'cache'),BEEEVAL_UPSTREAM:`http://127.0.0.1:${upstream.address().port}`},stdio:'ignore'});
try {
let ready=false;for(let i=0;i<50;i++){try{const r=await fetch(`http://127.0.0.1:${port}/health`);if(r.ok){ready=true;break;}}catch{} await new Promise(r=>setTimeout(r,50));}assert.ok(ready);
const base=`http://127.0.0.1:${port}`;
let r=await fetch(base+'/api/video/stream',{headers:{Range:'bytes=0-3'}});assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 0-3/8');assert.equal(await r.text(),'test');
r=await fetch(base+'/api/admin/users',{method:'POST',headers:{Authorization:'Bearer mock-only','Content-Type':'application/json',Origin:'https://www.beeeval.com',Referer:'https://www.beeeval.com/light/'},body:'{}'});assert.equal(r.status,403);
r=await fetch(base+'/api/cases/search');assert.equal(r.status,401);
r=await fetch(base+'/api/cases/search?limit=30',{headers:{Cookie:'beeeval_session=mock-session'}});assert.equal(r.status,200);assert.deepEqual((await r.json()).data,[]);
r=await fetch(base+'/api/cases/search?limit=30',{headers:{Cookie:'beeeval_session=mock-session; beeeval_signed_out=1'}});assert.equal(r.status,401);
r=await fetch(base+'/api/cases/search',{method:'POST',body:'{}'});assert.equal(r.status,405);
r=await fetch(base+'/not-a-proxy');assert.equal(r.status,404);
const post=(path,session,body={})=>fetch(base+path,{method:'POST',headers:{Authorization:`Bearer ${session}`,'Content-Type':'application/json'},body:JSON.stringify(body)});
for (const tier of ['trial','free']){
 const signed=await post('/api/video/stream/sign',tier);
 assert.equal(signed.status,200);
 const payload=await signed.json();
 assert.equal(payload.url,'/signed-video');
 assert.equal(payload.subtitles,undefined);
 assert.equal(payload.subtitle_ticket,undefined);
}
const signed=await post('/api/video/stream/sign','paid');
const payload=await signed.json();
assert.deepEqual(payload.subtitles,cues);
assert.ok(payload.subtitle_ticket);
const translate=token=>post('/api/video/subtitles/translate',token,{ticket:payload.subtitle_ticket,language:'en'});
assert.equal((await translate('trial')).status,403);
assert.equal(translationRequests,0);
r=await translate('paid');assert.equal(r.status,200);assert.deepEqual(await r.json(),{lines:['Xiao Wei']});
paidTier='trial';
assert.equal((await translate('paid')).status,403,'Downgrade blocks a previously issued ticket even with a cached translation');
assert.equal(translationRequests,1);
console.log('PASS: production proxy Range/206, streaming bytes, authenticated method/body forwarding, search authentication and route isolation.');
}finally{child.kill();await new Promise(r=>upstream.close(r));rmSync(fixture,{force:true,recursive:true});}
})().catch(e=>{console.error(e);process.exit(1)});
