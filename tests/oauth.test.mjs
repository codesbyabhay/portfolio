import {test} from "node:test";
import assert from "node:assert/strict";
import worker from "../oauth-worker/worker.mjs";
const env={ADMIN_ORIGIN:"https://codesbyabhay.github.io",REPOSITORY:"codesbyabhay/portfolio",OAUTH_ORIGIN:"https://auth.example.com",OWNER_GITHUB_ID:"123456",GITHUB_CLIENT_ID:"test-client",GITHUB_CLIENT_SECRET:"test-secret"};
const request=(path,options={})=>new Request(env.OAUTH_ORIGIN+path,options);
async function auth(){
 const res=await worker.fetch(request("/auth?provider=github&site_id=codesbyabhay.github.io"),env);
 assert.equal(res.status,302);
 const cookie=res.headers.get("Set-Cookie").split(";")[0];
 const uri=new URL(res.headers.get("Location"));
 assert.equal(uri.searchParams.get("scope"),"public_repo");
 assert.equal(uri.searchParams.get("code_challenge_method"),"S256");
 assert.match(res.headers.get("Set-Cookie"),/HttpOnly; Secure; SameSite=Lax/);
 return {cookie,state:uri.searchParams.get("state")};
}
test("fails closed for missing configuration, foreign site, and wrong method",async()=>{
 assert.equal((await worker.fetch(request("/health"),{})).status,503);
 assert.equal((await worker.fetch(request("/auth?provider=github&site_id=evil.example"),env)).status,403);
 assert.equal((await worker.fetch(request("/auth",{method:"POST"}),env)).status,405);
});
test("PKCE and invalid/missing OAuth state",async()=>{
 const {cookie,state}=await auth();
 assert.equal((await worker.fetch(request("/callback?code=x&state=wrong",{headers:{Cookie:cookie}}),env)).status,403);
 assert.equal((await worker.fetch(request("/callback?code=x&state="+state),env)).status,403);
});
test("allows only matching owner with push access and sends token to fixed origin",async()=>{
 const original=globalThis.fetch;
 try{
  const {cookie,state}=await auth();
  let sawVerifier=false;
  globalThis.fetch=async (url,opts)=>{
   if(String(url).includes("access_token")){sawVerifier=JSON.parse(opts.body).code_verifier.length===64;return Response.json({access_token:"mock-owner-token",scope:"public_repo"});}
   if(String(url).endsWith("/user"))return Response.json({id:123456,login:"codesbyabhay"});
   return Response.json({private:false,full_name:"codesbyabhay/portfolio",owner:{id:123456},permissions:{push:true}});
  };
  const res=await worker.fetch(request("/callback?code=sample&state="+state,{headers:{Cookie:cookie}}),env);
  const body=await res.text();
  assert.ok(sawVerifier);assert.match(body,/authorization:github:success/);assert.match(body,/mock-owner-token/);
  assert.match(body,/event.origin !== origin/);assert.match(body,/event.source !== opener/);assert.ok(
  body.includes(
    `const origin = ${JSON.stringify(env.ADMIN_ORIGIN)};`
  )
);
  assert.doesNotMatch(body,/test-secret/);assert.match(res.headers.get("Cache-Control"),/no-store/);
  assert.match(res.headers.get("Set-Cookie"),/Max-Age=0/);
 }finally{globalThis.fetch=original}
});
test("rejects unexpected user, lacks push, or broad scopes and revokes token",async()=>{
 const original=globalThis.fetch;
 try{
  for(const kind of ["outsider","no-push","scope"]){
   const {cookie,state}=await auth();
   let revoked=false;
   globalThis.fetch=async(url,opts)=>{
    if(opts.method==="DELETE"){revoked=true;return new Response(null,{status:204});}
    if(String(url).includes("access_token"))return Response.json({access_token:"mock-rejected-token",scope:kind==="scope"?"repo":"public_repo"});
    if(String(url).endsWith("/user"))return Response.json({id:kind==="outsider"?987:123456,login:"codesbyabhay"});
    return Response.json({private:false,full_name:env.REPOSITORY,owner:{id:123456},permissions:{push:false}});
   };
   const res=await worker.fetch(request("/callback?code=x&state="+state,{headers:{Cookie:cookie}}),env);
   const body=await res.text(); assert.match(body,/authorization:github:error/);assert.doesNotMatch(body,/mock-rejected-token/);assert.ok(revoked);
  }
 } finally{globalThis.fetch=original}
});
