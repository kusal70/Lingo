// Read-only schema probes. Do not mutate production D1 from a public webhook.
export async function migrationReadiness(env){
 const missing=[];
 const probe=async(sql)=>{try{await env.DB.prepare(sql).all();return true;}catch{return false;}};
 const calls=await probe('SELECT sheets_notice FROM calls LIMIT 0');
 const exports=await probe('SELECT status FROM call_exports LIMIT 0');
 if(!calls||!exports)missing.push('0003_call_exports.sql');
 const link=await probe('SELECT nonce,enabled,expires_at FROM stable_trial_link LIMIT 0');
 const sessions=await probe('SELECT call_id,session_nonce,expires_at FROM stable_trial_sessions LIMIT 0');
 if(!link||!sessions)missing.push('0004_stable_trial.sql');
 return {ready:missing.length===0,missing,sheetsReady:calls&&exports,stableReady:calls&&link&&sessions};
}
