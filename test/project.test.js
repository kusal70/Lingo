import test from 'node:test';import assert from 'node:assert/strict';import {createHmac} from 'node:crypto';import {readFileSync} from 'node:fs';import {DatabaseSync} from 'node:sqlite';
import {LANGUAGES,DEFAULTS,activeSettings,greeting,pickLanguage,maskCaller,escapeXML,twiml,hmac,safeEqual,twilioSignature,signedToken,verifyToken,sidOK,redact,callerOptOut,parseReply,sttURL,modelMessages} from '../src/core.js';
import worker,{CallSession} from '../src/worker.js';
const url='https://lingo.example.com';const origin={'Origin':url};
function setup(mode='demo'){
 const db=new DatabaseSync(':memory:');db.exec(readFileSync(new URL('../migrations/0001_init.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0002_trial_turns.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0003_call_exports.sql',import.meta.url),'utf8'));db.exec(readFileSync(new URL('../migrations/0004_stable_trial.sql',import.meta.url),'utf8'));
 const adapt=(sql,args=[])=>({bind:(...x)=>adapt(sql,x),first:async()=>db.prepare(sql).get(...args)||null,all:async()=>({results:db.prepare(sql).all(...args)}),run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})});
 const DB={prepare:adapt,batch:async statements=>{db.exec('BEGIN');try{const results=[];for(const s of statements)results.push(await s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}}};
 return {DB,db,APP_MODE:mode,VOICE_TRANSPORT:'stream',ADMIN_PASSWORD:'test-local-password-only',SESSION_SECRET:'not-a-production-key-test-only-123456789',SARVAM_API_KEY:'test-key',TWILIO_AUTH_TOKEN:'test-token',TWILIO_ACCOUNT_SID:'AC'+'b'.repeat(32),PUBLIC_BASE_URL:url,ASSETS:{fetch:async()=>new Response('<html>Dashboard</html>')}};
}
const req=(path,method='GET',body,headers={})=>new Request(url+path,{method,headers:{...origin,...(body?{'Content-Type':'application/json'}:{}),...headers},body:body?JSON.stringify(body):undefined});
async function login(env){const r=await worker.fetch(req('/api/login','POST',{password:env.ADMIN_PASSWORD}),env);assert.equal(r.status,200);const cookie=r.headers.get('set-cookie').split(';')[0];return {'Cookie':cookie};}
test('Six required languages + editable name/greeting',()=>{assert.deepEqual(Object.values(LANGUAGES),['English','Telugu','Hindi','Tamil','Kannada','Malayalam']);assert.equal(greeting(DEFAULTS,'Kusal'),'Hey, Kusal! I’m Lingo, your AI call receptionist. How can I help you today?');assert.equal(pickLanguage('te-IN',DEFAULTS),'te-IN');assert.equal(pickLanguage('ja-JP',DEFAULTS),'en-IN');assert.throws(()=>activeSettings({languages:[]}));assert.equal(activeSettings({languages:['ta-IN'],defaultLanguage:'en-IN'}).defaultLanguage,'ta-IN');});
test('Twilio signing and session validation',async()=>{const p=new URLSearchParams('CallSid=CA123&From=%2B123');const expected=createHmac('sha1','secret').update(url+'/twilio/voiceCallSidCA123From+123').digest('base64');assert.equal(await twilioSignature(url+'/twilio/voice',p,'secret'),expected);assert.equal(safeEqual(expected,'bad'),false);let tok=await signedToken('a secret','stream','CA123');assert.equal(await verifyToken('a secret','stream','CA123',tok),true);assert.equal(await verifyToken('a secret','stream','CA999',tok),false);assert.equal(await verifyToken('a secret','stream','CA123',tok+'x'),false);assert.equal(sidOK('CA'+'a'.repeat(32)),true);});
test('Telephony encoding and XML escaping',()=>{let u=new URL(sttURL());assert.equal(u.searchParams.get('language_code'),'auto');assert.equal(u.searchParams.get('sample_rate'),'8000');assert.equal(u.searchParams.get('encoding'),'mulaw');let t=twiml('wss://lingo.example/media','secret&token',url+'/after','Say <hello>');assert.match(t,/<Connect/);assert.match(t,/secret&amp;token/);assert.match(t,/&lt;hello&gt;/);assert.equal(maskCaller('+918002223344'),'•••• 3344');});
test('Prompt is bounded and response structured',()=>{const s=activeSettings();const messages=modelMessages(s,Array.from({length:25},()=>({role:'caller',text:'Help'})),'te-IN');assert.equal(messages.length,17);assert.match(messages[0].content,/te-IN/);const a=parseReply(JSON.stringify({reply:'How can I help?',name:'Kusal',support:'Order issue',language:'te-IN'}),s,'te-IN');assert.equal(a.name,'Kusal');assert.equal(a.support,'Order issue');assert.equal(a.language,'te-IN');assert.throws(()=>parseReply('nonsense',s,'en-IN'));assert.equal(callerOptOut('stop'),true);assert.match(redact('password: ABC123'),/redacted/);});
test('Auth required, CSRF origin protected, cookies secured',async()=>{const env=setup();assert.equal((await worker.fetch(req('/api/calls'),env)).status,401);assert.equal((await worker.fetch(req('/api/login','POST',{password:env.ADMIN_PASSWORD},{Origin:'https://evil.example'}),env)).status,403);let r=await worker.fetch(req('/api/login','POST',{password:env.ADMIN_PASSWORD}),env);assert.equal(r.status,200);assert.match(r.headers.get('set-cookie'),/HttpOnly/);assert.match(r.headers.get('set-cookie'),/SameSite=Strict/);assert.match(r.headers.get('set-cookie'),/Secure/);});
test('Save settings, demo call, readable support and transcript, resolution and deletion',async()=>{const env=setup(),cookie=await login(env);let r=await worker.fetch(req('/api/settings','PUT',{name:'Lingo',languages:Object.keys(LANGUAGES),greeting:'Hey, {username}!' },cookie),env);assert.equal(r.status,200);r=await worker.fetch(req('/api/demo','POST',{name:'Kusal',language:'te-IN',support:'Need order assistance'},cookie),env);assert.equal(r.status,200);let id=(await r.json()).id;let d=await (await worker.fetch(req('/api/calls/'+id,'GET',null,cookie),env)).json();assert.equal(d.language,'te-IN');assert.equal(d.support,'Need order assistance');assert.equal(d.messages.length,3);assert.equal(d.mode,'demo');assert.equal((await worker.fetch(req('/api/calls/'+id,'PATCH',{ticket_status:'resolved'},cookie),env)).status,200);d=await (await worker.fetch(req('/api/calls/'+id,'GET',null,cookie),env)).json();assert.equal(d.ticket_status,'resolved');assert.equal((await worker.fetch(req('/api/calls/'+id,'DELETE',null,cookie),env)).status,200);assert.equal((await worker.fetch(req('/api/calls/'+id,'GET',null,cookie),env)).status,404);});
test('Live voice webhook rejects unsigned and produces real stream TwiML when signed',async()=>{const env=setup('live'),id='CA'+'a'.repeat(32),p=new URLSearchParams({CallSid:id,AccountSid:env.TWILIO_ACCOUNT_SID,From:'+919999999999'});const hook=sig=>new Request(url+'/twilio/voice',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded',...(sig?{'x-twilio-signature':sig}:{})},body:p.toString()});assert.equal((await worker.fetch(hook(null),env)).status,403);const sig=await twilioSignature(url+'/twilio/voice',p,env.TWILIO_AUTH_TOKEN);const r=await worker.fetch(hook(sig),env);assert.equal(r.status,200);const body=await r.text();assert.match(body,/wss:\/\/lingo.example.com\/twilio\/media\/CA/);assert.match(body,/<Parameter name="token"/);assert.equal(env.db.prepare('SELECT caller,status FROM calls WHERE id=?').get(id).caller,'•••• 9999');});
test('Provider-contract mock: incoming final transcript, AI reply, raw mu-law and support row',async()=>{const env=setup('live'),id='CA'+'c'.repeat(32);env.db.prepare("INSERT INTO calls(id,caller,status,language,started_at,mode) VALUES(?,?,'active','en-IN',?,'live')").run(id,'•••• 8888',new Date().toISOString());const cs=new CallSession({},env);cs.callID=id;cs.started=true;cs.streamID='MZ'+'a'.repeat(32);cs.profile=DEFAULTS;cs.lang='en-IN';let frames=[];cs.phone={readyState:1,send:s=>frames.push(JSON.parse(s)),close:()=>{}};let orig=globalThis.fetch;globalThis.fetch=async (u,o)=>{if(u.endsWith('/chat/completions')){const d=JSON.parse(o.body);assert.equal(d.model,'sarvam-105b-conversations');return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({reply:'I have noted your request.',name:'Kusal',support:'Billing support',language:'te-IN',end:false})}}]}),{headers:{'content-type':'application/json'}});}if(u.endsWith('/text-to-speech/stream')){const d=JSON.parse(o.body);assert.equal(d.output_audio_codec,'mulaw');assert.equal(d.speech_sample_rate,8000);return new Response(new Uint8Array([255,127,32]));}throw Error('Unexpected fetch');};try{await cs.onSTT(JSON.stringify({event:'transcript.final',utterance_idx:1,text:'I need billing help',language:'te-IN'}));assert.equal(env.db.prepare('SELECT support FROM calls WHERE id=?').get(id).support,'Billing support');assert.equal(frames[0].event,'media');assert.equal(frames[0].media.payload,'/38g');assert.equal(frames[1].event,'mark');assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE call_id=?').get(id).n,2);await cs.onSTT(JSON.stringify({event:'transcript.final',utterance_idx:1,text:'Duplicate'}));assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE call_id=?').get(id).n,2);await cs.decline();assert.equal(env.db.prepare('SELECT status,support FROM calls WHERE id=?').get(id).status,'declined');assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE call_id=?').get(id).n,0);}finally{globalThis.fetch=orig;}});
test('Trial mode: signed language choice, speech turn, Sarvam reply, short-lived spoken audio and support saved',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;const id='CA'+'d'.repeat(32);
 const post=async(path,fields={},ctx)=>{let p=new URLSearchParams({CallSid:id,AccountSid:env.TWILIO_ACCOUNT_SID,...fields});let sig=await twilioSignature(url+path,p,env.TWILIO_AUTH_TOKEN);return worker.fetch(new Request(url+path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','x-twilio-signature':sig},body:p}),env,ctx);};
 let r=await post('/twilio/voice',{From:'+919999991234'});let t=await r.text();assert.equal(r.status,200);assert.match(t,/input="speech"/);assert.match(t,/May I know your name/);assert.doesNotMatch(t,/Press|dtmf|numDigits/i);assert.doesNotMatch(t,/<Stream/);
 r=await post('/twilio/trial/language?id='+id+'&turn=0&poll=0',{SpeechResult:'My name is Kusal'});t=await r.text();assert.match(t,/Nice to meet you, Kusal/);assert.match(t,/Which language are you comfortable speaking/);assert.doesNotMatch(t,/dtmf|Press|numDigits/i);
 r=await post('/twilio/trial/language?id='+id+'&turn=0&poll=1',{SpeechResult:'I prefer Telugu'});t=await r.text();assert.match(t,/input="speech"/);assert.match(t,/language="te-IN"/);assert.match(t,/speechModel="default"/);assert.match(t,/<Play>/);
 const raw=t.match(/<Play>(.*?)<\/Play>/)[1].replaceAll('&amp;','&');
 const audio=new URL(raw);
 assert.equal((await worker.fetch(new Request(audio.origin+audio.pathname+'?token=bad'),env)).status,403);
 let old=globalThis.fetch;let tasks=[];
 globalThis.fetch=async(u,o)=>{if(u.endsWith('/chat/completions'))return new Response(JSON.stringify({choices:[{message:{content:JSON.stringify({reply:'ధన్యవాదాలు. మీ అభ్యర్థన నమోదు చేశాను.',name:'Kusal',support:'Billing help',language:'te-IN',end:false})}}]}));if(u.endsWith('/text-to-speech')){assert.equal(JSON.parse(o.body).output_audio_codec,'mp3');return Response.json({audios:['SUQz']});}throw Error('unexpected fetch');};
 try{
  const sound=await worker.fetch(new Request(raw),env);assert.equal(sound.status,200);assert.equal(sound.headers.get('content-type'),'audio/mpeg');
  r=await post('/twilio/trial/turn?id='+id+'&turn=1&poll=0',{SpeechResult:'I need billing support'},{waitUntil:p=>tasks.push(p)});t=await r.text();assert.match(t,/<Redirect/);assert.match(t,/One moment/);assert.equal(tasks.length,1);await Promise.all(tasks);
  let data=env.db.prepare('SELECT support,language FROM calls WHERE id=?').get(id);assert.equal(data.support,'Billing help');assert.equal(data.language,'te-IN');
  r=await post('/twilio/trial/reply?id='+id+'&turn=1&poll=0');assert.match(await r.text(),/<Gather input="speech"/);
  r=await post('/twilio/trial/turn?id='+id+'&turn=2&poll=0',{SpeechResult:'stop'});assert.match(await r.text(),/<Hangup/);assert.equal(env.db.prepare('SELECT status FROM calls WHERE id=?').get(id).status,'declined');assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE call_id=?').get(id).n,0);
 }finally{globalThis.fetch=old;}
});
test('Trial mode caps unsupported requests and rejects a forged call signature',async()=>{const env=setup('live');delete env.VOICE_TRANSPORT;const id='CA'+'e'.repeat(32);
 const r=await worker.fetch(new Request(url+'/twilio/trial/turn?id='+id+'&turn=1&poll=0',{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({CallSid:id,SpeechResult:'unverified'})}),env);assert.equal(r.status,403);
});
test('Browser voice test: authenticated start, six languages, audio transcription, real AI and saved test record, discard',async()=>{
 const env=setup('live'),cookie=await login(env);
 assert.equal((await worker.fetch(req('/api/browser/start','POST',{consent:true}),env)).status,401);
 assert.equal((await worker.fetch(req('/api/browser/start','POST',{consent:true}, {...cookie,Origin:'https://evil.example'}),env)).status,403);
 assert.equal((await worker.fetch(req('/api/browser/start','POST',{consent:false},cookie),env)).status,400);
 const original=globalThis.fetch;const seen=[];
 globalThis.fetch=async(u,o)=>{seen.push(u.split('/').pop());assert.equal(o.headers['api-subscription-key'],env.SARVAM_API_KEY);
  if(u.endsWith('/text-to-speech')){const d=JSON.parse(o.body);assert.equal(d.output_audio_codec,'mp3');assert.equal(d.language_code,'te-IN');return Response.json({audios:['SUQz']});}
  if(u.endsWith('/speech-to-text')){assert.equal(o.body.get('model'),'saaras:v4');assert.equal(o.body.get('language_code'),'te-IN');assert.equal(o.body.get('file').size,200);return Response.json({transcript:'My name is Kusal. I need order help.'});}
  if(u.endsWith('/chat/completions')){const d=JSON.parse(o.body);assert.match(d.messages.at(-1).content,/order help/);return Response.json({choices:[{message:{content:JSON.stringify({reply:'మీ అభ్యర్థన నమోదు చేశాను.',name:'Kusal',support:'Order assistance',language:'te-IN',end:false})}}]});}
  throw Error('Unexpected external call');
 };
 try{
  const start=await worker.fetch(req('/api/browser/start','POST',{consent:true,language:'te-IN'},cookie),env);assert.equal(start.status,200);const b=await start.json();assert.match(b.id,/^browser-/);assert.equal(b.audio,'SUQz');
  const f=new FormData();f.append('audio',new Blob([new Uint8Array(200)],{type:'audio/webm'}),'speech.webm');
  const r=await worker.fetch(new Request(url+'/api/browser/'+b.id+'/turn',{method:'POST',headers:{...origin,...cookie},body:f}),env);assert.equal(r.status,200);const data=await r.json();assert.equal(data.remaining,3);assert.equal(data.audio,'SUQz');assert.deepEqual(seen,['text-to-speech','speech-to-text','completions','text-to-speech']);
  const saved=env.db.prepare('SELECT support,mode,caller FROM calls WHERE id=?').get(b.id);assert.equal(saved.support,'Order assistance');assert.equal(saved.mode,'demo');assert.equal(saved.caller,'Browser test');
  await worker.fetch(req('/api/browser/'+b.id+'/discard','POST',{},cookie),env);assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM messages WHERE call_id=?').get(b.id).n,0);
  assert.equal(env.db.prepare('SELECT status FROM calls WHERE id=?').get(b.id).status,'declined');
 }finally{globalThis.fetch=original;}
});
test('Browser diagnostic distinguishes provider failures and does not expose secret data',async()=>{
 const env=setup('live'),cookie=await login(env),original=globalThis.fetch;
 globalThis.fetch=async(u,o)=>{if(u.endsWith('/text-to-speech'))return Response.json({audios:['SUQz']});if(u.endsWith('/chat/completions')){assert.deepEqual(JSON.parse(o.body).response_format,{type:'json_object'});return Response.json({error:'private provider metadata'},{status:429});}throw Error('Unexpected');};
 try{
  const start=await worker.fetch(req('/api/browser/start','POST',{consent:true,language:'en-IN'},cookie),env);const b=await start.json();
  const r=await worker.fetch(req('/api/browser/'+b.id+'/turn','POST',{text:'I need help'},cookie),env);assert.equal(r.status,502);const d=await r.json();assert.match(d.error,/HTTP 429/);assert.match(d.error,/Rate limit/);assert.equal(d.transcript,'I need help');assert.doesNotMatch(JSON.stringify(d),/private provider metadata|test-key/);
 }finally{globalThis.fetch=original;}
});
test('Temporary signed trial link requires dashboard auth and one session; normal Twilio signatures stay mandatory',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;const cookie=await login(env);
 assert.equal((await worker.fetch(req('/api/trial-test-link','POST',{}),env)).status,401);
 assert.equal((await worker.fetch(req('/api/trial-test-link','POST',{},{...cookie,Origin:'https://evil.example'}),env)).status,403);
 const link=await (await worker.fetch(req('/api/trial-test-link','POST',{},cookie),env)).json();assert.equal(link.expiresIn,900);
 const post=(path,fields={},ctx)=>worker.fetch(new Request(path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}),env,ctx);
 assert.equal((await post(url+'/twilio/voice',{CallSid:'CA'+'a'.repeat(32)})).status,403);
 assert.equal((await post(url+'/twilio/trial-test/voice?key=bad')).status,403);
 let r=await post(link.url),t=await r.text();assert.equal(r.status,200);assert.match(t,/May I know your name/);assert.doesNotMatch(t,/Press|dtmf|numDigits/i);
 const action=t.match(/action="([^"]+)"/)[1].replaceAll('&amp;','&');assert.match(action,/trial-test\/language/);assert.equal(new URL(action).searchParams.get('key'),new URL(link.url).searchParams.get('key'));
 const id=new URL(action).searchParams.get('id');assert.equal(env.db.prepare('SELECT caller FROM calls WHERE id=?').get(id).caller,'Trial phone test');
 r=await post(link.url);assert.match(await r.text(),/already used/);assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM calls').get().n,1);
 const wrong=new URL(action);wrong.searchParams.set('id','CA'+'1'.repeat(32));assert.equal((await post(wrong.href,{SpeechResult:'Telugu'})).status,403);
 r=await post(action,{SpeechResult:'Telugu'});t=await r.text();assert.match(t,/input="speech"/);assert.match(t,/language="te-IN"/);
 const turn=t.match(/action="([^"]+)"/)[1].replaceAll('&amp;','&');
 const old=globalThis.fetch;const tasks=[];
 globalThis.fetch=async(u,o)=>{if(u.endsWith('/chat/completions'))return Response.json({choices:[{message:{content:JSON.stringify({reply:'ధన్యవాదాలు',name:'Kusal',support:'Order support',language:'te-IN',end:true})}}]});if(u.endsWith('/text-to-speech'))return Response.json({audios:['SUQz']});throw Error('unexpected');};
 try{r=await post(turn,{SpeechResult:'I need order support'},{waitUntil:p=>tasks.push(p)});assert.match(await r.text(),/One moment/);await Promise.all(tasks);assert.equal(env.db.prepare('SELECT support FROM calls WHERE id=?').get(id).support,'Order support');}finally{globalThis.fetch=old;}
 const expired=await signedToken(env.SESSION_SECRET,'trial-phone','test',-100);assert.equal((await post(url+'/twilio/trial-test/voice?key='+encodeURIComponent(expired))).status,403);
});
test('Phone audio preflight uses real phone media URL and REST MP3 without a telephone call',async()=>{
 const env=setup('live'),cookie=await login(env),id='CA'+'f'.repeat(32);
 env.db.prepare("INSERT INTO calls(id,caller,status,language,started_at,mode) VALUES(?,'Trial phone test','active','te-IN',?,'live')").run(id,new Date().toISOString());
 env.db.prepare("INSERT INTO messages(call_id,role,text,created_at) VALUES(?,'assistant',?,?)").run(id,'మీకు ఎలా సహాయం చేయగలను?',new Date().toISOString());
 assert.equal((await worker.fetch(req('/api/phone-audio-check','POST',{}),env)).status,401);
 const r=await worker.fetch(req('/api/phone-audio-check','POST',{},cookie),env);assert.equal(r.status,200);const d=await r.json();assert.match(d.url,/\.mp3\?/);assert.equal(d.language,'te-IN');
 const old=globalThis.fetch;let count=0;
 globalThis.fetch=async(u,o)=>{count++;assert.equal(u,'https://api.sarvam.ai/text-to-speech');const body=JSON.parse(o.body);assert.equal(body.language_code,'te-IN');assert.equal(body.output_audio_codec,'mp3');return Response.json({audios:['SUQz']});};
 try{
  const a=await worker.fetch(new Request(d.url),env);assert.equal(a.status,200);assert.equal(a.headers.get('content-type'),'audio/mpeg');assert.equal(a.headers.get('content-length'),'3');assert.deepEqual(new Uint8Array(await a.arrayBuffer()),Uint8Array.from([73,68,51]));
  const h=await worker.fetch(new Request(d.url,{method:'HEAD'}),env);assert.equal(h.status,200);assert.equal(h.headers.get('content-length'),'3');assert.equal(count,1);
  const bad=new URL(d.url);bad.searchParams.set('token','forged');assert.equal((await worker.fetch(new Request(bad.href),env)).status,403);assert.equal(count,1);
 }finally{globalThis.fetch=old;}
});

