// Private inbox and server-side email notifications. All SQL is parameterized.
const STATUS = new Set(["new", "read", "replied", "archived"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@<>\x00-\x1f]+@[^\s@<>\x00-\x1f]+\.[^\s@<>\x00-\x1f]+$/;
const now = () => Date.now();
const asHex = bytes => Array.from(bytes,b=>b.toString(16).padStart(2,"0")).join("");
const hash = async s => asHex(new Uint8Array(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(s))));
const token = () => asHex(crypto.getRandomValues(new Uint8Array(32)));
const hasMail = env => Boolean(env.INBOX && env.RESEND_API_KEY && env.MAIL_FROM && EMAIL.test(env.MAIL_TO || "") && env.TURNSTILE_SECRET && env.TURNSTILE_SITE_KEY && !String(env.TURNSTILE_SITE_KEY).includes("REPLACE") && !String(env.MAIL_FROM).includes("YOUR-VERIFIED-DOMAIN"));
const cors = env => ({
 "Access-Control-Allow-Origin":env.ADMIN_ORIGIN,
 "Access-Control-Allow-Methods":"GET, POST, PATCH, DELETE, OPTIONS",
 "Access-Control-Allow-Headers":"Content-Type, Authorization",
 "Vary":"Origin","Cache-Control":"no-store, max-age=0",
 "X-Content-Type-Options":"nosniff","Referrer-Policy":"no-referrer",
 "X-Robots-Tag":"noindex, nofollow"
});
const json = (env,value,status=200) => new Response(JSON.stringify(value),{status,headers:{...cors(env),"Content-Type":"application/json; charset=utf-8"}});
const error = (env,message,status=400) => json(env,{error:message},status);
const statement=(env,sql,...args)=>env.INBOX.prepare(sql).bind(...args);
class InputError extends Error {}
async function body(request) {
 if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) throw new InputError("JSON request required.");
 const length=Number(request.headers.get("content-length") || 0);
 if (length>32768) throw new InputError("Request is too large.");
 const reader=request.body?.getReader(); if(!reader) throw new InputError("Missing request body.");
 let chunks=[],size=0;
 try {
  while(true) {const {done,value}=await reader.read(); if(done)break;
   size+=value.length; if(size>32768){await reader.cancel();throw new InputError("Request is too large.");}
   chunks.push(value);
  }
 } finally {reader.releaseLock();}
 const bytes=new Uint8Array(size);let offset=0; for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
 let data;try{data=JSON.parse(new TextDecoder("utf-8",{fatal:true}).decode(bytes));}catch{throw new InputError("Invalid JSON.");}
 if(!data || typeof data!=="object" || Array.isArray(data))throw new InputError("Invalid request.");
 return data;
}
function fields(data) {
 const name=typeof data.name==="string"?data.name.trim():"";
 const email=typeof data.email==="string"?data.email.trim().toLowerCase():"";
 const message=typeof data.message==="string"?data.message.trim():"";
 if (!name || name.length>150 || /[\x00-\x1f]/.test(name)) throw new InputError("Enter a valid name (1–150 characters).");
 if (email.length>254 || !EMAIL.test(email)) throw new InputError("Enter a valid email address.");
 if(!message || message.length>5000 || /\x00/.test(message))throw new InputError("Enter a message (1–5,000 characters).");
 return {name,email,message};
}

async function challenge(env, value) {
    if (typeof value !== "string" || !value || value.length > 2048) {
        return false;
    }

    const params = new URLSearchParams();
    params.set("secret", env.TURNSTILE_SECRET);
    params.set("response", value);

    const res = await fetch(
        "https://challenges.cloudflare.com/turnstile/v0/siteverify",
        {
            method: "POST",
            headers: {
                "Content-Type": "application/x-www-form-urlencoded"
            },
            body: params.toString(),
            signal: AbortSignal.timeout(10000)
        }
    );

    let result;
    try {
        result = await res.json();
    } catch {
        console.warn("Turnstile V2 non-JSON response:", res.status);
        return false;
    }

    const hostnameMatches =
        result.hostname === new URL(env.ADMIN_ORIGIN).hostname;

    const actionMatches =
        result.action === "portfolio-contact";

    const valid =
        res.ok &&
        result.success === true &&
        hostnameMatches &&
        actionMatches;

    console.log("Turnstile V2 diagnostic:", JSON.stringify({
        status: res.status,
        success: result.success,
        errorCodes: result["error-codes"] || [],
        hostnameMatches,
        actionMatches
    }));

    return valid;
}

