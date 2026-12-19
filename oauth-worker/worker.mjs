import { inboxApi, createInboxSession } from "./contact.mjs";
// Cloudflare Worker: owner-only GitHub OAuth broker for Decap CMS.
// No secrets are served to the portfolio or logged.
const COOKIE = "__Host-cba-oauth";
const api = "https://api.github.com";
const random = () => Array.from(crypto.getRandomValues(new Uint8Array(32)), b => b.toString(16).padStart(2,"0")).join("");
function b64url(bytes) {
  return btoa(String.fromCharCode(...new Uint8Array(bytes))).replaceAll("+","-").replaceAll("/","_").replaceAll("=","");
}
const safeJSON = x => JSON.stringify(x).replaceAll("<","\\u003c").replaceAll("\u2028","\\u2028").replaceAll("\u2029","\\u2029");
const cookieClear = `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
function headers(extra = {}) {
  return {
    "Cache-Control": "no-store, max-age=0",
    "Pragma": "no-cache",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "X-Robots-Tag": "noindex, nofollow",
    ...extra
  };
}
function plain(message, status = 400, clear = false) {
  return new Response(message, {status, headers:headers({"Content-Type":"text/plain; charset=utf-8", "Content-Security-Policy":"default-src 'none'; frame-ancestors 'none'", ...(clear ? {"Set-Cookie":cookieClear} : {})})});
}
function config(env) {
  if (!env.GITHUB_CLIENT_ID || !env.GITHUB_CLIENT_SECRET || !/^[1-9][0-9]*$/.test(env.OWNER_GITHUB_ID || "")) return null;
  if (env.ADMIN_ORIGIN !== "https://codesbyabhay.github.io" || env.REPOSITORY !== "codesbyabhay/portfolio") return null;
  try {
    const u = new URL(env.OAUTH_ORIGIN);
    if (u.protocol !== "https:" || u.origin !== env.OAUTH_ORIGIN) return null;
  } catch { return null; }
  return env;
}
const ghHeaders = token => ({
  "Authorization": `Bearer ${token}`,
  "Accept": "application/vnd.github+json",
  "User-Agent": "CodesByAbhay-Portfolio-OAuth",
  "X-GitHub-Api-Version":"2022-11-28"
});
async function revoke(env,token) {
  // Best effort for tokens issued to a rejected identity. Never send them to the browser.
  try {
    await fetch(`${api}/applications/${encodeURIComponent(env.GITHUB_CLIENT_ID)}/token`, {
      method:"DELETE",
      headers:{...ghHeaders(token),Authorization:"Basic "+btoa(env.GITHUB_CLIENT_ID+":"+env.GITHUB_CLIENT_SECRET),"Content-Type":"application/json"},
      body:JSON.stringify({access_token:token})
    });
  } catch {}
}
function callbackPage(env,result,ok) {
  const nonce=random();
  const payload="authorization:github:"+(ok?"success:":"error:")+JSON.stringify(result);
  const body=`<!doctype html><html lang="en"><meta charset="utf-8"><meta name="referrer" content="no-referrer"><title>Portfolio sign-in</title><p id="status">${ok?"Completing secure sign-in…":"Access denied. Return to the editor and sign in with the authorized GitHub account."}</p><script nonce="${nonce}">
    (() => {
      const origin = ${safeJSON(env.ADMIN_ORIGIN)};
      const opener = window.opener;
      const status = document.getElementById("status");
      if (!opener) { status.textContent = "The editor window is missing. Close this tab and restart sign-in."; return; }
      const receive = event => {
        if (event.origin !== origin || event.source !== opener || event.data !== "authorizing:github") return;
        window.removeEventListener("message", receive);
        opener.postMessage(${safeJSON(payload)}, origin);
        status.textContent = "You may close this window.";
        window.close();
      };
      window.addEventListener("message", receive);
      opener.postMessage("authorizing:github", origin);
      setTimeout(() => { window.removeEventListener("message", receive); status.textContent = "No response from the editor. Close this tab and retry."; }, 10000);
    })();
  </script></html>`;
  return new Response(body,{status:200,headers:headers({
    "Content-Type":"text/html; charset=utf-8",
    "Content-Security-Policy":`default-src 'none'; script-src 'nonce-${nonce}'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'`,
    "Set-Cookie":cookieClear
  })});
}
export default {
  async fetch(request, rawEnv) {
    const env=config(rawEnv);
    if (!env) return plain("OAuth setup incomplete.",503);
    const url=new URL(request.url);
    if (url.origin !== env.OAUTH_ORIGIN) return plain("Unexpected OAuth domain.",403);
    if (url.pathname.startsWith("/api/")) return inboxApi(request,env);
    if (request.method !== "GET") return plain("Method not allowed.",405);
    if (url.pathname === "/health") return plain("OAuth Worker configured.",200);
    if (url.pathname === "/auth") {
      if ((url.searchParams.get("provider") || "github") !== "github" ||
          url.searchParams.get("site_id") !== new URL(env.ADMIN_ORIGIN).hostname)
        return plain("Invalid authorization request.",403);
      const mode=url.searchParams.get("mode")==="inbox"?"inbox":"cms";
      if (mode==="inbox" && !env.INBOX) return plain("Private inbox setup incomplete.",503);
      const state=random(), verifier=random();
      const challenge=b64url(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(verifier)));
      const target=new URL("https://github.com/login/oauth/authorize");
      target.search=new URLSearchParams({
        client_id:env.GITHUB_CLIENT_ID, redirect_uri:env.OAUTH_ORIGIN+"/callback",
        scope:"public_repo", state, code_challenge:challenge, code_challenge_method:"S256"
      });
      return new Response(null,{status:302,headers:headers({
        Location:target.href,
        "Set-Cookie":`${COOKIE}=${state}.${verifier}.${mode}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=600`
      })});
    }
    if (url.pathname !== "/callback") return plain("Not found.",404);
    const saved=(request.headers.get("Cookie")||"").split(";").map(x=>x.trim()).find(x=>x.startsWith(COOKIE+"="))?.slice(COOKIE.length+1);
    const [state, verifier, mode]=(saved||"").split(".");
    const code=url.searchParams.get("code");
    if (!["cms","inbox"].includes(mode) || !state || !verifier || !/^[a-f0-9]{64}$/.test(state) || !/^[a-f0-9]{64}$/.test(verifier) || state!==url.searchParams.get("state")) return plain("Invalid or expired authorization state. Restart login.",403,true);
    if (!code || url.searchParams.has("error")) return callbackPage(env,{message:"GitHub authorization cancelled."},false);
    let token;
    try {
      const exchange=await fetch("https://github.com/login/oauth/access_token",{
        method:"POST",headers:{Accept:"application/json","Content-Type":"application/json","User-Agent":"CodesByAbhay-Portfolio-OAuth"},
        body:JSON.stringify({client_id:env.GITHUB_CLIENT_ID,client_secret:env.GITHUB_CLIENT_SECRET,code,redirect_uri:env.OAUTH_ORIGIN+"/callback",code_verifier:verifier})
      });
      const data=await exchange.json();
      if (!exchange.ok || typeof data.access_token!=="string" || !data.access_token || data.error) throw new Error("exchange failed");
      token=data.access_token;
      const scopes=String(data.scope||"").split(",").map(s=>s.trim());
      if (!scopes.includes("public_repo") || scopes.some(s=>!["public_repo","read:user"].includes(s))) throw new Error("Unexpected token scope");
      const userResponse=await fetch(api+"/user",{headers:ghHeaders(token)});
      if (!userResponse.ok) throw new Error("Identity verification failed");
      const user=await userResponse.json();
      if (String(user.id)!==env.OWNER_GITHUB_ID || user.login?.toLowerCase()!=="codesbyabhay") throw new Error("Unauthorized user");
      const repoResponse=await fetch(api+"/repos/"+env.REPOSITORY,{headers:ghHeaders(token)});
      if (!repoResponse.ok) throw new Error("Repository access denied");
      const repo=await repoResponse.json();
      if (repo.private!==false || repo.full_name?.toLowerCase()!==env.REPOSITORY || String(repo.owner?.id)!==env.OWNER_GITHUB_ID || repo.permissions?.push!==true) throw new Error("Repository permission denied");
      if(mode==="inbox"){
        const session=await createInboxSession(env);
        return callbackPage(env,session,true);
      }
      return callbackPage(env,{token,provider:"github"},true);
    } catch {
      if(token) await revoke(env,token);
      return callbackPage(env,{message:"Sign-in denied. Check the authorized account and OAuth setup."},false);
    }
  }
};