// Exercise every spoken language name through the same private phone webhook path.
test('Voice-first language selection routes all six languages, without keys or provider credits',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;const cookie=await login(env);
 const pairs=[['English','en-IN'],['I prefer Telugu','te-IN'],['Hindi please','hi-IN'],['Tamil','ta-IN'],['Kannada','kn-IN'],['Malayalam','ml-IN']];
 const next=xml=>xml.match(/action="([^"]+)"/)[1].replaceAll('&amp;','&');
 const post=(path,fields={})=>worker.fetch(new Request(path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}),env);
 for(const [spoken,lang] of pairs){
  const {url:invite}=await (await worker.fetch(req('/api/trial-test-link','POST',{},cookie),env)).json();
  let xml=await (await post(invite)).text();assert.match(xml,/May I know your name/);assert.doesNotMatch(xml,/dtmf|numDigits|Press/i);
  xml=await (await post(next(xml),{SpeechResult:'Myself Kusal'})).text();assert.match(xml,/Which language are you comfortable speaking/);
  const action=next(xml);const id=new URL(action).searchParams.get('id');
  xml=await (await post(action,{SpeechResult:spoken})).text();assert.match(xml,new RegExp('language="'+lang+'"'));assert.match(xml,/<Play>/);assert.doesNotMatch(xml,/dtmf|numDigits|Press/i);
  const row=env.db.prepare('SELECT language,caller_name,status FROM calls WHERE id=?').get(id);assert.equal(row.language,lang);assert.equal(row.caller_name,'Kusal');assert.equal(row.status,'active');
 }
 // Unclear or unsupported languages ask at most twice, not an endless or billed loop.
 const {url:invite}=await (await worker.fetch(req('/api/trial-test-link','POST',{},cookie),env)).json();
 let xml=await (await post(invite)).text();xml=await (await post(next(xml),{SpeechResult:'Hello'})).text();assert.match(xml,/Which language/);
 xml=await (await post(next(xml),{SpeechResult:'Japanese'})).text();assert.match(xml,/didn’t catch the language/);
 xml=await (await post(next(xml),{SpeechResult:'Japanese'})).text();assert.match(xml,/could not understand/);assert.doesNotMatch(xml,/<Gather/);
});

