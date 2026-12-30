import {migrationReadiness} from './readiness.js';
import {stableStatus,createStableLink,revokeStableLink,startStableTrial,validStableSession,cleanStableSessions} from './stable-trial.js';
import {sheetsReady,sheetsNotice,sheetsStatus,sendSheet,fictionalTest,retryExports,exportCompleted} from './sheets.js';
import {browserRoute} from './browser.js';
import {trialIntro,trialRoute,trialAudio,audioURL} from './trial.js';
import {LANGUAGES,DEFAULTS,activeSettings,greeting,pickLanguage,maskCaller,escapeXML,twiml,b64,hmac,safeEqual,twilioSignature,signedToken,verifyToken,sidOK,redact,callerOptOut,parseReply,sttURL,modelMessages,iso} from './core.js';
const JSON_HEADER={'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'};
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{...JSON_HEADER,...headers}});
const xml=(body,status=200)=>new Response(body,{status,headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store'}});
const say=text=>xml('<?xml version="1.0" encoding="UTF-8"?><Response><Say language="en-US">'+escapeXML(text)+'</Say><Hangup/></Response>');
const isLive=env=>env.APP_MODE==='live'&&!!(env.SARVAM_API_KEY&&env.TWILIO_AUTH_TOKEN&&env.TWILIO_ACCOUNT_SID&&env.PUBLIC_BASE_URL&&env.SESSION_SECRET&&env.SESSION_SECRET.length>=32);
const settings=async env=>{const row=await env.DB.prepare('SELECT value FROM settings WHERE id=1').first();return activeSettings(row?JSON.parse(row.value):{});};
async function payload(request,n=50000){const len=Number(request.headers.get('content-length')||0);if(len>n)throw Error('Request too large');const s=await request.text();if(s.length>n)throw Error('Request too large');return JSON.parse(s||'{}');}
function sameOrigin(request){const origin=request.headers.get('Origin');return origin===new URL(request.url).origin;}
function sessionCookie(request,value,maxAge){const secure=new URL(request.url).protocol==='https:'?'; Secure':'';return 'lingo_session='+value+'; Path=/; HttpOnly; SameSite=Strict; Max-Age='+maxAge+secure;}
function cookie(request){return (request.headers.get('Cookie')||'').split(';').map(s=>s.trim()).find(s=>s.startsWith('lingo_session='))?.slice(14)||'';}
async function authenticated(req,env){return env.SESSION_SECRET?.length>=32&&await verifyToken(env.SESSION_SECRET,'admin','lingo',cookie(req));}
function externalURL(request,env){const u=new URL(request.url);const base=new URL(env.PUBLIC_BASE_URL);if(base.protocol!=='https:'||base.pathname!=='/'||base.search||base.hash)throw Error('PUBLIC_BASE_URL must be an HTTPS origin');return base.origin+u.pathname+u.search;}
async function validTwilio(req,env,params){
 if(!isLive(env))return false;
 const expected=req.headers.get('x-twilio-signature');if(!expected){console.warn('Twilio webhook: signature missing');return false;}
 const url=externalURL(req,env);if(params.has('AccountSid')&&params.get('AccountSid')!==env.TWILIO_ACCOUNT_SID){console.warn('Twilio webhook: account mismatch');return false;}
 const variants=req.headers.get('Upgrade')?.toLowerCase()==='websocket'?[url,url.replace(/^https:/,'wss:')]:[url];
 for(const u of variants){if(safeEqual(expected,await twilioSignature(u,params,env.TWILIO_AUTH_TOKEN)))return true;}
 console.warn('Twilio webhook: signature mismatch');return false;
}
async function login(req,env){
 if(!sameOrigin(req))return json({error:'Origin rejected'},403);
 if(!env.ADMIN_PASSWORD||env.ADMIN_PASSWORD.length<12||!env.SESSION_SECRET||env.SESSION_SECRET.length<32)return json({error:'Configure ADMIN_PASSWORD and SESSION_SECRET first.'},503);
 const ip=await hmac(env.SESSION_SECRET,req.headers.get('CF-Connecting-IP')||'local');
 const now=Math.floor(Date.now()/1000),expires=now+900;
 const r=await env.DB.prepare('INSERT INTO login_attempts(ip_hash,n,expires) VALUES(?,1,?) ON CONFLICT(ip_hash) DO UPDATE SET n=CASE WHEN expires<? THEN 1 ELSE n+1 END, expires=CASE WHEN expires<? THEN ? ELSE expires END RETURNING n').bind(ip,expires,now,now,expires).first();
 if(r.n>8)return json({error:'Too many login attempts. Try in 15 minutes.'},429);
 let form;try{form=await payload(req,2000);}catch{return json({error:'Invalid request'},400);}
 if(!safeEqual(form.password,env.ADMIN_PASSWORD))return json({error:'Incorrect dashboard password.'},401);
 await env.DB.prepare('DELETE FROM login_attempts WHERE ip_hash=?').bind(ip).run();
 const token=await signedToken(env.SESSION_SECRET,'admin','lingo',28800);
 return json({ok:true},200,{'set-cookie':sessionCookie(req,token,28800)});
}
async function addMessage(env,id,role,text){
 const clean=redact(text);if(!clean)return;
 await env.DB.prepare('INSERT INTO messages(call_id,role,text,created_at) VALUES(?,?,?,?)').bind(id,role,clean,iso()).run();
}
async function demoCall(req,env){
 if(env.APP_MODE!=='demo')return json({error:'Demo is disabled in live mode.'},403);
 const s=await settings(env),p=await payload(req,4000),language=pickLanguage(p.language,s);
 const support=redact(p.support||'').slice(0,800);if(!support)return json({error:'Enter a sample support request.'},400);
 const name=redact(p.name||'').slice(0,80),id='demo-'+crypto.randomUUID(),now=iso();
 const replies={'en-IN':'Thank you. I have noted your support request for the team.','te-IN':'ధన్యవాదాలు. మీ సహాయ అభ్యర్థనను మా బృందం కోసం నమోదు చేశాను.','hi-IN':'धन्यवाद। मैंने आपकी सहायता का अनुरोध टीम के लिए दर्ज कर लिया है।','ta-IN':'நன்றி. உங்கள் உதவி கோரிக்கையை குழுவிற்காக பதிவு செய்துள்ளேன்.','kn-IN':'ಧನ್ಯವಾದಗಳು. ನಿಮ್ಮ ಸಹಾಯದ ವಿನಂತಿಯನ್ನು ತಂಡಕ್ಕಾಗಿ ದಾಖಲಿಸಿದ್ದೇನೆ.','ml-IN':'നന്ദി. നിങ്ങളുടെ സഹായ അഭ്യർത്ഥന ടീമിനായി രേഖപ്പെടുത്തി.'};
 await env.DB.prepare("INSERT INTO calls(id,caller,caller_name,status,language,support,started_at,ended_at,mode) VALUES(?,?,?,'completed',?,?,?,?,'demo')").bind(id,'Demo caller',name,language,support,now,now).run();
 await addMessage(env,id,'assistant',greeting(s,name||'user'));await addMessage(env,id,'caller',support);await addMessage(env,id,'assistant',replies[language]);return json({id,mode:'demo',reply:replies[language]});
}
async function api(req,env,path,ctx){
 if(path==='/api/login'&&req.method==='POST')return login(req,env);
 if(path==='/api/session'&&req.method==='GET')return json({authenticated:!!await authenticated(req,env)});
 if(!await authenticated(req,env))return json({error:'Sign in required'},401);
 if(!['GET','HEAD'].includes(req.method)&&!sameOrigin(req))return json({error:'Origin rejected'},403);
 if(path==='/api/connection-check'&&req.method==='GET'){const db=await migrationReadiness(env),live=isLive(env);let stable=null;if(live&&db.stableReady&&env.VOICE_TRANSPORT!=='stream')stable=await stableStatus(env);return json({ok:live&&db.ready,live,db,stable,googleSheetsConfigured:sheetsReady(env),message:!db.ready?'Database update required: run npm run db:remote in Lingo VS Code terminal.':!live?'Live secrets or APP_MODE are not configured.':'Cloudflare server and required database schema are ready. No phone call was placed.'});}
 if(path==='/api/sheets/status'&&req.method==='GET'){const db=await migrationReadiness(env);if(!db.sheetsReady)return json({configured:false,pending:0,sent:0,failed:0,error:'Run npm run db:remote to install the Google Sheets migration.'});return json(await sheetsStatus(env));}
 if(path==='/api/sheets/test'&&req.method==='POST'){
  if(!sheetsReady(env))return json({error:'Configure the private Google Sheets webhook first.'},409);
  try{const row=fictionalTest();await sendSheet(env,row);return json({ok:true,callId:row.callId});}catch{return json({error:'Google Sheets did not confirm the test row. Check the deployed script, URL and secret.'},502);}
 }
 if(path==='/api/sheets/retry'&&req.method==='POST'){
  if(!sheetsReady(env))return json({error:'Configure Google Sheets first.'},409);
  const work=retryExports(env);if(ctx?.waitUntil)ctx.waitUntil(work);else await work;return json({ok:true});
 }
 if(path==='/api/phone-audio-check'&&req.method==='POST'){
  if(!isLive(env))return json({error:'Configure live mode first.'},409);
  const row=await env.DB.prepare("SELECT c.id,c.language,m.id AS message_id FROM calls c JOIN messages m ON m.call_id=c.id WHERE c.caller='Trial phone test' AND c.mode='live' AND c.status<>'declined' AND m.role='assistant' ORDER BY c.started_at DESC,m.id ASC LIMIT 1").first();
  if(!row)return json({error:'No trial phone greeting has been saved yet.'},404);
  const s=await settings(env);return json({url:await audioURL(env,row.id,row.message_id,row.language,s.voice),language:row.language});
 }
 if(path==='/api/stable-trial/status'&&req.method==='GET'){const db=await migrationReadiness(env);if(!db.ready)return json({enabled:false,active:false,databaseReady:false,error:'Database update required: run npm run db:remote. Missing or unreadable: '+db.missing.join(', ')});return json({databaseReady:true,...await stableStatus(env)});}
 if(['/api/stable-trial/link','/api/stable-trial/rotate','/api/stable-trial/revoke'].includes(path)&&req.method==='POST'){
  if(!isLive(env)||env.VOICE_TRANSPORT==='stream')return json({error:'Configure live trial mode first.'},409);
  const db=await migrationReadiness(env);if(!db.ready)return json({error:'Database update required: run npm run db:remote. Missing or unreadable: '+db.missing.join(', ')},409);
  if(path.endsWith('/revoke'))return json(await revokeStableLink(env));
  return json(await createStableLink(env,path.endsWith('/rotate')));
 }
 if(path==='/api/trial-test-link'&&req.method==='POST'){
  if(!isLive(env)||env.VOICE_TRANSPORT==='stream')return json({error:'Configure live trial mode first.'},409);
  const token=await signedToken(env.SESSION_SECRET,'trial-phone','test',900);
  const u=new URL('/twilio/trial-test/voice',new URL(env.PUBLIC_BASE_URL).origin);u.searchParams.set('key',token);
  return json({url:u.toString(),expiresIn:900});
 }
 if(path.startsWith('/api/browser/'))return browserRoute(req,env,path);
 if(path==='/api/logout'&&req.method==='POST')return json({ok:true},200,{'set-cookie':sessionCookie(req,'',0)});
 if(path==='/api/health'&&req.method==='GET')return json({mode:env.APP_MODE==='live'?'live':'demo',sarvam:!!env.SARVAM_API_KEY,twilio:!!(env.TWILIO_ACCOUNT_SID&&env.TWILIO_AUTH_TOKEN),liveReady:isLive(env),transport:env.VOICE_TRANSPORT==='stream'?'stream':'trial',webhook:env.PUBLIC_BASE_URL?env.PUBLIC_BASE_URL.replace(/\/$/,'')+'/twilio/voice':null});
 if(path==='/api/settings'){
  if(req.method==='GET')return json(await settings(env));
  if(req.method==='PUT'){const v=activeSettings(await payload(req));await env.DB.prepare('INSERT INTO settings(id,value,updated_at) VALUES(1,?,?) ON CONFLICT(id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at').bind(JSON.stringify(v),iso()).run();return json(v);}
 }
 if(path==='/api/demo'&&req.method==='POST')return demoCall(req,env);
 if(path==='/api/calls'&&req.method==='GET'){
  const rows=await env.DB.prepare('SELECT id,caller,caller_name,status,language,support,ticket_status,started_at,ended_at,mode FROM calls ORDER BY started_at DESC LIMIT 200').all();
  return json({calls:rows.results||[]});
 }
 const m=path.match(/^\/api\/calls\/([a-zA-Z0-9-]{1,80})$/);
 if(m){
  const id=m[1],row=await env.DB.prepare('SELECT id,caller,caller_name,status,language,support,ticket_status,started_at,ended_at,mode FROM calls WHERE id=?').bind(id).first();if(!row)return json({error:'Call not found'},404);
  if(req.method==='GET'){const messages=await env.DB.prepare('SELECT role,text,created_at FROM messages WHERE call_id=? ORDER BY id ASC LIMIT 200').bind(id).all();let sheet=null;try{sheet=await env.DB.prepare('SELECT status,last_error,sent_at,extracted_json FROM call_exports WHERE call_id=?').bind(id).first();}catch{}return json({...row,messages:messages.results||[],sheetExport:sheet?{status:sheet.status,last_error:sheet.last_error,sent_at:sheet.sent_at,summary:sheet.extracted_json?JSON.parse(sheet.extracted_json):null}:null});}
  if(req.method==='PATCH'){const p=await payload(req,1000);if(!['open','resolved'].includes(p.ticket_status))return json({error:'Invalid ticket status'},400);await env.DB.prepare('UPDATE calls SET ticket_status=? WHERE id=?').bind(p.ticket_status,id).run();return json({ok:true});}
  if(req.method==='DELETE'){if(['active','ringing'].includes(row.status))return json({error:'Wait until the call ends.'},409);await env.DB.batch([env.DB.prepare('DELETE FROM messages WHERE call_id=?').bind(id),env.DB.prepare('DELETE FROM calls WHERE id=?').bind(id)]);return json({ok:true});}
 }
 return json({error:'Not found'},404);
}
async function twilioRoute(req,env,path,ctx){
 if(!isLive(env))return new Response('Live telephony is not configured.',{status:503});
 // The optional short-lived test invitation is its own capability-authenticated endpoint.
 // Never relax the production Twilio signature check or accept unsigned calls there.
 if(path==='/twilio/trial-demo/voice'){
  if(env.VOICE_TRANSPORT==='stream'||req.method!=='POST'||!req.headers.get('content-type')?.includes('application/x-www-form-urlencoded'))return new Response('Invalid demo request',{status:400});
  const key=new URL(req.url).searchParams.get('key');if(!/^[A-Za-z0-9_-]{43}$/.test(key||''))return new Response('Unauthorized',{status:403});
  const db=await migrationReadiness(env);if(!db.ready)return new Response('Demo service setup incomplete',{status:503});
  const body=await req.text();if(body.length>30000)return new Response('Too large',{status:413});
  const p=new URLSearchParams(body),s=await settings(env);
  const session=await startStableTrial(env,key,p,s);if(session.error)return new Response(session.error,{status:session.status});
  return trialIntro({...env,TRIAL_TEST_TOKEN:session.token},session.id,s);
 }
 if(path.startsWith('/twilio/trial-test/')){
  if(env.VOICE_TRANSPORT==='stream'||req.method!=='POST'||!req.headers.get('content-type')?.includes('application/x-www-form-urlencoded'))return new Response('Invalid trial request',{status:400});
  const u=new URL(req.url),key=u.searchParams.get('key');
  const stable=typeof key==='string'&&key.startsWith('trial-demo-session.');
  if(stable?path==='/twilio/trial-test/voice':!await verifyToken(env.SESSION_SECRET,'trial-phone','test',key))return new Response('Invalid or expired test link',{status:403});
  const nonce=(key?.split('.')[3]||'').replaceAll('-','');if(!/^[a-f0-9]{32}$/i.test(nonce))return new Response('Invalid test link',{status:403});
  const testID='CA'+nonce,body=await req.text();if(body.length>30000)return new Response('Too large',{status:413});
  const p=new URLSearchParams(body),s=await settings(env);
  if(stable&&!await validStableSession(env,key,testID,p))return new Response('Invalid, expired or revoked demo session',{status:403});
  const scopedEnv={...env,TRIAL_TEST_TOKEN:key};
  if(path==='/twilio/trial-test/voice'){
   const exportOn=sheetsReady(env)&&(await migrationReadiness(env)).sheetsReady;const claim=await (exportOn?env.DB.prepare("INSERT OR IGNORE INTO calls(id,caller,status,language,started_at,mode,sheets_notice) VALUES(?,'Trial phone test','ringing',?,?,'live',1)"):env.DB.prepare("INSERT OR IGNORE INTO calls(id,caller,status,language,started_at,mode) VALUES(?,'Trial phone test','ringing',?,?,'live')")).bind(testID,s.defaultLanguage,iso()).run();
   if(claim.meta.changes!==1)return say('This test link was already used. Generate a new test link.');
   return trialIntro(scopedEnv,testID,s);
  }
  const part=path.slice('/twilio/trial-test/'.length);
  if(!['language','turn','reply'].includes(part)||u.searchParams.get('id')!==testID)return new Response('Invalid test callback',{status:403});
  return trialRoute(req,scopedEnv,'/twilio/trial/'+part,p,testID,s,ctx);
 }
 if(path.startsWith('/twilio/trial/audio/'))return trialAudio(req,env,path);
 if(path.startsWith('/twilio/media/')){
  const id=path.slice('/twilio/media/'.length);if(req.method!=='GET'||req.headers.get('Upgrade')?.toLowerCase()!=='websocket'||!sidOK(id))return new Response('Invalid stream',{status:400});
  if(!await validTwilio(req,env,new URLSearchParams()))return new Response('Unauthorized',{status:403});
  const row=await env.DB.prepare("SELECT id FROM calls WHERE id=? AND status='ringing' AND stream_claimed=0").bind(id).first();if(!row)return new Response('Unknown or expired call',{status:403});
  return env.CALLS.get(env.CALLS.idFromName(id)).fetch(req);
 }
 if(req.method!=='POST'||!req.headers.get('content-type')?.includes('application/x-www-form-urlencoded'))return new Response('Invalid request',{status:400});
 const body=await req.text();if(body.length>30000)return new Response('Too large',{status:413});
 const p=new URLSearchParams(body);if(!await validTwilio(req,env,p))return new Response('Unauthorized',{status:403});
 const id=p.get('CallSid');if(!sidOK(id))return new Response('Invalid call ID',{status:400});
 if(path==='/twilio/voice'){
  const s=await settings(env);
  const exportOn=sheetsReady(env)&&(await migrationReadiness(env)).sheetsReady;await (exportOn?env.DB.prepare("INSERT OR IGNORE INTO calls(id,caller,status,language,started_at,mode,sheets_notice) VALUES(?,?,'ringing',?,?,'live',1)"):env.DB.prepare("INSERT OR IGNORE INTO calls(id,caller,status,language,started_at,mode) VALUES(?,?,'ringing',?,?,'live')")).bind(id,maskCaller(p.get('From')),s.defaultLanguage,iso()).run();
  if(env.VOICE_TRANSPORT!=='stream')return trialIntro(env,id,s);
  const token=await signedToken(env.SESSION_SECRET,'stream',id,180);
  const base=new URL(env.PUBLIC_BASE_URL).origin;
  return xml(twiml(base.replace(/^https:/,'wss:')+'/twilio/media/'+id,token,base+'/twilio/after',s.consentNotice+sheetsNotice(env,'en-IN')));
 }
 if(path.startsWith('/twilio/trial/'))return trialRoute(req,env,path,p,id,await settings(env),ctx);
 if(path==='/twilio/status'){
  const st=p.get('CallStatus');
  if(['completed','failed','busy','no-answer','canceled'].includes(st))await env.DB.prepare("UPDATE calls SET status=CASE WHEN status IN ('declined','failed') THEN status ELSE ? END,ended_at=COALESCE(ended_at,?) WHERE id=?").bind(st==='completed'?'completed':'failed',iso(),id).run();
  if(st==='completed')await exportCompleted(env,id,ctx);
  return new Response(null,{status:204});
 }
 if(path==='/twilio/after'){
  const r=await env.DB.prepare('SELECT status FROM calls WHERE id=?').bind(id).first();
  if(!r||r.status==='failed'||r.status==='ringing')return say('Lingo is temporarily unavailable. Please try again later.');
  return xml('<?xml version="1.0"?><Response><Hangup/></Response>');
 }
 return new Response('Not found',{status:404});
}
export default {
 async fetch(req,env,ctx){
  const p=new URL(req.url).pathname;
  try{
   if(p.startsWith('/api/'))return await api(req,env,p,ctx);
   if(p.startsWith('/twilio/'))return await twilioRoute(req,env,p,ctx);
   // Static dashboard contains only UI, no private data or secrets.
   const response=await env.ASSETS.fetch(req),headers=new Headers(response.headers);
   headers.set('content-security-policy',"default-src 'self'; connect-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data:; media-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
   headers.set('x-content-type-options','nosniff');headers.set('referrer-policy','no-referrer');headers.set('permissions-policy','camera=(), microphone=(self), geolocation=()');return new Response(response.body,{status:response.status,headers});
  }catch(e){console.error('Lingo request error',p,e?.name||'Error');return p.startsWith('/api/')?json({error:'Request failed. Check settings and server logs.'},500):new Response('Request failed',{status:500});}
 },
 async scheduled(event,env,ctx){if(sheetsReady(env))ctx.waitUntil(retryExports(env).catch(()=>console.warn('Sheet retry failed')));if(event?.cron&&event.cron!=='0 3 * * *')return;ctx.waitUntil(cleanStableSessions(env).catch(()=>{}));const days=Math.max(1,Math.min(90,Number(env.RETENTION_DAYS)||30));const cut=new Date(Date.now()-days*86400000).toISOString();ctx.waitUntil(env.DB.batch([env.DB.prepare("DELETE FROM messages WHERE call_id IN (SELECT id FROM calls WHERE started_at<? AND status NOT IN ('active','ringing'))").bind(cut),env.DB.prepare("DELETE FROM calls WHERE started_at<? AND status NOT IN ('active','ringing')").bind(cut),env.DB.prepare("UPDATE calls SET status='failed',ended_at=? WHERE started_at<? AND status IN ('ringing','active')").bind(iso(),new Date(Date.now()-3600000).toISOString()),env.DB.prepare('DELETE FROM login_attempts WHERE expires<?').bind(Math.floor(Date.now()/1000))]));}
};

// One Durable Object per call. The Twilio leg and Sarvam leg live together.
export class CallSession {
 constructor(ctx,env){this.ctx=ctx;this.env=env;this.closed=false;this.started=false;this.ready=false;this.history=[];this.seen=new Set();this.pending=[];this.epoch=0;this.playing=false;this.replyAbort=null;this.starting=false;this.callID=null;this.streamID=null;this.timer=null;}
 async fetch(req){
  if(req.headers.get('Upgrade')?.toLowerCase()!=='websocket'||this.phone)return new Response('Stream unavailable',{status:409});
  const id=new URL(req.url).pathname.split('/').pop();if(!sidOK(id))return new Response('Invalid call',{status:400});this.callID=id;
  const [client,server]=Object.values(new WebSocketPair());this.phone=server;server.accept();
  const timeout=setTimeout(()=>{if(!this.started)this.finish('failed');},10000);
  server.addEventListener('message',event=>{this.onPhone(event.data).catch(()=>this.finish('failed'));});
  server.addEventListener('close',()=>{clearTimeout(timeout);this.finish(this.started?'completed':'failed');});
  server.addEventListener('error',()=>this.finish('failed'));
  return new Response(null,{status:101,webSocket:client});
 }
 async onPhone(raw){
  if(this.closed||typeof raw!=='string'||raw.length>45000)return;
  let m;try{m=JSON.parse(raw);}catch{return;}
  if(m.event==='start'){
   if(this.started||this.starting)return;this.starting=true;
   const s=m.start;
   if(!s||s.callSid!==this.callID||s.accountSid!==this.env.TWILIO_ACCOUNT_SID||
      !await verifyToken(this.env.SESSION_SECRET,'stream',this.callID,s.customParameters?.token)||
      s.mediaFormat?.encoding!=='audio/x-mulaw'||s.mediaFormat?.sampleRate!==8000||s.mediaFormat?.channels!==1||!/^MZ[a-f0-9]{32}$/i.test(s.streamSid||''))return this.finish('failed');
   const claim=await this.env.DB.prepare("UPDATE calls SET stream_claimed=1,status='active' WHERE id=? AND stream_claimed=0 AND status='ringing'").bind(this.callID).run();
   if(claim.meta?.changes!==1)return this.finish('failed');
   this.started=true;this.streamID=s.streamSid;this.profile=await settings(this.env);this.lang=this.profile.defaultLanguage;
   this.timer=setTimeout(()=>this.finish('completed'),15*60*1000);
   await this.connectSTT();
   if(this.closed)return;
   const greet=greeting(this.profile,'user');this.history.push({role:'assistant',text:greet});await addMessage(this.env,this.callID,'assistant',greet);
   const epoch=++this.epoch;this.speak(greet,this.lang,epoch).catch(()=>{if(epoch===this.epoch&&!this.closed)this.finish('failed');});
  }else if(m.event==='media'){
   if(!this.started||m.streamSid!==this.streamID)return;const p=m.media?.payload;
   if(typeof p!=='string'||p.length>30000||!/^[A-Za-z0-9+/=]+$/.test(p))return;
   if(this.ready&&this.stt?.readyState===1)this.stt.send(JSON.stringify({event:'audio_input',audio:p}));
   else if(this.pending.length<250)this.pending.push(p);
  }else if(m.event==='mark'){if(m.mark?.name==='turn-'+this.epoch){this.playing=false;if(this.endAfterMark===this.epoch)await this.finish('completed');}}
  else if(m.event==='stop')await this.finish('completed');
 }
 async connectSTT(){
  const response=await fetch(sttURL(),{headers:{Upgrade:'websocket','Api-Subscription-Key':this.env.SARVAM_API_KEY}});
  const ws=response.webSocket;if(!ws||response.status!==101)throw Error('STT unavailable');
  this.stt=ws;ws.accept();
  ws.addEventListener('message',e=>{this.onSTT(e.data).catch(()=>this.finish('failed'));});
  ws.addEventListener('error',()=>this.finish('failed'));ws.addEventListener('close',()=>{if(!this.closed)this.finish('failed');});
 }
 async onSTT(raw){
  if(this.closed||typeof raw!=='string')return;
  let m;try{m=JSON.parse(raw);}catch{return;}
  if(m.event==='session.begin'){this.ready=true;for(const p of this.pending)this.stt.send(JSON.stringify({event:'audio_input',audio:p}));this.pending=[];return;}
  if(m.event==='error'&&m.is_fatal)return this.finish('failed');
  if(m.event==='vad.speech_start'){
   if(this.playing||this.replyAbort){++this.epoch;this.replyAbort?.abort();this.replyAbort=null;this.playing=false;this.send({event:'clear',streamSid:this.streamID});}
   return;
  }
  if(m.event!=='transcript.final'||typeof m.text!=='string'||!m.text.trim())return;
  if(this.seen.has(m.utterance_idx))return;this.seen.add(m.utterance_idx);
  const text=redact(m.text);if(!text)return;
  if(callerOptOut(text))return this.decline();
  this.lang=pickLanguage(m.language,this.profile);const turn=++this.epoch;
  this.replyAbort?.abort();const controller=new AbortController();this.replyAbort=controller;
  this.history.push({role:'caller',text});await addMessage(this.env,this.callID,'caller',text);
  await this.env.DB.prepare('UPDATE calls SET language=? WHERE id=?').bind(this.lang,this.callID).run();
  try{
   const deadline=setTimeout(()=>controller.abort(),18000);
   let raw;try{
    const r=await fetch('https://api.sarvam.ai/v2/chat/completions',{method:'POST',headers:{'api-subscription-key':this.env.SARVAM_API_KEY,'content-type':'application/json','x-session-affinity':this.callID},body:JSON.stringify({model:'sarvam-105b-conversations',messages:modelMessages(this.profile,this.history,this.lang),temperature:0.3,max_tokens:400}),signal:controller.signal});
    if(!r.ok)throw Error('LLM unavailable');raw=await r.json();
   }finally{clearTimeout(deadline);}
   if(this.closed||turn!==this.epoch)return;
   const answer=parseReply(raw.choices?.[0]?.message?.content,this.profile,this.lang);
   if(answer.declined)return this.decline();
   this.lang=answer.language;
   await this.env.DB.prepare("UPDATE calls SET caller_name=CASE WHEN ?<>'' THEN ? ELSE caller_name END,support=CASE WHEN ?<>'' THEN ? ELSE support END,language=? WHERE id=?").bind(answer.name,answer.name,answer.support,answer.support,this.lang,this.callID).run();
   this.history.push({role:'assistant',text:answer.reply});await addMessage(this.env,this.callID,'assistant',answer.reply);
   if(answer.end)this.endAfterMark=turn;
   await this.speak(answer.reply,this.lang,turn,controller);
   if(answer.end&&turn===this.epoch&&!this.closed){setTimeout(()=>{if(!this.closed&&turn===this.epoch)this.finish('completed');},12000);}
  }catch(e){
   if(this.closed||turn!==this.epoch)return;
   // A provider failure is surfaced; it never fabricates a support outcome.
   const fallback={'en-IN':'I am having trouble answering. Please try again later.','te-IN':'క్షమించండి. ప్రస్తుతం స్పందించలేకపోతున్నాను. దయచేసి తరువాత ప్రయత్నించండి.','hi-IN':'क्षमा करें। कृपया बाद में फिर कोशिश करें।','ta-IN':'மன்னிக்கவும். சிறிது நேரம் கழித்து முயற்சிக்கவும்.','kn-IN':'ಕ್ಷಮಿಸಿ. ದಯವಿಟ್ಟು ನಂತರ ಪ್ರಯತ್ನಿಸಿ.','ml-IN':'ക്ഷമിക്കണം. പിന്നീട് വീണ്ടും ശ്രമിക്കുക.'};
   const t=fallback[this.lang]||fallback['en-IN'];
   try{await this.speak(t,this.lang,turn);setTimeout(()=>this.finish('failed'),7000);}catch{await this.finish('failed');}
  }finally{if(this.replyAbort===controller)this.replyAbort=null;}
 }
 send(message){if(!this.closed&&this.phone?.readyState===1)this.phone.send(JSON.stringify(message));}
 async speak(text,lang,turn,controller){
  if(this.closed||turn!==this.epoch)return;
  const own=!controller;const ac=controller||new AbortController();if(own)this.replyAbort=ac;
  this.playing=true;const deadline=setTimeout(()=>ac.abort(),25000);
  try{
   const r=await fetch('https://api.sarvam.ai/text-to-speech/stream',{method:'POST',headers:{'api-subscription-key':this.env.SARVAM_API_KEY,'content-type':'application/json'},body:JSON.stringify({text:text.slice(0,650),language_code:pickLanguage(lang,this.profile),model:'bulbul:v3',speaker:this.profile.voice,pace:1,speech_sample_rate:8000,output_audio_codec:'mulaw'}),signal:ac.signal});
   if(!r.ok||!r.body)throw Error('TTS unavailable');
   const reader=r.body.getReader();try{
    while(!this.closed&&turn===this.epoch){const {done,value}=await reader.read();if(done)break;if(this.closed||turn!==this.epoch)break;for(let i=0;i<value.length;i+=1600)this.send({event:'media',streamSid:this.streamID,media:{payload:b64(value.subarray(i,i+1600))}});}
   }finally{await reader.cancel().catch(()=>{});}
   if(!this.closed&&turn===this.epoch)this.send({event:'mark',streamSid:this.streamID,mark:{name:'turn-'+turn}});
  }finally{clearTimeout(deadline);if(own&&this.replyAbort===ac)this.replyAbort=null;}
 }
 async decline(){
  if(this.closed)return;this.replyAbort?.abort();++this.epoch;this.send({event:'clear',streamSid:this.streamID});
  await this.env.DB.batch([this.env.DB.prepare('DELETE FROM messages WHERE call_id=?').bind(this.callID),this.env.DB.prepare("UPDATE calls SET caller_name='',support='',caller='Withheld',status='declined',ended_at=? WHERE id=?").bind(iso(),this.callID)]);
  this.history=[];await this.finish('declined');
 }
 async finish(status){
  if(this.closed)return;this.closed=true;clearTimeout(this.timer);this.replyAbort?.abort();
  try{if(this.stt?.readyState===1){this.stt.send(JSON.stringify({event:'end'}));this.stt.close(1000,'Call ended');}}catch{}
  if(this.callID&&this.started)await this.env.DB.prepare("UPDATE calls SET status=CASE WHEN status='declined' THEN status ELSE ? END,ended_at=COALESCE(ended_at,?) WHERE id=?").bind(status,iso(),this.callID).run();
  else if(this.callID)await this.env.DB.prepare("UPDATE calls SET status='failed',ended_at=? WHERE id=? AND status='ringing' AND stream_claimed=0").bind(iso(),this.callID).run();
  if(this.started&&status==='completed')await exportCompleted(this.env,this.callID,this.ctx);
  try{if(this.phone?.readyState===1)this.phone.close(1000,'Call ended');}catch{}
 }
}
