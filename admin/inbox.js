(() => {
 "use strict";
 const $=id=>document.getElementById(id);
 const login=$("login"), logout=$("logout"), loginPanel=$("login-panel"), app=$("inbox-app"), status=$("inbox-status");
 const loginStatus=$("login-status"), list=$("message-list"), detail=$("detail-content"), empty=$("no-selection");
 const mailLabels={pending:"Email pending",sending:"Email sending",accepted:"Email accepted by provider",failed:"Email failed",not_requested:"Manual entry · no email"};
 let endpoint, session="", expiresAt=0, expireTimer, page=1, selected=null, requestVersion=0, detailVersion=0, searchTimer, popup, popupTimer;
 const show=(text,state="")=>{status.textContent=text;status.dataset.state=state;};
 const loginMessage=text=>{loginStatus.textContent=text;};
 async function request(path,method="GET",payload){
  if(!session||Date.now()>=expiresAt){clearSession("Session expired. Sign in again.");throw new Error("Session expired.");}
  const response=await fetch(new URL(path,endpoint),{method,headers:{Authorization:"Bearer "+session,...(payload?{"Content-Type":"application/json"}:{})},...(payload?{body:JSON.stringify(payload)}:{}),credentials:"omit",cache:"no-store",signal:AbortSignal.timeout(20000)});
  const data=await response.json();
  if(response.status===401){clearSession("Session expired. Sign in again.");throw new Error("Session expired.");}
  if(!response.ok)throw new Error(data.error||"Request failed.");
  return data;
 }
 function clearSession(message="Signed out."){
  session="";expiresAt=0;clearTimeout(expireTimer);app.hidden=true;loginPanel.hidden=false;logout.hidden=true;login.disabled=false;
  list.replaceChildren();closeDetail();$("manual-form").reset();toggleManual(false);$("query").value="";$("status-filter").value="all";page=1;
  for(const id of ["total-count","new-count","read-count","replied-count","archived-count"])$(id).textContent="0";
  loginMessage(message);requestVersion++;
 }
 function closeDetail(){selected=null;detailVersion++;detail.hidden=true;empty.hidden=false;for(const id of ["detail-name","detail-email","detail-date","detail-mail","detail-message"])$(id).textContent="";$("detail-notes").value="";$("reply").href="mailto:";list.querySelectorAll("[aria-pressed]").forEach(x=>x.setAttribute("aria-pressed","false"));}
 function toggleManual(open){$("manual-panel").hidden=!open;$("manual-toggle").setAttribute("aria-expanded",String(open));if(open)$("manual-name").focus();}
 function date(ms){return new Date(ms).toLocaleString(undefined,{dateStyle:"medium",timeStyle:"short"});}
 function node(tag,cls,text){const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;}
 function renderRows(rows){
  list.replaceChildren();
  if(!rows.length){list.append(node("p","empty-state","No messages match this view."));return;}
  for(const row of rows){
   const button=node("button","message-row");button.type="button";button.dataset.id=row.id;button.setAttribute("aria-pressed",String(selected===row.id));
   const top=node("span","message-row-top");top.append(node("strong","",row.name),node("span","status-pill status-"+row.status,row.status));
   const email=node("span","message-email",row.email);const preview=node("span","message-preview",row.preview);
   const bottom=node("span","message-row-bottom");bottom.append(node("small","",date(row.created_at)),node("small","",mailLabels[row.email_status]||row.email_status));
   button.append(top,email,preview,bottom);button.addEventListener("click",()=>openMessage(row.id));list.append(button);
  }
 }
 async function load(){
  const version=++requestVersion;
  show("Loading messages…");
  try{
   const params=new URLSearchParams({page:String(page),status:$("status-filter").value,q:$("query").value.trim()});
   const data=await request("/api/messages?"+params);
   if(version!==requestVersion)return;
   const pages=Math.max(1,Math.ceil(data.total/25));
   if(page>pages){page=pages;return load();}
   renderRows(data.items);const counts=Object.fromEntries(data.counts.map(x=>[x.status,x.count]));
   $("total-count").textContent=Object.values(counts).reduce((a,b)=>a+Number(b),0);
   for(const key of ["new","read","replied","archived"])$(key+"-count").textContent=counts[key]||0;
   $("page-label").textContent="Page "+page+" of "+pages;$("prev").disabled=page<=1;$("next").disabled=page>=pages;
   show(data.total+" matching "+(data.total===1?"message":"messages"));
  }catch(err){if(version===requestVersion)show(err.message,"error");}
 }
 function fill(row){
  selected=row.id;empty.hidden=true;detail.hidden=false;
  $("detail-name").textContent=row.name;$("detail-email").textContent=row.email;$("detail-date").textContent=date(row.created_at)+" · "+row.source;
  $("detail-mail").textContent=mailLabels[row.email_status]||row.email_status;$("detail-message").textContent=row.message;
  $("detail-status").value=row.status;$("detail-notes").value=row.notes;
  $("reply").href="mailto:"+encodeURIComponent(row.email).replaceAll("%40","@")+"?subject="+encodeURIComponent("Re: Your CodesByAbhay enquiry");
  $("retry").hidden=row.source!=="website"||!["pending","failed","sending"].includes(row.email_status);
  list.querySelectorAll("[aria-pressed]").forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.id===row.id)));
 }
 async function openMessage(id){
  const version=++detailVersion;
  try{const data=await request("/api/messages/"+id);if(version===detailVersion)fill(data.message);}
  catch(err){if(version===detailVersion)show(err.message,"error");}
 }
 async function operate(button,fn){
  button.disabled=true;
  try{await fn();}catch(err){show(err.message,"error");}finally{button.disabled=false;}
 }
 $("update-form").addEventListener("submit",event=>{
  event.preventDefault();const id=selected;if(!id)return;
  const version=detailVersion;
  operate($("save"),async()=>{
   const result=await request("/api/messages/"+id,"PATCH",{status:$("detail-status").value,notes:$("detail-notes").value});
   if(selected===id&&version===detailVersion)fill(result.message);
   await load();show("Message changes saved.","success");
  });
 });
 $("delete").addEventListener("click",()=>{
  const id=selected;if(!id||!confirm("Permanently delete this enquiry from the private inbox? This cannot be undone."))return;
  operate($("delete"),async()=>{await request("/api/messages/"+id,"DELETE");if(selected===id)closeDetail();await load();show("Message deleted.","success");});
 });
 $("retry").addEventListener("click",()=>{
  const id=selected;if(!id)return;
  operate($("retry"),async()=>{const result=await request("/api/messages/"+id+"/retry","POST");if(selected===id)await openMessage(id);await load();show(mailLabels[result.emailStatus]||result.emailStatus,result.emailStatus==="accepted"?"success":"");});
 });
 $("manual-form").addEventListener("submit",event=>{
  event.preventDefault();const form=event.currentTarget;const btn=form.querySelector("button[type=submit]");
  operate(btn,async()=>{const result=await request("/api/messages","POST",{name:form.elements.name.value,email:form.elements.email.value,message:form.elements.message.value});form.reset();toggleManual(false);page=1;$("query").value="";$("status-filter").value="all";await load();await openMessage(result.id);show("Manual enquiry saved.","success");});
 });
 $("manual-toggle").addEventListener("click",()=>toggleManual($("manual-panel").hidden));
 $("manual-cancel").addEventListener("click",()=>{toggleManual(false);$("manual-toggle").focus();});
 $("close-detail").addEventListener("click",closeDetail);
 $("refresh").addEventListener("click",load);
 $("query").addEventListener("input",()=>{clearTimeout(searchTimer);searchTimer=setTimeout(()=>{page=1;load();},300);});
 $("status-filter").addEventListener("change",()=>{page=1;load();});
 $("prev").addEventListener("click",()=>{if(page>1){page--;load();}});
 $("next").addEventListener("click",()=>{page++;load();});
 logout.addEventListener("click",async()=>{try{await request("/api/logout","POST");}catch{}clearSession("Signed out. Any outstanding session expires automatically.");});
 login.addEventListener("click",()=>{
  if(!endpoint)return;
  const u=new URL("/auth",endpoint);u.search=new URLSearchParams({provider:"github",site_id:"codesbyabhay.github.io",mode:"inbox"});
  popup=window.open(u.href,"cba-inbox-login","popup,width=600,height=720");
  if(!popup){loginMessage("Allow popups and try signing in again.");return;}
  login.disabled=true;loginMessage("Complete GitHub sign-in in the popup.");
  clearInterval(popupTimer);popupTimer=setInterval(()=>{if(popup?.closed){clearInterval(popupTimer);if(!session){login.disabled=false;loginMessage("Sign-in was closed or denied. Please try again.");}}},500);
 });
 window.addEventListener("message",event=>{
  if(!endpoint||!popup||event.origin!==endpoint.origin||event.source!==popup||typeof event.data!=="string")return;
  if(event.data==="authorizing:github"){popup.postMessage("authorizing:github",endpoint.origin);return;}
  if(event.data.startsWith("authorization:github:error:")){clearInterval(popupTimer);login.disabled=false;loginMessage("Sign-in denied. Use the authorized owner account.");return;}
  const prefix="authorization:github:success:";
  if(!event.data.startsWith(prefix))return;
  try{
   const value=JSON.parse(event.data.slice(prefix.length));
   if(!/^[0-9a-f]{64}$/.test(value.token)||!Number.isFinite(value.expiresAt)||value.expiresAt<=Date.now())throw new Error();
   session=value.token;expiresAt=value.expiresAt;clearInterval(popupTimer);expireTimer=setTimeout(()=>clearSession("Session expired. Sign in again."),Math.max(0,expiresAt-Date.now()));
   loginPanel.hidden=true;app.hidden=false;logout.hidden=false;page=1;load();
  }catch{login.disabled=false;loginMessage("Invalid sign-in response. Try again.");}
 });
 (async()=>{
  try{
   const config=await fetch("config.yml",{cache:"no-store"});if(!config.ok)throw new Error();
   endpoint=new URL((await config.json()).backend.base_url);
   if(endpoint.protocol!=="https:"||endpoint.href.includes("YOUR-WORKER"))throw new Error();
   const response=await fetch(new URL("/api/config",endpoint),{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000)});
   const data=await response.json();if(!response.ok||!data.inboxEnabled)throw new Error();
   login.disabled=false;loginMessage("Sign in to view your private enquiries.");
  }catch{loginMessage("Setup required: configure the Worker and private D1 database using README.md.");}
 })();
})();