test('Completed live phone request exports once, preserves extraction for retry, excludes demos and declined calls',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;env.SHEETS_WEBHOOK_URL='https://script.google.com/macros/s/fake-test-id/exec';env.SHEETS_WEBHOOK_SECRET='a'.repeat(64);
 const cookie=await login(env),tasks=[];
 const post=(path,fields={},ctx)=>worker.fetch(new Request(path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}),env,ctx);
 const next=xml=>xml.match(/action="([^"]+)"/)[1].replaceAll('&amp;','&');
 const invite=(await (await worker.fetch(req('/api/trial-test-link','POST',{},cookie),env)).json()).url;
 let xml=await (await post(invite)).text();assert.match(xml,/private Google Sheet/);let action=next(xml);
 xml=await (await post(action,{SpeechResult:'My name is Kusal'})).text();action=next(xml);const id=new URL(action).searchParams.get('id');
 xml=await (await post(action,{SpeechResult:'Telugu'})).text();action=next(xml);
 let ai=0,summaryRequests=0,uploads=0,firstFail=true,stored;
 const old=globalThis.fetch;
 globalThis.fetch=async(u,o)=>{
  if(u.endsWith('/chat/completions')){ai++;const b=JSON.parse(o.body);const summary=b.messages[0].content.includes('Extract factual');if(summary){summaryRequests++;assert.match(b.messages[1].content,/appointment/);return Response.json({choices:[{message:{content:JSON.stringify({request:'Schedule appointment',summary:'Caller wants an appointment at 3 PM.',requestedDateTime:'3 PM',source:'',destination:'',organization:'',details:[{field:'Service',value:'Consultation'},{field:'password',value:'secret'}],missing:['Date'],followUp:'Confirm date.'})}}]});}return Response.json({choices:[{message:{content:JSON.stringify({reply:'మీ అభ్యర్థన నమోదు చేశాను.',language:'te-IN',support:'Appointment at 3 PM',name:'Kusal',end:true})}}]});}
  if(u===env.SHEETS_WEBHOOK_URL){uploads++;const b=JSON.parse(o.body);assert.equal(b.signature,createHmac('sha256',env.SHEETS_WEBHOOK_SECRET).update(b.timestamp+'.'+b.payload).digest('base64'));const data=JSON.parse(b.payload);assert.equal(data.callId,id);assert.equal(data.requestedDateTime,'3 PM');assert.equal(data.organization,'');assert.deepEqual(data.details,[{field:'Service',value:'Consultation'}]);assert.equal(data.channel,'Trial phone test');assert.ok(!('transcript' in data));stored=data;if(firstFail){firstFail=false;return new Response('temporary failure',{status:503});}return Response.json({ok:true,callId:id});}
  throw Error('Unexpected fetch '+u);
 };
 try{
  xml=await (await post(action,{SpeechResult:'I want a consultation appointment at 3 PM'},{waitUntil:p=>tasks.push(p)})).text();assert.match(xml,/<Redirect\b/);
  await Promise.all(tasks.splice(0));const reply=xml.match(/<Redirect method="POST">([^<]+)<\/Redirect>/)[1].replaceAll('&amp;','&');
  xml=await (await post(reply,{}, {waitUntil:p=>tasks.push(p)})).text();assert.match(xml,/<Hangup/);await Promise.all(tasks.splice(0));
  const row=env.db.prepare('SELECT * FROM call_exports WHERE call_id=?').get(id);assert.equal(row.status,'failed');assert.ok(row.extracted_json);assert.equal(summaryRequests,1);
  env.db.prepare('UPDATE call_exports SET lease_until=0 WHERE call_id=?').run(id);
  await worker.fetch(req('/api/sheets/retry','POST',{},cookie),env);assert.equal(env.db.prepare('SELECT status FROM call_exports WHERE call_id=?').get(id).status,'sent');assert.equal(summaryRequests,1);assert.equal(uploads,2);assert.equal(ai,2);
  await worker.fetch(req('/api/sheets/retry','POST',{},cookie),env);assert.equal(uploads,2);
  const detail=await (await worker.fetch(req('/api/calls/'+id,'GET',null,cookie),env)).json();assert.equal(detail.sheetExport.summary.request,'Schedule appointment');assert.equal(detail.sheetExport.status,'sent');
  const status=await(await worker.fetch(req('/api/sheets/status','GET',null,cookie),env)).json();assert.equal(status.sent,1);assert.equal(status.failed,0);
  assert.equal((await worker.fetch(req('/api/sheets/test','POST',{}),env)).status,401);assert.equal((await worker.fetch(req('/api/sheets/retry','POST',{}, {...cookie,Origin:'https://evil.example'}),env)).status,403);
  // No backfill: a preexisting completed conversation, opted-out call, and demo remain unsent.
  const {exportCompleted}=await import('../src/sheets.js');for(const [j,status,mode,notice] of [[1,'completed','live',0],[2,'declined','live',1],[3,'completed','demo',1]]){const cid='CA'+String(j).repeat(32);env.db.prepare('INSERT INTO calls(id,caller,status,language,started_at,ended_at,mode,sheets_notice) VALUES(?,?,?,?,?,?,?,?)').run(cid,'Example',status,'en-IN',new Date().toISOString(),new Date().toISOString(),mode,notice);env.db.prepare('INSERT INTO messages(call_id,role,text,created_at) VALUES(?,?,?,?)').run(cid,'caller','Test',new Date().toISOString());await exportCompleted(env,cid);}
  assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM call_exports').get().n,1);assert.equal(uploads,2);
 }finally{globalThis.fetch=old;}
});

