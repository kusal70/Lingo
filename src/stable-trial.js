import {hmac,safeEqual,iso,sidOK,verifyToken} from './core.js';
import {sheetsReady} from './sheets.js';
const WINDOW=30*86400,SESSION=900,DAILY_LIMIT=12;
const clock=()=>Math.floor(Date.now()/1000);
const urlKey=async(env,nonce)=>(await hmac(env.SESSION_SECRET,'lingo-private-trial-link.v1.'+nonce)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
const current=env=>env.DB.prepare('SELECT nonce,enabled,expires_at FROM stable_trial_link WHERE id=1').first();
const active=(row,now)=>!!(row?.enabled===1&&row.expires_at>now);
export async function stableStatus(env){
 const row=await current(env),now=clock(),usage=await env.DB.prepare('SELECT COUNT(*) AS n FROM stable_trial_sessions WHERE created_at>?').bind(now-86400).first();
 return {enabled:!!row?.enabled,active:active(row,now),expiresAt:row?new Date(row.expires_at*1000).toISOString():null,remaining:Math.max(0,DAILY_LIMIT-(usage?.n||0)),dailyLimit:DAILY_LIMIT};
}
export async function createStableLink(env,rotate=false){
 const now=clock(),nonce=crypto.randomUUID();
 // First enable / revocation / explicit rotation gets a fresh key. Renewal of an expired
 // but not revoked link extends its active window without changing the URL in Twilio.
 if(rotate)await env.DB.prepare('INSERT INTO stable_trial_link(id,nonce,enabled,expires_at) VALUES(1,?,1,?) ON CONFLICT(id) DO UPDATE SET nonce=excluded.nonce,enabled=1,expires_at=excluded.expires_at').bind(nonce,now+WINDOW).run();
 else await env.DB.prepare('INSERT INTO stable_trial_link(id,nonce,enabled,expires_at) VALUES(1,?,1,?) ON CONFLICT(id) DO UPDATE SET nonce=CASE WHEN stable_trial_link.enabled=0 THEN excluded.nonce ELSE stable_trial_link.nonce END,enabled=1,expires_at=CASE WHEN stable_trial_link.enabled=0 OR stable_trial_link.expires_at<=? THEN excluded.expires_at ELSE stable_trial_link.expires_at END').bind(nonce,now+WINDOW,now).run();
 const row=await current(env),url=new URL('/twilio/trial-demo/voice',new URL(env.PUBLIC_BASE_URL).origin);url.searchParams.set('key',await urlKey(env,row.nonce));
 return {url:url.href,...await stableStatus(env)};
}
export async function revokeStableLink(env){await env.DB.prepare('UPDATE stable_trial_link SET enabled=0 WHERE id=1').run();return stableStatus(env);}
const sessionToken=async(env,row)=>{const p='trial-demo-session.test.'+row.expires_at+'.'+row.session_nonce;return p+'.'+await hmac(env.SESSION_SECRET,p);};
export async function startStableTrial(env,key,form,profile){
 const now=clock(),link=await current(env);
 if(!active(link,now)||typeof key!=='string'||key.length!==43||!safeEqual(key,await urlKey(env,link.nonce)))return {error:'Invalid or disabled private demo link',status:403};
 // Some trial proxy callbacks omit CallSid. If present, use it for idempotent
 // initial-request retries. Otherwise each valid initiation gets its own random session.
 const raw=form.get('CallSid'),provider=sidOK(raw)?raw:null,sessionNonce=crypto.randomUUID(),id='CA'+sessionNonce.replaceAll('-','');
 await env.DB.batch([
  env.DB.prepare(`INSERT OR IGNORE INTO stable_trial_sessions(call_id,link_nonce,session_nonce,provider_sid,created_at,expires_at)
   SELECT ?,?,?,?,?,? FROM stable_trial_link WHERE id=1 AND enabled=1 AND nonce=? AND expires_at>?
   AND (SELECT COUNT(*) FROM stable_trial_sessions WHERE created_at>?)<?`).bind(id,link.nonce,sessionNonce,provider,now,now+SESSION,link.nonce,now,now-86400,DAILY_LIMIT),
  env.DB.prepare(`INSERT OR IGNORE INTO calls(id,caller,status,language,started_at,mode,sheets_notice)
   SELECT call_id,'Trial phone test','ringing',?,?,'live',? FROM stable_trial_sessions WHERE call_id=?`).bind(profile.defaultLanguage,iso(),sheetsReady(env)?1:0,id)
 ]);
 let session=await env.DB.prepare('SELECT * FROM stable_trial_sessions WHERE call_id=?').bind(id).first();
 if(!session&&provider)session=await env.DB.prepare('SELECT * FROM stable_trial_sessions WHERE link_nonce=? AND provider_sid=?').bind(link.nonce,provider).first();
 if(!session)return {error:'Demo session limit reached. Try again later.',status:429};
 const latest=await current(env);if(!active(latest,clock())||latest.nonce!==session.link_nonce)return {error:'Private demo link revoked',status:403};
 const call=await env.DB.prepare("SELECT status FROM calls WHERE id=? AND caller='Trial phone test'").bind(session.call_id).first();
 if(!call||call.status!=='ringing'||session.expires_at<=clock())return {error:'This call session already started or ended. Start a new Twilio call.',status:409};
 return {id:session.call_id,token:await sessionToken(env,session)};
}
export async function validStableSession(env,token,id,form){
 if(!await verifyToken(env.SESSION_SECRET,'trial-demo-session','test',token)||!sidOK(id))return false;
 const nonce=token.split('.')[3],r=await env.DB.prepare('SELECT * FROM stable_trial_sessions WHERE call_id=? AND session_nonce=?').bind(id,nonce).first();
 if(!r||r.expires_at<=clock())return false;
 const link=await current(env);if(!active(link,clock())||link.nonce!==r.link_nonce)return false;
 const raw=form.get('CallSid');if(r.provider_sid&&sidOK(raw)&&raw!==r.provider_sid)return false;
 return true;
}
export async function cleanStableSessions(env){await env.DB.prepare('DELETE FROM stable_trial_sessions WHERE created_at<?').bind(clock()-3*86400).run();}