export async function createInboxSession(env) {
 if(!env.INBOX)throw new Error("Inbox not configured");
 const value=token(), expires=now()+60*60*1000;
 await statement(env,"DELETE FROM inbox_sessions WHERE expires_at <= ?",now()).run();
 await statement(env,"INSERT INTO inbox_sessions(token_hash,owner_id,expires_at) VALUES(?,?,?)",await hash(value),env.OWNER_GITHUB_ID,expires).run();
 return {token:value,provider:"github",expiresAt:expires};
}
async function ownerSession(request,env) {
 const auth=request.headers.get("Authorization")||"";
 const match=/^Bearer ([0-9a-f]{64})$/.exec(auth);
 if(!match)return null;
 const digest=await hash(match[1]);
 const row=await statement(env,"SELECT owner_id,expires_at FROM inbox_sessions WHERE token_hash = ? AND expires_at > ?",digest,now()).first();
 return row?.owner_id===env.OWNER_GITHUB_ID?digest:null;
}
async function find(env,id){return statement(env,"SELECT * FROM messages WHERE id = ?",id).first();}
async function sendMail(env,id) {
 // Claim the send atomically to prevent double sends. A stale interrupted claim is retryable.
 const claim=await statement(env,"UPDATE messages SET email_status='sending',email_updated_at=? WHERE id=? AND (email_status IN ('pending','failed') OR (email_status='sending' AND email_updated_at < ?))",now(),id,now()-120000).run();
 if (!claim.meta.changes) return (await find(env,id))?.email_status || "failed";
 const row=await find(env,id); if(!row)return "failed";
 let provider=null;
 try {
  const res=await fetch("https://api.resend.com/emails",{
   method:"POST",
   headers:{Authorization:"Bearer "+env.RESEND_API_KEY,"Content-Type":"application/json","Idempotency-Key":"portfolio-contact/"+id},
   body:JSON.stringify({
    from:env.MAIL_FROM,to:[env.MAIL_TO],reply_to:row.email,
    subject:"New portfolio contact — CodesByAbhay",
    text:"New portfolio message\n\nName: "+row.name+"\nEmail: "+row.email+"\nMessage:\n"+row.message+"\n\nSaved in your private portfolio inbox. Reference: "+id
   }),
   signal:AbortSignal.timeout(10000)
  });
  if(res.ok){const result=await res.json();if(typeof result.id==="string" && result.id)provider=result.id;}
 } catch { /* Keep the enquiry in D1 even if email service is unavailable. */ }
 const status=provider?"accepted":"failed";
 await statement(env,"UPDATE messages SET email_status=?,provider_id=?,email_updated_at=? WHERE id=?",status,provider,now(),id).run();
 return status;
}
async function contact(request,env) {
 if(!hasMail(env))return error(env,"Contact service is not configured. Please use the direct email link.",503);
 const data=await body(request), value=fields(data);
 if(typeof data.id!=="string"||!UUID.test(data.id))throw new InputError("Invalid submission reference.");
 if(!await challenge(env,data.challenge))return error(env,"Please complete the security verification again.",400);
 const id=data.id.toLowerCase();
 const existing=await find(env,id);
 if(existing) {
  // A retry of the same request is safe; never expose another enquiry.
  if(existing.email!==value.email || existing.name!==value.name || existing.message!==value.message || existing.source!=="website")return error(env,"Submission reference already used. Start a new message.",409);
  return json(env,{saved:true,emailStatus:existing.email_status},200);
 }
 const at=now();
 // Global rolling daily cap + per-address rolling hour cap. No IP stored.
 const insert=await statement(env,`INSERT INTO messages(id,name,email,message,created_at,updated_at)
 SELECT ?,?,?,?,?,?
 WHERE (SELECT count(*) FROM messages WHERE source='website' AND created_at > ?) < 90
 AND (SELECT count(*) FROM messages WHERE source='website' AND email=? AND created_at > ?) < 5
 ON CONFLICT(id) DO NOTHING`,id,value.name,value.email,value.message,at,at,at-86400000,value.email,at-3600000).run();
 if(!insert.meta.changes) {
  const retry=await find(env,id);
  if(retry && retry.email===value.email && retry.name===value.name && retry.message===value.message && retry.source==="website")return json(env,{saved:true,emailStatus:retry.email_status});
  return error(env,"Message limit reached. Please try later or email directly.",429);
 }
 // Save first; email acceptance is independently tracked. A failed mail does not lose the message.
 let emailStatus="pending";
 try {emailStatus=await sendMail(env,id);}catch { /* Admin can retry a pending or stale send. */ }
 return json(env,{saved:true,emailStatus},201);
}
async function list(request,env) {
 const url=new URL(request.url);
 const status=url.searchParams.get("status")||"all";
 if(status!=="all"&&!STATUS.has(status))throw new InputError("Invalid status filter.");
 const query=(url.searchParams.get("q")||"").trim().slice(0,150);
 const page=Number(url.searchParams.get("page")||"1");
 if(!Number.isInteger(page)||page<1||page>10000)throw new InputError("Invalid page.");
 const filter="(?='all' OR status=?) AND (instr(lower(name),lower(?))>0 OR instr(lower(email),lower(?))>0 OR instr(lower(message),lower(?))>0)";
 const args=[status,status,query,query,query];
 const rows=await statement(env,"SELECT id,name,email,substr(message,1,180) AS preview,status,source,email_status,created_at FROM messages WHERE "+filter+" ORDER BY created_at DESC,id DESC LIMIT 25 OFFSET ?",...args,(page-1)*25).all();
 const total=await statement(env,"SELECT count(*) AS total FROM messages WHERE "+filter,...args).first();
 const counts=await statement(env,"SELECT status,count(*) AS count FROM messages GROUP BY status").all();
 return json(env,{items:rows.results,total:total.total,page,counts:counts.results});
}
async function manual(request,env) {
 const data=await body(request), v=fields(data), id=crypto.randomUUID(), at=now();
 await statement(env,"INSERT INTO messages(id,name,email,message,created_at,updated_at,source,email_status) VALUES(?,?,?,?,?,?,'manual','not_requested')",id,v.name,v.email,v.message,at,at).run();
 return json(env,{id},201);
}
async function update(request,env,id) {
 const data=await body(request);
 if(!STATUS.has(data.status))throw new InputError("Invalid status.");
 if(typeof data.notes!=="string"||data.notes.length>10000||data.notes.includes("\x00"))throw new InputError("Invalid notes (up to 10,000 characters).");
 const result=await statement(env,"UPDATE messages SET status=?,notes=?,updated_at=? WHERE id=?",data.status,data.notes,now(),id).run();
 if(!result.meta.changes)return error(env,"Message not found.",404);
 return json(env,{message:await find(env,id)});
}
export async function inboxApi(request,env) {
 const url=new URL(request.url), path=url.pathname, method=request.method, origin=request.headers.get("Origin");
 if(origin!==env.ADMIN_ORIGIN)return new Response("Forbidden",{status:403,headers:{"Cache-Control":"no-store"}});
 if(method==="OPTIONS")return new Response(null,{status:204,headers:cors(env)});
 try{
  if(path==="/api/config"&&method==="GET")return json(env,{enabled:hasMail(env),siteKey:hasMail(env)?env.TURNSTILE_SITE_KEY:null,inboxEnabled:Boolean(env.INBOX)});
  if(path==="/api/contact"&&method==="POST")return await contact(request,env);
  if(!env.INBOX)return error(env,"Inbox is not configured.",503);
  const session=await ownerSession(request,env);
  if(!session)return error(env,"Sign in as the authorized portfolio owner.",401);
  if(path==="/api/logout"&&method==="POST"){
   await statement(env,"DELETE FROM inbox_sessions WHERE token_hash=?",session).run();return json(env,{ok:true});
  }
  if(path==="/api/messages"&&method==="GET")return await list(request,env);
  if(path==="/api/messages"&&method==="POST")return await manual(request,env);
  const match=/^\/api\/messages\/([0-9a-f-]{36})(\/retry)?$/i.exec(path);
  if(!match||!UUID.test(match[1]))return error(env,"Not found.",404);
  const id=match[1].toLowerCase();
  if(match[2]){
   if(method!=="POST")return error(env,"Method not allowed.",405);
   const row=await find(env,id);
   if(!row)return error(env,"Message not found.",404);
   if(row.source!=="website"||!['pending','failed','sending'].includes(row.email_status))return error(env,"No email retry is needed.",409);
   if(!env.RESEND_API_KEY||!env.MAIL_TO||!env.MAIL_FROM)return error(env,"Email service is not configured.",503);
   const emailStatus=await sendMail(env,id);return json(env,{emailStatus});
  }
  if(method==="GET"){const row=await find(env,id);return row?json(env,{message:row}):error(env,"Message not found.",404);}
  if(method==="PATCH")return await update(request,env,id);
  if(method==="DELETE"){
   const result=await statement(env,"DELETE FROM messages WHERE id=? AND NOT (email_status='sending' AND email_updated_at > ?)",id,now()-120000).run();
   if(!result.meta.changes){return (await find(env,id))?error(env,"Email is currently sending. Try again shortly.",409):error(env,"Message not found.",404);}
   return json(env,{ok:true});
  }
  return error(env,"Method not allowed.",405);
 }catch(err){return err instanceof InputError?error(env,err.message):error(env,"Service unavailable. Please try again.",503);}
}
