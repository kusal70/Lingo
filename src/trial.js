import {exportCompleted,sheetsNotice} from './sheets.js';
import {LANGUAGES,pickLanguage,greeting,escapeXML,signedToken,verifyToken,redact,callerOptOut,parseReply,modelMessages,sidOK,iso} from './core.js';
const G={
'en-IN':'Hey, user! I’m Lingo, your AI call receptionist. How can I help you today?',
'te-IN':'నమస్కారం! నేను లింగో, మీ ఏఐ కాల్ రిసెప్షనిస్ట్. మీకు ఏ సహాయం కావాలి?',
'hi-IN':'नमस्ते! मैं लिंगो हूँ, आपका एआई कॉल रिसेप्शनिस्ट। मैं आपकी क्या सहायता कर सकता हूँ?',
'ta-IN':'வணக்கம்! நான் லிங்கோ, உங்கள் AI அழைப்பு வரவேற்பாளர். உங்களுக்கு என்ன உதவி வேண்டும்?',
'kn-IN':'ನಮಸ್ಕಾರ! ನಾನು ಲಿಂಗೋ, ನಿಮ್ಮ AI ಕರೆ ಸಹಾಯಕ. ನಿಮಗೆ ಯಾವ ಸಹಾಯ ಬೇಕು?',
'ml-IN':'നമസ്കാരം! ഞാൻ ലിംഗോ, നിങ്ങളുടെ AI ഫോൺ റിസപ്ഷനിസ്റ്റ്. എന്ത് സഹായം വേണം?'
};
const NOTICE={
'en-IN':'This call is transcribed to save your request. Do not share passwords or payment details. Say stop to end.',
'te-IN':'మీ అభ్యర్థనను నమోదు చేయడానికి ఈ కాల్ వచనంగా మార్చబడుతుంది. పాస్‌వర్డ్‌లు లేదా చెల్లింపు వివరాలు చెప్పవద్దు. ఆపమని చెప్పండి.',
'hi-IN':'आपकी सहायता का अनुरोध दर्ज करने के लिए यह कॉल लिखित रूप में बदली जाती है। पासवर्ड या भुगतान विवरण न बताएं। रुकने के लिए कहें।',
'ta-IN':'உங்கள் கோரிக்கையை பதிவு செய்ய அழைப்பு உரையாக மாற்றப்படும். கடவுச்சொல் அல்லது பண விவரங்களைப் பகிர வேண்டாம். நிறுத்தச் சொல்லலாம்.',
'kn-IN':'ನಿಮ್ಮ ವಿನಂತಿಯನ್ನು ದಾಖಲಿಸಲು ಕರೆ ಪಠ್ಯಕ್ಕೆ ಪರಿವರ್ತಿಸಲಾಗುತ್ತದೆ. ಪಾಸ್‌ವರ್ಡ್ ಅಥವಾ ಪಾವತಿ ವಿವರಗಳನ್ನು ಹೇಳಬೇಡಿ. ನಿಲ್ಲಿಸಿ ಎಂದು ಹೇಳಿ.',
'ml-IN':'നിങ്ങളുടെ അഭ്യർത്ഥന സൂക്ഷിക്കാൻ ഈ കോൾ എഴുത്താക്കി മാറ്റും. പാസ്‌വേഡ്, പണമിടപാട് വിവരങ്ങൾ പറയരുത്. നിർത്താൻ പറയാം.'
};
const MAX_TURNS=2,MAX_POLLS=1;
const out=body=>new Response('<?xml version="1.0" encoding="UTF-8"?><Response>'+body+'</Response>',{headers:{'content-type':'application/xml; charset=utf-8','cache-control':'no-store'}});
const say=s=>'<Say language="en-US">'+escapeXML(s)+'</Say>';
const end=(s='Thank you for calling Lingo.')=>out(say(s)+'<Hangup/>');
const base=env=>new URL(env.PUBLIC_BASE_URL).origin;
const action=(env,part,id,turn=0,poll=0)=>base(env)+(env.TRIAL_TEST_TOKEN?'/twilio/trial-test/':'/twilio/trial/')+part+'?'+new URLSearchParams({id,turn:String(turn),poll:String(poll),...(env.TRIAL_TEST_TOKEN?{key:env.TRIAL_TEST_TOKEN}:{})}).toString();
const redirect=u=>'<Redirect method="POST">'+escapeXML(u)+'</Redirect>';
const textLine=(lang,profile,name='')=>lang===profile.defaultLanguage?greeting(profile,name||'user'):(name?G[lang].replace('!',', '+name+'!'):G[lang]);
// Language names are spoken, not entered on a keypad. English recognition with
// vocabulary hints can recognize all six names, including 'Malayalam', before
// the next Gather switches to the chosen language for actual conversation.
const languageNames={
 'en-IN':['english','inglish','ఇంగ్లీష్','अंग्रेजी','ஆங்கிலம்','ಇಂಗ್ಲಿಷ್','ഇംഗ്ലീഷ്'],
 'te-IN':['telugu','telgu','telagoo','తెలుగు'],
 'hi-IN':['hindi','हिंदी','हिन्दी'],
 'ta-IN':['tamil','tamizh','தமிழ்'],
 'kn-IN':['kannada','kanada','kannad','ಕನ್ನಡ'],
 'ml-IN':['malayalam','malayalim','malaylam','മലയാളം']
};
export function spokenLanguage(text,profile){
 const clean=String(text||'').normalize('NFKC').toLowerCase();
 const matched=Object.entries(languageNames).filter(([code,names])=>names.some(n=>new RegExp('(^|[^\\p{L}\\p{M}])'+n+'($|[^\\p{L}\\p{M}])','u').test(clean))).map(([code])=>code);
 return matched.length===1&&profile.languages.includes(matched[0])?matched[0]:null;
}
function callerName(text){
 const m=String(text||'').match(/(?:\bmy name is\b|\bmyself\b|\bi am\b|\bi'm\b|\bi’m\b)\s+([\p{L}][\p{L}\p{M}'-]*(?:\s+[\p{L}][\p{L}\p{M}'-]*){0,2})/iu);
 if(!m)return '';
 const name=m[1].split(/\s+(?:and|i|speaking|from|prefer|comfortable|speak|want|would|need)\b/i)[0].trim();
 return /^(?:comfortable|speaking|fine|calling|good|happy|here|not|english|telugu|hindi|tamil|kannada|malayalam)$/i.test(name)?'':redact(name).slice(0,80);
}
const choiceNames=profile=>profile.languages.map(l=>LANGUAGES[l]).join(', ');
function languageGather(env,id,profile,attempt,prompt){
 const hints=choiceNames(profile);
 return '<Gather input="speech" action="'+escapeXML(action(env,'language',id,0,attempt))+'" method="POST" language="en-IN" speechModel="default" hints="'+escapeXML(hints)+'" speechTimeout="2" timeout="6" actionOnEmptyResult="true">'+say(prompt)+'</Gather><Hangup/>';
}
async function msg(env,id,role,text){
 const r=await env.DB.prepare('INSERT INTO messages(call_id,role,text,created_at) VALUES(?,?,?,?) RETURNING id').bind(id,role,redact(text),iso()).first();return r.id;
}
export async function audioURL(env,id,msgID,lang,voice){
 const token=await signedToken(env.SESSION_SECRET,'audio',id+'-'+msgID+'-'+lang+'-'+voice,600);
 return base(env)+'/twilio/trial/audio/'+id+'/'+msgID+'.mp3?'+new URLSearchParams({token,lang,voice}).toString();
}
const play=u=>'<Play>'+escapeXML(u)+'</Play>';
const gather=(env,id,turn,lang,prompt)=>'<Gather input="speech" action="'+escapeXML(action(env,'turn',id,turn))+'" method="POST" language="'+escapeXML(lang)+'" speechModel="default" speechTimeout="2" timeout="6" actionOnEmptyResult="true">'+prompt+'</Gather><Hangup/>';
async function finish(env,id,status='completed',ctx){await env.DB.prepare("UPDATE calls SET status=CASE WHEN status='declined' THEN status ELSE ? END,ended_at=COALESCE(ended_at,?) WHERE id=?").bind(status,iso(),id).run();if(status==='completed')await exportCompleted(env,id,ctx);}
async function decline(env,id){await env.DB.batch([env.DB.prepare('DELETE FROM messages WHERE call_id=?').bind(id),env.DB.prepare('DELETE FROM trial_turns WHERE call_id=?').bind(id),env.DB.prepare("UPDATE calls SET caller='Withheld',caller_name='',support='',status='declined',ended_at=? WHERE id=?").bind(iso(),id)]);}
const optedOut=text=>callerOptOut(text)||/^(ఆపు|ఆపండి|రద్దు చేయండి|रुको|बंद करो|रुकिए|நிறுத்து|நிறுத்துங்கள்|ನಿಲ್ಲಿಸಿ|നിർത്തുക|നിർത്തൂ)[.!\s]*$/u.test(text.trim());
export function trialIntro(env,id,profile){
 const hello=profile.defaultLanguage==='en-IN'?greeting(profile,'user').replace(/\s*How can I help you today\?\s*$/i,''):'Hello! I’m '+profile.name+', your AI call receptionist.';
 return out(languageGather(env,id,profile,0,hello+' '+NOTICE['en-IN']+sheetsNotice(env,'en-IN')+' May I know your name?'));
}
export async function trialRoute(req,env,path,form,id,profile,ctx){
 const u=new URL(req.url);
 if(u.searchParams.get('id')!==id)return new Response('Call ID mismatch',{status:403});
 const call=await env.DB.prepare("SELECT id,status,language,support,caller_name FROM calls WHERE id=? AND mode='live'").bind(id).first();
 if(!call||['completed','failed','declined'].includes(call.status))return end();
 if(path==='/twilio/trial/language'){
  if(call.status!=='ringing')return end('This call session has already started.');
  const speech=redact(form.get('SpeechResult')||'');
  if(optedOut(speech)){await decline(env,id);return end();}
  const attempt=Number(u.searchParams.get('poll')||0);
  if(!Number.isInteger(attempt)||attempt<0||attempt>2)return end();
  const lang=spokenLanguage(speech,profile);
  const name=attempt===0?callerName(speech):'';
  if(name)await env.DB.prepare("UPDATE calls SET caller_name=? WHERE id=? AND status='ringing'").bind(name,id).run();
  if(!lang&&attempt<2){
   // A name-only answer is normal. Ask the language conversationally.
   const prompt=attempt===0?(name?'Nice to meet you, '+name+'. ':'Thank you. ')+'Which language are you comfortable speaking?': 'Sorry, I didn’t catch the language. Please say '+choiceNames(profile)+'.';
   return out(languageGather(env,id,profile,attempt+1,prompt));
  }
  if(!lang){await finish(env,id,'failed');return end('I could not understand your preferred language. Please try again.');}
  const changed=await env.DB.prepare("UPDATE calls SET language=?,status='active',stream_claimed=1 WHERE id=? AND status='ringing'").bind(lang,id).run();if(changed.meta.changes!==1)return end();
  // Initial English privacy notice has already played; repeat in the chosen language.
  const greet=textLine(lang,profile,name||call.caller_name)+' '+NOTICE[lang]+sheetsNotice(env,lang);
  const m=await msg(env,id,'assistant',greet);
  return out(gather(env,id,1,lang,play(await audioURL(env,id,m,lang,profile.voice))));
 }
 const turn=Number(u.searchParams.get('turn'));if(!Number.isInteger(turn)||turn<1||turn>MAX_TURNS||call.status!=='active')return end();
 if(path==='/twilio/trial/turn'){
  const text=redact(form.get('SpeechResult')||'');
  if(!text){await finish(env,id,'completed',ctx);return end('I did not hear a request. Please call Lingo again.');}
  if(optedOut(text)){await decline(env,id);return end('Call ended. Your transcript was removed.');}
  const claimed=await env.DB.prepare("INSERT OR IGNORE INTO trial_turns(call_id,turn,status,created_at) VALUES(?,?,'pending',?)").bind(id,turn,iso()).run();
  if(claimed.meta.changes===1){
   await msg(env,id,'caller',text);
   // Immediate TwiML below stays within the trial's five-second webhook deadline.
   const task=processTurn(env,id,turn,call.language,text,profile);
   if(ctx?.waitUntil)ctx.waitUntil(task);else await task;
  }
  return out(say('One moment, please.')+'<Pause length="6"/>'+redirect(action(env,'reply',id,turn,0)));
 }
 if(path==='/twilio/trial/reply'){
  const row=await env.DB.prepare('SELECT status,reply_id,end_call FROM trial_turns WHERE call_id=? AND turn=?').bind(id,turn).first();
  const poll=Number(u.searchParams.get('poll')||0);
  if(!row){await finish(env,id,'failed');return end('I could not find this request. Please try again.');}
  if(row.status==='pending'&&poll<MAX_POLLS)return out('<Pause length="18"/>'+redirect(action(env,'reply',id,turn,poll+1)));
  if(row.status==='pending'){
   await env.DB.prepare("UPDATE trial_turns SET status='failed' WHERE call_id=? AND turn=? AND status='pending'").bind(id,turn).run();
   await finish(env,id,'failed');return end('The AI service is taking too long. Please try again later.');
  }
  if(row.status==='declined'){await decline(env,id);return end('Call ended.');}
  if(row.status==='failed'||!row.reply_id){await finish(env,id,'failed');return end('I could not process the request. Please try again later.');}
  const audio=play(await audioURL(env,id,row.reply_id,call.language,profile.voice));
  if(row.end_call||turn===MAX_TURNS){await finish(env,id,'completed',ctx);return out(audio+'<Hangup/>');}
  return out(gather(env,id,turn+1,call.language,audio));
 }
 return new Response('Not found',{status:404});
}
async function processTurn(env,id,turn,lang,text,profile){
 try{
  const history=(await env.DB.prepare('SELECT role,text FROM messages WHERE call_id=? ORDER BY id DESC LIMIT 16').bind(id).all()).results.reverse();
  const messages=modelMessages(profile,history,lang);messages[0].content+=' Trial mode: reply only in '+LANGUAGES[lang]+'. '+(turn===MAX_TURNS?'This is the final turn. Confirm the support request and close politely; do not ask another question.':'You have at most one more turn. Collect the caller name and request together when possible.');
  const r=await fetch('https://api.sarvam.ai/v2/chat/completions',{method:'POST',headers:{'api-subscription-key':env.SARVAM_API_KEY,'content-type':'application/json','x-session-affinity':id},body:JSON.stringify({model:'sarvam-105b-conversations',messages,temperature:0.2,max_tokens:350,response_format:{type:'json_object'}}),signal:AbortSignal.timeout(22000)});
  if(!r.ok)throw Error('Sarvam chat failed');
  const answer=parseReply((await r.json()).choices?.[0]?.message?.content,profile,lang);
  const row=await env.DB.prepare("SELECT status FROM trial_turns WHERE call_id=? AND turn=?").bind(id,turn).first();
  if(row?.status!=='pending')return;
  if(answer.declined){await decline(env,id);return;}
  const replyID=await msg(env,id,'assistant',answer.reply);
  await env.DB.batch([env.DB.prepare("UPDATE calls SET caller_name=CASE WHEN ?<>'' THEN ? ELSE caller_name END,support=CASE WHEN ?<>'' THEN ? ELSE support END WHERE id=? AND status='active'").bind(answer.name,answer.name,answer.support,answer.support,id),env.DB.prepare("UPDATE trial_turns SET status='ready',reply_id=?,end_call=? WHERE call_id=? AND turn=? AND status='pending'").bind(replyID,answer.end||turn===MAX_TURNS?1:0,id,turn)]);
 }catch{
  await env.DB.prepare("UPDATE trial_turns SET status='failed' WHERE call_id=? AND turn=? AND status='pending'").bind(id,turn).run();
  // The transcript remains available to the dashboard operator; never fabricate an outcome.
 }
}
// Short-lived in-memory cache of generated assistant audio. No caller audio is retained.
const generatedAudio=new Map();
export async function trialAudio(req,env,path){
 const m=path.match(/^\/twilio\/trial\/audio\/(CA[a-f0-9]{32})\/(\d+)(?:\.mp3)?$/i);
 if(!m||!['GET','HEAD'].includes(req.method))return new Response('Not found',{status:404});
 const u=new URL(req.url),id=m[1],msgID=m[2],lang=u.searchParams.get('lang'),voice=u.searchParams.get('voice'),token=u.searchParams.get('token');
 if(!sidOK(id)||!Object.hasOwn(LANGUAGES,lang)||!['shubh','priya','aditya','ritu'].includes(voice)||!await verifyToken(env.SESSION_SECRET,'audio',id+'-'+msgID+'-'+lang+'-'+voice,token))return new Response('Unauthorized',{status:403});
 const row=await env.DB.prepare("SELECT m.text FROM messages m JOIN calls c ON c.id=m.call_id WHERE m.id=? AND m.call_id=? AND m.role='assistant' AND c.status<>'declined' AND c.mode='live'").bind(Number(msgID),id).first();
 if(!row)return new Response('Not found',{status:404});
 const k=id+'-'+msgID+'-'+lang+'-'+voice;
 let cached=generatedAudio.get(k),bytes=cached&&cached.expires>Date.now()?cached.bytes:null;
 if(!bytes){
  try{
   // Same REST contract as the verified browser voice test; serve a complete MP3.
   const r=await fetch('https://api.sarvam.ai/text-to-speech',{method:'POST',headers:{'api-subscription-key':env.SARVAM_API_KEY,'content-type':'application/json'},body:JSON.stringify({text:row.text.slice(0,1800),language_code:lang,model:'bulbul:v3',speaker:voice,speech_sample_rate:16000,output_audio_codec:'mp3'}),signal:AbortSignal.timeout(20000)});
   if(!r.ok){console.warn('Phone audio provider status',r.status);return new Response('Phone audio provider failed (HTTP '+r.status+')',{status:502});}
   const a=(await r.json()).audios?.[0];if(typeof a!=='string'||!a.length||a.length>3000000)throw Error('Invalid audio response');
   bytes=Uint8Array.from(atob(a),c=>c.charCodeAt(0));if(!bytes.length)throw Error('Empty audio');
   if(generatedAudio.size>=8)generatedAudio.delete(generatedAudio.keys().next().value);
   generatedAudio.set(k,{bytes,expires:Date.now()+120000});
  }catch(e){console.warn('Phone audio error',e?.name||'Error');return new Response('Phone audio synthesis failed',{status:502});}
 }
 const headers={'content-type':'audio/mpeg','content-length':String(bytes.byteLength),'cache-control':'private, no-store','x-content-type-options':'nosniff'};
 return new Response(req.method==='HEAD'?null:bytes,{headers});
}