test('Google Sheets receiver verifies HMAC, rejects stale signatures and deduplicates rows safely',async()=>{
 const {runInNewContext}=await import('node:vm');const rows=[];const secret='b'.repeat(64);let locked=false;
 const headers=['Call ID','Completed at (UTC)','Caller name','Language','Channel','Request','Summary','Requested date/time','Source / origin','Destination / target','Company / provider','Other key details','Missing information','Suggested follow-up'];
 const sheet={getLastRow:()=>rows.length+1,getRange:(r,c,n,w)=>({getDisplayValues:()=>[headers],createTextFinder:id=>({matchEntireCell:()=>({findNext:()=>rows.some(x=>x[0]===id)?{}:null})}),setNumberFormat:()=>({setValues:arr=>{rows.push(arr[0]);return{setWrap:()=>({setVerticalAlignment:()=>{}})};}})})};
 const context={PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='LINGO_SECRET'?secret:'test-sheet'})},Utilities:{Charset:{UTF_8:'UTF8'},computeHmacSha256Signature:(v,k)=>createHmac('sha256',k).update(v).digest(),base64Encode:v=>Buffer.from(v).toString('base64')},LockService:{getScriptLock:()=>({tryLock:()=>{locked=true;return true;},releaseLock:()=>{locked=false;}})},SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush:()=>{}},ContentService:{MimeType:{JSON:'json'},createTextOutput:text=>({setMimeType:()=>JSON.parse(text)})}};
 runInNewContext(readFileSync(new URL('../google-sheets/Code.gs',import.meta.url),'utf8')+'\nthis.handle=doPost;',context);
 const payload=JSON.stringify({callId:'CA'+'9'.repeat(32),request:'=IMPORTXML("example")',summary:'Test',details:[{field:'Item',value:'Example'}]});const timestamp=String(Math.floor(Date.now()/1000));
 const sign=t=>createHmac('sha256',secret).update(t+'.'+payload).digest('base64');const event=(t,s)=>({postData:{contents:JSON.stringify({timestamp:t,payload,signature:s})}});
 assert.equal(context.handle(event(timestamp,'bad')).ok,false);const stale=String(Number(timestamp)-600);assert.equal(context.handle(event(stale,sign(stale))).ok,false);
 assert.equal(context.handle(event(timestamp,sign(timestamp))).ok,true);assert.equal(rows.length,1);assert.match(rows[0][5],/^'=IMPORTXML/);assert.equal(locked,false);
 assert.equal(context.handle(event(timestamp,sign(timestamp))).duplicate,true);assert.equal(rows.length,1);
});

