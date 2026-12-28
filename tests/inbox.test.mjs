import {test} from "node:test";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import worker from "../oauth-worker/worker.mjs";
import {createInboxSession} from "../oauth-worker/contact.mjs";
const schema=readFileSync(new URL("../oauth-worker/schema.sql",import.meta.url),"utf8");
function createEnv(){
 const db=new DatabaseSync(":memory:");db.exec(schema);
 const INBOX={prepare(sql){return {bind(...args){const stmt=db.prepare(sql);return {
  async first(){return stmt.get(...args)||null;},
  async all(){return {results:stmt.all(...args)};},
  async run(){return {meta:{changes:Number(stmt.run(...args).changes)}};}
 };}};}};
 return {db,env:{INBOX,ADMIN_ORIGIN:"https://codesbyabhay.github.io",REPOSITORY:"codesbyabhay/portfolio",OAUTH_ORIGIN:"https://auth.example.test",OWNER_GITHUB_ID:"123456",GITHUB_CLIENT_ID:"test-client",GITHUB_CLIENT_SECRET:"test-secret",RESEND_API_KEY:"test-mail-secret",MAIL_FROM:"Portfolio <portfolio@example.com>",MAIL_TO:"codesbyabhay@gmail.com",TURNSTILE_SECRET:"test-turnstile-secret",TURNSTILE_SITE_KEY:"test-public-key"}};
}
const send=(env,path,method="GET",data,token,origin=env.ADMIN_ORIGIN)=>worker.fetch(new Request(env.OAUTH_ORIGIN+path,{method,headers:{Origin:origin,...(data?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},...(data?{body:JSON.stringify(data)}:{})}),env);
const sample=(id=crypto.randomUUID())=>({id,name:"QA visitor",email:"visitor@example.com",message:"Hello <script>alert(1)</script>",challenge:"fake-turnstile-token"});
test("contact API is fail-closed, validates CORS, Turnstile and required fields",async()=>{
 const {db,env}=createEnv();const old=globalThis.fetch;
 try{
  const config=await send(env,"/api/config");assert.deepEqual(await config.json(),{enabled:true,siteKey:"test-public-key",inboxEnabled:true});
  assert.equal((await send(env,"/api/config","GET",undefined,undefined,"https://evil.test")).status,403);
  const preflight=await send(env,"/api/contact","OPTIONS");assert.equal(preflight.status,204);assert.equal(preflight.headers.get("Access-Control-Allow-Origin"),env.ADMIN_ORIGIN);
  assert.equal((await send(env,"/api/messages")).status,401);
  assert.equal((await send(env,"/api/messages","POST",sample())).status,401);
  assert.equal((await send(env,"/api/contact","POST",{...sample(),email:"oops"})).status,400);
  assert.equal((await send({...env,RESEND_API_KEY:""},"/api/contact","POST",sample())).status,503);
  globalThis.fetch=async()=>Response.json({success:true,hostname:"evil.test",action:"portfolio-contact"});
  assert.equal((await send(env,"/api/contact","POST",sample())).status,400);
  globalThis.fetch=async()=>Response.json({success:true,hostname:"codesbyabhay.github.io",action:"wrong"});
  assert.equal((await send(env,"/api/contact","POST",sample())).status,400);
  assert.equal(db.prepare("SELECT count(*) AS n FROM messages").get().n,0);
 }finally{globalThis.fetch=old;db.close();}
});
test("persist contact before email, prevent duplicate sends, support retry and owner-only CRUD",async()=>{
 const {db,env}=createEnv();const old=globalThis.fetch;let mailCalls=0,failMail=true;
 try{
  const data=sample();
  globalThis.fetch=async(url,options)=>{
   if(String(url).includes("siteverify"))return Response.json({success:true,hostname:"codesbyabhay.github.io",action:"portfolio-contact"});
   assert.equal(String(url),"https://api.resend.com/emails");
   // Database entry exists already when external send starts.
   assert.equal(db.prepare("SELECT message FROM messages WHERE id=?").get(data.id).message,data.message);
   const payload=JSON.parse(options.body);
   assert.deepEqual(payload.to,["codesbyabhay@gmail.com"]);assert.equal(payload.reply_to,data.email);
   assert.equal(payload.from,env.MAIL_FROM);assert.ok(payload.text.includes(data.message));
   assert.equal(options.headers["Idempotency-Key"],"portfolio-contact/"+data.id);
   mailCalls++;
   return failMail?Response.json({error:"simulated mail error"},{status:503}):Response.json({id:"email-accepted-test"});
  };
  const first=await send(env,"/api/contact","POST",data);assert.equal(first.status,201);assert.deepEqual(await first.json(),{saved:true,emailStatus:"failed"});assert.equal(mailCalls,1);
  const duplicate=await send(env,"/api/contact","POST",data);assert.equal(duplicate.status,200);assert.equal(mailCalls,1);
  assert.equal((await send(env,"/api/contact","POST",{...data,message:"different"})).status,409);
  const session=await createInboxSession(env);assert.match(session.token,/^[0-9a-f]{64}$/);assert.notEqual(db.prepare("SELECT token_hash FROM inbox_sessions").get().token_hash,session.token);
  const auth=session.token;
  assert.equal((await send(env,"/api/messages/"+data.id,"GET",undefined,"a".repeat(64))).status,401);
  let result=await (await send(env,"/api/messages?status=new&q=visitor", "GET",undefined,auth)).json();assert.equal(result.total,1);assert.equal(result.items[0].id,data.id);
  assert.equal((await send(env,"/api/messages?status=invalid","GET",undefined,auth)).status,400);
  result=await(await send(env,"/api/messages/"+data.id,"GET",undefined,auth)).json();assert.equal(result.message.message,data.message);
  const patch=await send(env,"/api/messages/"+data.id,"PATCH",{status:"replied",notes:"QA follow-up"},auth);assert.equal(patch.status,200);assert.equal((await patch.json()).message.notes,"QA follow-up");
  failMail=false;const retry=await send(env,"/api/messages/"+data.id+"/retry","POST",undefined,auth);assert.equal(retry.status,200);assert.equal((await retry.json()).emailStatus,"accepted");assert.equal(mailCalls,2);
  assert.equal((await send(env,"/api/messages/"+data.id+"/retry","POST",undefined,auth)).status,409);assert.equal(mailCalls,2);
  const manual=await send(env,"/api/messages","POST",{name:"Manual",email:"manual@example.com",message:"Manual message"},auth);assert.equal(manual.status,201);const manualID=(await manual.json()).id;
  assert.equal(db.prepare("SELECT email_status FROM messages WHERE id=?").get(manualID).email_status,"not_requested");assert.equal(mailCalls,2);
  assert.equal((await send(env,"/api/messages/"+manualID,"DELETE",undefined,auth)).status,200);
  assert.equal((await send(env,"/api/messages/"+data.id,"DELETE",undefined,auth)).status,200);
  assert.equal((await send(env,"/api/messages/"+data.id,"GET",undefined,auth)).status,404);
  assert.equal((await send(env,"/api/logout","POST",undefined,auth)).status,200);
  assert.equal((await send(env,"/api/messages","GET",undefined,auth)).status,401);
  const exp=await createInboxSession(env);db.exec("UPDATE inbox_sessions SET expires_at=0");
  assert.equal((await send(env,"/api/messages","GET",undefined,exp.token)).status,401);
 }finally{globalThis.fetch=old;db.close();}
});
test("same-address rate limit and email provider acceptance",async()=>{
 const {db,env}=createEnv();const old=globalThis.fetch;
 try{
  globalThis.fetch=async url=>String(url).includes("siteverify")?Response.json({success:true,hostname:"codesbyabhay.github.io",action:"portfolio-contact"}):Response.json({id:"mock"});
  for(let i=0;i<5;i++){const response=await send(env,"/api/contact","POST",sample());assert.equal(response.status,201);assert.equal((await response.json()).emailStatus,"accepted");}
  assert.equal((await send(env,"/api/contact","POST",sample())).status,429);
  assert.equal(db.prepare("SELECT count(*) AS n FROM messages").get().n,5);
 }finally{globalThis.fetch=old;db.close();}
});
test("inbox OAuth returns private session token, never GitHub credential",async()=>{
 const {db,env}=createEnv();const old=globalThis.fetch;
 try{
  const response=await worker.fetch(new Request(env.OAUTH_ORIGIN+"/auth?provider=github&site_id=codesbyabhay.github.io&mode=inbox"),env);
  assert.equal(response.status,302);const cookie=response.headers.get("Set-Cookie").split(";")[0],state=new URL(response.headers.get("Location")).searchParams.get("state");
  globalThis.fetch=async url=>String(url).includes("access_token")?Response.json({access_token:"mock-GitHub-token-not-for-inbox",scope:"public_repo"}):String(url).endsWith("/user")?Response.json({id:123456,login:"codesbyabhay"}):Response.json({private:false,full_name:"codesbyabhay/portfolio",owner:{id:123456},permissions:{push:true}});
  const result=await worker.fetch(new Request(env.OAUTH_ORIGIN+"/callback?code=mock&state="+state,{headers:{Cookie:cookie}}),env);
  const html=await result.text();assert.match(html,/authorization:github:success/);assert.doesNotMatch(html,/mock-GitHub-token-not-for-inbox/);assert.match(html,/expiresAt/);assert.equal(db.prepare("SELECT count(*) AS n FROM inbox_sessions").get().n,1);
 }finally{globalThis.fetch=old;db.close();}
});
