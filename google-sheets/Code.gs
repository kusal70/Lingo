const LINGO_HEADERS=['Call ID','Completed at (UTC)','Caller name','Language','Channel','Request','Summary','Requested date/time','Source / origin','Destination / target','Company / provider','Other key details','Missing information','Suggested follow-up'];
const LINGO_TAB='Lingo Requests';
// Run once from the bound Apps Script editor. The sheet remains private.
function setupLingoSheet(){
 const ss=SpreadsheetApp.getActiveSpreadsheet();if(!ss)throw new Error('Open Apps Script from your Google Sheet');
 const props=PropertiesService.getScriptProperties();props.setProperty('LINGO_SHEET_ID',ss.getId());
 let sh=ss.getSheetByName(LINGO_TAB);if(!sh)sh=ss.insertSheet(LINGO_TAB);
 if(sh.getLastRow()===0){sh.getRange(1,1,1,LINGO_HEADERS.length).setValues([LINGO_HEADERS]).setBackground('#183B2B').setFontColor('#FFFFFF').setFontWeight('bold').setWrap(true);sh.setFrozenRows(1);sh.setColumnWidths(1,5,160);sh.setColumnWidths(6,9,240);sh.getRange(1,1,sh.getMaxRows(),LINGO_HEADERS.length).createFilter();}
 else if(JSON.stringify(sh.getRange(1,1,1,LINGO_HEADERS.length).getDisplayValues()[0])!==JSON.stringify(LINGO_HEADERS))throw new Error('Existing Lingo Requests tab has different headers; rename it first.');
}
function json_(x){return ContentService.createTextOutput(JSON.stringify(x)).setMimeType(ContentService.MimeType.JSON);}
function equals_(a,b){a=String(a||'');b=String(b||'');let diff=a.length^b.length;for(let i=0;i<Math.max(a.length,b.length);i++)diff|=(a.charCodeAt(i)||0)^(b.charCodeAt(i)||0);return diff===0;}
function safe_(x){const s=String(x==null?'':x).slice(0,5000);return /^\s*[=+\-@]/.test(s)?"'"+s:s;}
function doPost(e){
 try{
  const raw=e&&e.postData&&e.postData.contents;if(!raw||raw.length>30000)return json_({ok:false,error:'Invalid request'});
  const body=JSON.parse(raw),props=PropertiesService.getScriptProperties(),secret=props.getProperty('LINGO_SECRET'),id=props.getProperty('LINGO_SHEET_ID');
  if(!secret||!/^[a-f0-9]{64}$/i.test(secret)||!id||typeof body.payload!=='string'||!/^\d{10}$/.test(body.timestamp||'')||Math.abs(Math.floor(Date.now()/1000)-Number(body.timestamp))>300)return json_({ok:false,error:'Unauthorized'});
  const expected=Utilities.base64Encode(Utilities.computeHmacSha256Signature(body.timestamp+'.'+body.payload,secret,Utilities.Charset.UTF_8));
  if(!equals_(expected,body.signature))return json_({ok:false,error:'Unauthorized'});
  const p=JSON.parse(body.payload);if(!/^(CA[a-f0-9]{32}|test-[a-f0-9-]{36})$/i.test(p.callId||''))return json_({ok:false,error:'Invalid call ID'});
  const lock=LockService.getScriptLock();if(!lock.tryLock(7000))return json_({ok:false,error:'Busy; retry'});
  try{
   const sh=SpreadsheetApp.openById(id).getSheetByName(LINGO_TAB);if(!sh)return json_({ok:false,error:'Run setup first'});
   if(JSON.stringify(sh.getRange(1,1,1,LINGO_HEADERS.length).getDisplayValues()[0])!==JSON.stringify(LINGO_HEADERS))return json_({ok:false,error:'Header mismatch'});
   // Idempotent by call ID, including retries and concurrent attempts. Never rewrite existing notes.
   const last=sh.getLastRow();if(last>1&&sh.getRange(2,1,last-1,1).createTextFinder(p.callId).matchEntireCell(true).findNext())return json_({ok:true,callId:p.callId,duplicate:true});
   const details=(Array.isArray(p.details)?p.details:[]).map(x=>String(x.field||'')+': '+String(x.value||'')).join('\n');
   const row=[p.callId,p.endedAt,p.callerName,p.language,p.channel,p.request,p.summary,p.requestedDateTime,p.source,p.destination,p.organization,details,(Array.isArray(p.missing)?p.missing:[]).join('\n'),p.followUp].map(safe_);
   const range=sh.getRange(last+1,1,1,row.length);range.setNumberFormat('@').setValues([row]).setWrap(true).setVerticalAlignment('top');SpreadsheetApp.flush();
   return json_({ok:true,callId:p.callId});
  }finally{lock.releaseLock();}
 }catch(err){return json_({ok:false,error:'Sheet write failed'});}
}