test('Reusable demo URL is stable, each call has isolated sessions, revoke/renew controls and signatures enforced',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;const cookie=await login(env);
 const enable=()=>worker.fetch(req('/api/stable-trial/link','POST',{},cookie),env);
 assert.equal((await worker.fetch(req('/api/stable-trial/link','POST',{}),env)).status,401);
 assert.equal((await worker.fetch(req('/api/stable-trial/link','POST',{}, {...cookie,Origin:'https://evil.example'}),env)).status,403);
 const a=await (await enable()).json(),b=await (await enable()).json();assert.equal(a.url,b.url);assert.equal(a.active,true);assert.equal(a.remaining,12);
 const post=(path,fields={},ctx)=>worker.fetch(new Request(path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(fields)}),env,ctx);
 assert.equal((await post(url+'/twilio/trial-demo/voice?key=bad')).status,403);assert.equal((await post(url+'/twilio/voice',{CallSid:'CA'+'1'.repeat(32)})).status,403);
 const next=xml=>xml.match(/action="([^"]+)"/)[1].replaceAll('&amp;','&');
 const sid1='CA'+'1'.repeat(32),sid2='CA'+'2'.repeat(32);
 const r1=await post(a.url,{CallSid:sid1}),r2=await post(a.url,{CallSid:sid2});assert.equal(r1.status,200);assert.equal(r2.status,200);
 const cb1=next(await r1.text()),cb2=next(await r2.text()),id1=new URL(cb1).searchParams.get('id'),id2=new URL(cb2).searchParams.get('id');assert.notEqual(id1,id2);assert.match(new URL(cb1).searchParams.get('key'),/^trial-demo-session\./);
 const again=await post(a.url,{CallSid:sid1});assert.equal(next(await again.text()),cb1);assert.equal(env.db.prepare('SELECT COUNT(*) AS n FROM calls').get().n,2);
 const switchId=new URL(cb1);switchId.searchParams.set('id',id2);assert.equal((await post(switchId.href,{SpeechResult:'Telugu'})).status,403);
 assert.equal((await post(cb1,{CallSid:sid2,SpeechResult:'Telugu'})).status,403);
 const forgedVoice=new URL(cb1);forgedVoice.pathname='/twilio/trial-test/voice';assert.equal((await post(forgedVoice.href)).status,403);
 let xml=await(await post(cb1,{CallSid:sid1,SpeechResult:'My name is Kusal'})).text();assert.match(xml,/Which language/);xml=await(await post(next(xml),{CallSid:sid1,SpeechResult:'Malayalam'})).text();assert.match(xml,/language="ml-IN"/);assert.doesNotMatch(xml,/dtmf|Press/);
 xml=await(await post(cb2,{CallSid:sid2,SpeechResult:'Telugu'})).text();assert.match(xml,/language="te-IN"/);
 const row1=env.db.prepare('SELECT language FROM calls WHERE id=?').get(id1),row2=env.db.prepare('SELECT language FROM calls WHERE id=?').get(id2);assert.equal(row1.language,'ml-IN');assert.equal(row2.language,'te-IN');
 // No CallSid from the trial proxy is also supported; new unsigned initial hits are rate bounded.
 for(let i=0;i<10;i++){assert.equal((await post(a.url)).status,200);}assert.equal((await post(a.url)).status,429);
 const status=await(await worker.fetch(req('/api/stable-trial/status','GET',null,cookie),env)).json();assert.equal(status.remaining,0);
 // Renew same URL after window expiry; revoke is different and disables all active callbacks.
 env.db.prepare('UPDATE stable_trial_link SET expires_at=0').run();assert.equal((await post(a.url)).status,403);
 const renewed=await(await enable()).json();assert.equal(renewed.url,a.url);
 await worker.fetch(req('/api/stable-trial/revoke','POST',{},cookie),env);assert.equal((await post(a.url)).status,403);assert.equal((await post(cb1,{SpeechResult:'English'})).status,403);
 const c=await(await enable()).json();assert.notEqual(c.url,a.url);assert.equal((await post(a.url)).status,403);assert.equal((await post(c.url)).status,429); // rotation doesn't reset quota
 // Simulate next day's quota, then rotate explicitly.
 env.db.prepare('UPDATE stable_trial_sessions SET created_at=0').run();const d=await(await worker.fetch(req('/api/stable-trial/rotate','POST',{},cookie),env)).json();assert.notEqual(d.url,c.url);assert.equal((await post(c.url)).status,403);assert.equal((await post(d.url)).status,200);
});

