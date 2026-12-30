import {LANGUAGES,activeSettings,greeting,pickLanguage,redact,callerOptOut,parseReply,modelMessages,iso} from './core.js';
const j=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
const MAX=4;
const formats={'audio/webm':'webm','audio/ogg':'ogg','audio/mp4':'m4a','audio/wav':'wav','audio/mpeg':'mp3','audio/x-wav':'wav'};
const intros={'te-IN':'నమస్కారం! నేను లింగో, మీ AI కాల్ రిసెప్షనిస్ట్. మీకు ఎలా సహాయం చేయగలను?','hi-IN':'नमस्ते! मैं लिंगो, आपकी AI कॉल रिसेप्शनिस्ट हूँ। मैं आपकी कैसे मदद कर सकती हूँ?','ta-IN':'வணக்கம்! நான் லிங்கோ, உங்கள் AI அழைப்பு வரவேற்பாளர். உங்களுக்கு எப்படி உதவலாம்?','kn-IN':'ನಮಸ್ಕಾರ! ನಾನು ಲಿಂಗೋ, ನಿಮ್ಮ AI ಕರೆ ಸ್ವಾಗತಕಾರ. ನಿಮಗೆ ಹೇಗೆ ಸಹಾಯ ಮಾಡಲಿ?','ml-IN':'നമസ്കാരം! ഞാൻ ലിംഗോ, നിങ്ങളുടെ AI കോൾ റിസപ്ഷനിസ്റ്റ്. എങ്ങനെ സഹായിക്കാം?'};
const append=(env,id,role,text)=>env.DB.prepare('INSERT INTO messages(call_id,role,text,created_at) VALUES(?,?,?,?)').bind(id,role,redact(text),iso()).run();
async function callProfile(env){const r=await env.DB.prepare('SELECT value FROM settings WHERE id=1').first();return activeSettings(r?JSON.parse(r.value):{});}
async function audio(env,text,lang,voice){
 const r=await fetch('https://api.sarvam.ai/text-to-speech',{method:'POST',headers:{'api-subscription-key':env.SARVAM_API_KEY,'content-type':'application/json'},body:JSON.stringify({text:text.slice(0,1800),language_code:lang,model:'bulbul:v3',speaker:voice,speech_sample_rate:16000,output_audio_codec:'mp3'}),signal:AbortSignal.timeout(20000)});
 if(!r.ok)throw Error('speech synthesis');const a=(await r.json()).audios?.[0];if(typeof a!=='string'||!a.length||a.length>3000000)throw Error('speech synthesis');return a;
}
async function decline(env,id){await env.DB.batch([env.DB.prepare('DELETE FROM messages WHERE call_id=?').bind(id),env.DB.prepare("UPDATE calls SET status='declined',caller_name='',support='',ended_at=? WHERE id=?").bind(iso(),id)]);}
const optedOut=t=>callerOptOut(t)||/^(ఆపు|ఆపండి|రద్దు చేయండి|रुको|बंद करो|रुकिए|நிறுத்து|நிறுத்துங்கள்|ನಿಲ್ಲಿಸಿ|നിർത്തുക|നിർത്തൂ)[.!\s]*$/u.test(t.trim());
export async function browserRoute(req,env,path){
 if(req.method!=='POST')return j({error:'Method not allowed'},405);
 if(!env.SARVAM_API_KEY)return j({error:'Configure your Sarvam API key first.'},503);
 const profile=await callProfile(env);
 if(path==='/api/browser/start'){
  const p=await req.json();
  if(p.consent!==true)return j({error:'Confirm the browser test privacy notice first.'},400);
  const lang=pickLanguage(p.language,profile),reply=lang===profile.defaultLanguage?greeting(profile,'user'):intros[lang]||greeting(profile,'user');
  const id='browser-'+crypto.randomUUID();
  let speech;try{speech=await audio(env,reply,lang,profile.voice);}catch{return j({error:'Sarvam voice failed. Check API credits and key.'},502);}
  await env.DB.prepare("INSERT INTO calls(id,caller,status,language,started_at,mode) VALUES(?,'Browser test','active',?,?,'demo')").bind(id,lang,iso()).run();
  await append(env,id,'assistant',reply);
  return j({id,reply,audio:speech,language:lang,remaining:MAX});
 }
 const m=path.match(/^\/api\/browser\/(browser-[a-f0-9-]{36})\/(turn|end|discard)$/);
 if(!m)return j({error:'Not found'},404);
 const [,id,action]=m;
 const row=await env.DB.prepare("SELECT id,status,language,stream_claimed FROM calls WHERE id=? AND mode='demo' AND caller='Browser test'").bind(id).first();
 if(!row)return j({error:'Browser test not found'},404);
 if(action==='discard'){await decline(env,id);return j({ok:true});}
 if(action==='end'){await env.DB.prepare("UPDATE calls SET status='completed',ended_at=? WHERE id=? AND status='active'").bind(iso(),id).run();return j({ok:true});}
 if(row.status!=='active'||row.stream_claimed>=MAX)return j({error:'Test ended. Start another test.'},409);
 const size=Number(req.headers.get('content-length')||0);
 if(size>1500000)return j({error:'Audio too large. Speak for 20 seconds or less.'},413);
 let t='',stage='speech recognition',providerStatus=null;const started=Date.now();
 try{
  const type=req.headers.get('content-type')||'';
  if(type.includes('multipart/form-data')){
   const f=await req.formData(),a=f.get('audio'),mime=a?.type?.split(';')[0];
   if(!a||typeof a.arrayBuffer!=='function'||!formats[mime]||a.size<100||a.size>1400000)return j({error:'Invalid audio. Record up to 20 seconds.'},400);
   const claim=await env.DB.prepare("UPDATE calls SET stream_claimed=stream_claimed+1 WHERE id=? AND status='active' AND stream_claimed<?").bind(id,MAX).run();if(claim.meta.changes!==1)return j({error:'No turns left'},409);
   const form=new FormData();form.append('file',a,'speech.'+formats[mime]);form.append('model','saaras:v4');form.append('language_code',row.language);form.append('mode','transcribe');
   const r=await fetch('https://api.sarvam.ai/speech-to-text',{method:'POST',headers:{'api-subscription-key':env.SARVAM_API_KEY},body:form,signal:AbortSignal.timeout(20000)});
   if(!r.ok){providerStatus=r.status;throw Error(stage);}t=redact((await r.json()).transcript||'');
  }else if(type.includes('application/json')){
   const raw=await req.text();if(raw.length>4000)return j({error:'Text too long'},400);
   t=redact(JSON.parse(raw).text||'');
   if(!t.trim())return j({error:'Say or type a request.'},400);
   const claim=await env.DB.prepare("UPDATE calls SET stream_claimed=stream_claimed+1 WHERE id=? AND status='active' AND stream_claimed<?").bind(id,MAX).run();if(claim.meta.changes!==1)return j({error:'No turns left'},409);
  }else return j({error:'Unsupported input'},400);
  if(!t.trim())return j({error:'No speech detected. Try a short clear sentence.'},422);
  if(optedOut(t)){await decline(env,id);return j({ended:true,discarded:true,reply:'Test ended. Transcript removed.'});}
  await append(env,id,'caller',t);
  stage='AI conversation';
  const history=(await env.DB.prepare('SELECT role,text FROM messages WHERE call_id=? ORDER BY id DESC LIMIT 16').bind(id).all()).results.reverse();
  const messages=modelMessages(profile,history,row.language);
  messages[0].content+=' This is an explicitly labeled browser test. Reply in '+LANGUAGES[row.language]+'.';
  const r=await fetch('https://api.sarvam.ai/v2/chat/completions',{method:'POST',headers:{'api-subscription-key':env.SARVAM_API_KEY,'content-type':'application/json','x-session-affinity':id},body:JSON.stringify({model:'sarvam-105b-conversations',messages,temperature:0.2,max_tokens:350,response_format:{type:'json_object'}}),signal:AbortSignal.timeout(45000)});
  if(!r.ok){providerStatus=r.status;throw Error(stage);}
  stage='AI reply format';
  const reply=parseReply((await r.json()).choices?.[0]?.message?.content,profile,row.language);
  if(reply.declined){await decline(env,id);return j({ended:true,discarded:true,reply:'Test ended. Transcript removed.'});}
  const updated=await env.DB.prepare("SELECT status,stream_claimed FROM calls WHERE id=?").bind(id).first();
  if(updated?.status!=='active')return j({error:'Test ended'},409);
  const remaining=Math.max(0,MAX-updated.stream_claimed),ended=reply.end||remaining===0;
  await env.DB.batch([env.DB.prepare("UPDATE calls SET caller_name=CASE WHEN ?<>'' THEN ? ELSE caller_name END,support=CASE WHEN ?<>'' THEN ? ELSE support END,status=?,ended_at=? WHERE id=? AND status='active'").bind(reply.name,reply.name,reply.support,reply.support,ended?'completed':'active',ended?iso():null,id),env.DB.prepare("INSERT INTO messages(call_id,role,text,created_at) SELECT id,'assistant',?,? FROM calls WHERE id=? AND status IN ('active','completed')").bind(reply.reply,iso(),id)]);
  stage='speech synthesis';
  let speech=null;try{speech=await audio(env,reply.reply,row.language,profile.voice);}catch{}
  return j({transcript:t,reply:reply.reply,audio:speech,language:row.language,remaining,ended,audioError:!speech,elapsedMs:Date.now()-started});
 }catch(e){
  const hint=providerStatus===402?'Insufficient credits.':providerStatus===401||providerStatus===403?'API authentication or model access rejected.':providerStatus===429?'Rate limit reached; wait before retrying.':providerStatus===400?'Provider rejected the request parameters.':providerStatus>=500?'Provider temporarily unavailable.':stage==='AI reply format'?'The model returned an invalid structured reply.':e?.name==='TimeoutError'||e?.name==='AbortError'?'Provider timed out.':'Provider request failed.';
  console.warn('Browser voice test',stage,providerStatus||e?.name||'Error');
  return j({error:'Sarvam '+stage+' failed'+(providerStatus?' (HTTP '+providerStatus+')':'')+'. '+hint,transcript:t||undefined,elapsedMs:Date.now()-started},502);
 }
}
