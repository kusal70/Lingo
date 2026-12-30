const $=id=>document.getElementById(id);
let id=null,rec=null,stream=null,timer=null,busy=false,done=true,soundURL=null,playback=false;
const status=s=>$('browserStatus').textContent=s;
const btn=$('browserMic');
function controls(){
 $('browserStart').disabled=busy||!done;
 $('browserLang').disabled=!done||busy;
 $('browserConsent').disabled=!done||busy;
 btn.disabled=busy||done||playback;
 $('browserEnd').disabled=busy||done;
 $('browserDiscard').disabled=busy||!id;
 $('browserInput').disabled=busy||done||!!rec||playback;
 $('browserText').querySelector('button').disabled=busy||done||!!rec||playback;
}
async function post(path,body){const encoded=body instanceof FormData?body:JSON.stringify(body||{});const r=await fetch('/api/browser/'+path,{method:'POST',credentials:'same-origin',headers:body instanceof FormData?{}:{'content-type':'application/json'},body:encoded});const d=await r.json();if(!r.ok){const e=Error(d.error||'Request failed');e.transcript=d.transcript;e.elapsedMs=d.elapsedMs;throw e;}return d;}
function bubble(role,text){if(!text)return;const b=document.createElement('div');b.className='bubble '+role;const name=document.createElement('b');name.textContent=role==='assistant'?'Lingo':'You';const s=document.createElement('span');s.textContent=text;b.append(name,s);$('browserTranscript').append(b);b.scrollIntoView({block:'nearest'});}
function silence(){const a=$('browserAudio');a.pause();a.removeAttribute('src');if(soundURL)URL.revokeObjectURL(soundURL);soundURL=null;playback=false;}
async function speak(data){silence();if(!data)return;const raw=atob(data),b=Uint8Array.from(raw,c=>c.charCodeAt(0));soundURL=URL.createObjectURL(new Blob([b],{type:'audio/mpeg'}));$('browserAudio').src=soundURL;playback=true;try{await $('browserAudio').play();}catch{playback=false;status('Press play to hear Lingo.');}controls();}
$('browserAudio').addEventListener('ended',()=>{playback=false;controls();if(!done)status('Your turn. Record or type a message.');});
$('browserAudio').addEventListener('pause',()=>{playback=false;controls();});
$('browserAudio').addEventListener('play',()=>{playback=true;controls();});
async function run(body){if(!id||done||busy)return;busy=true;controls();const started=Date.now();status('Processing speech and AI reply…');const tick=setInterval(()=>status('Processing speech and AI reply… '+Math.floor((Date.now()-started)/1000)+'s'),1000);try{const r=await post(id+'/turn',body);if(r.discarded)$('browserTranscript').replaceChildren();else{bubble('caller',r.transcript);bubble('assistant',r.reply);}done=!!r.ended;status(r.discarded?'Transcript removed.':r.audioError?'Text reply received, but Sarvam voice failed.':done?'Test complete. View Call History.':`${r.remaining} turns remaining.`);await speak(r.audio);}catch(e){if(e.transcript)bubble('caller',e.transcript);status(e.message);}finally{clearInterval(tick);busy=false;controls();}}
$('browserStart').addEventListener('click',async()=>{if(busy||!done)return;if(!$('browserConsent').checked){status('Please confirm the privacy notice.');return;}busy=true;controls();status('Connecting to Sarvam…');try{const r=await post('start',{consent:true,language:$('browserLang').value});id=r.id;done=false;$('browserControls').hidden=false;$('browserTranscript').replaceChildren();bubble('assistant',r.reply);status('Listen to the greeting, then record your message.');await speak(r.audio);}catch(e){status(e.message);}finally{busy=false;controls();}});
function release(){clearTimeout(timer);timer=null;stream?.getTracks().forEach(t=>t.stop());stream=null;rec=null;btn.textContent='● Record message';}
$('browserMic').addEventListener('click',async()=>{if(rec){rec.stop();return;}if(busy||done||playback)return;if(!navigator.mediaDevices?.getUserMedia||!window.MediaRecorder){status('Microphone recording needs HTTPS and a supported browser. You can type instead.');return;}busy=true;controls();try{
 stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:true,noiseSuppression:true}});let chunks=[];const format=['audio/webm;codecs=opus','audio/ogg;codecs=opus','audio/mp4'].find(t=>MediaRecorder.isTypeSupported(t));rec=new MediaRecorder(stream,format?{mimeType:format,audioBitsPerSecond:32000}:undefined);const active=rec;active.ondataavailable=e=>{if(e.data.size)chunks.push(e.data);};active.onstop=()=>{const blob=new Blob(chunks,{type:active.mimeType.split(';')[0]||'audio/webm'});release();if(done)return;const f=new FormData();f.append('audio',blob,'recording');run(f);};active.onerror=()=>{release();status('Recording failed. Try again.');controls();};active.start();timer=setTimeout(()=>{if(active.state==='recording')active.stop();},20000);btn.textContent='■ Stop & send';status('Recording… speak for up to 20 seconds.');
 }catch(e){release();status('Microphone unavailable. Allow permission or type your request.');}finally{busy=false;controls();}});
$('browserText').addEventListener('submit',e=>{e.preventDefault();const t=$('browserInput').value.trim();if(t&&!rec&&!busy){$('browserInput').value='';run({text:t});}});
async function finish(discard){if(!id||busy)return;done=true;if(rec&&rec.state==='recording')rec.stop();release();silence();busy=true;controls();try{await post(id+(discard?'/discard':'/end'));if(discard){$('browserTranscript').replaceChildren();id=null;}status(discard?'Transcript removed.':'Test ended. Open Call History for the labeled record.');}catch(e){status(e.message);}finally{busy=false;controls();}}
$('browserEnd').addEventListener('click',()=>finish(false));$('browserDiscard').addEventListener('click',()=>finish(true));
$('logout').addEventListener('click',()=>{done=true;if(rec&&rec.state==='recording')rec.stop();release();silence();id=null;$('browserTranscript').replaceChildren();$('browserControls').hidden=true;controls();});
window.addEventListener('pagehide',()=>{done=true;if(rec&&rec.state==='recording')rec.stop();release();silence();});
controls();