test('Missing migrations yield an actionable admin diagnostic instead of an unhandled server error',async()=>{
 const env=setup('live');delete env.VOICE_TRANSPORT;const cookie=await login(env);
 env.db.exec('DROP TABLE stable_trial_sessions; DROP TABLE stable_trial_link; DROP TABLE call_exports; ALTER TABLE calls DROP COLUMN sheets_notice;');
 const status=await(await worker.fetch(req('/api/connection-check','GET',null,cookie),env)).json();assert.equal(status.live,true);assert.equal(status.ok,false);assert.deepEqual(status.db.missing,['0003_call_exports.sql','0004_stable_trial.sql']);assert.match(status.message,/npm run db:remote/);
 const r=await worker.fetch(req('/api/stable-trial/link','POST',{},cookie),env);assert.equal(r.status,409);assert.match((await r.json()).error,/Database update required/);
 const post=(path)=>worker.fetch(new Request(url+path,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({CallStatus:'ringing'})}),env);
 assert.equal((await post('/twilio/trial-demo/voice')).status,403);assert.equal((await post('/twilio/trial-demo/voice?key='+'a'.repeat(43))).status,503);
 const link=await(await worker.fetch(req('/api/trial-test-link','POST',{},cookie),env)).json();const one=await worker.fetch(new Request(link.url,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({CallStatus:'ringing'})}),env);assert.equal(one.status,200);assert.match(await one.text(),/May I know your name/);
});
