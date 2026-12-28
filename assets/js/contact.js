(() => {
 "use strict";
 const form=document.querySelector("[data-contact-form]");
 if(!form)return;
 const submit=form.querySelector("button[type=submit]");
 const status=document.querySelector("#contact-status");
 const widget=document.querySelector("#security-widget");
 let endpoint, widgetID, challenge="", pending=false, previous="", submissionID="";
 const show=(text,state="")=>{status.textContent=text;status.dataset.state=state;};
 const refresh=()=>{submit.disabled=pending||!challenge;submit.textContent=pending?"Sending message":"Send Message";};
 function reset(){challenge="";refresh();if(window.turnstile&&widgetID!==undefined)window.turnstile.reset(widgetID);}
 async function setup(){
  try{
   const config=await fetch("admin/config.yml",{cache:"no-store"});
   if(!config.ok)throw new Error();
   endpoint=new URL((await config.json()).backend.base_url);
   if(endpoint.protocol!=="https:"||endpoint.href.includes("YOUR-WORKER"))throw new Error();
   const response=await fetch(new URL("/api/config",endpoint),{cache:"no-store",credentials:"omit",signal:AbortSignal.timeout(10000)});
   const data=await response.json();
   if(!response.ok||!data.enabled||!data.siteKey)throw new Error();
   const script=document.createElement("script");
   script.src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";
   script.async=true;script.defer=true;
   script.onload=()=>{
    const render=()=>{
    try{
     widgetID=window.turnstile.render(widget,{
      sitekey:data.siteKey,action:"portfolio-contact",size:"flexible",theme:"auto",
      callback:value=>{challenge=value;show("Security verification complete.");refresh();},
      "expired-callback":()=>{challenge="";show("Verification expired. Please complete it again.");refresh();},
      "error-callback":()=>{challenge="";show("Security verification could not load. Refresh or use the email link.","error");refresh();}
     });
     show("Complete the security verification to send your message.");
    }catch{show("Verification could not load. Use the direct email link.","error");}
    };
    render();
   };
   script.onerror=()=>show("Verification could not load. Use the direct email link.","error");
   document.head.append(script);
  }catch{show("Online contact service is not available yet. Use the direct email link to contact me.","error");}
 }
 form.addEventListener("submit",async e=>{
  e.preventDefault();
  if(pending||!challenge||!endpoint||!form.reportValidity())return;
  const fields={name:form.elements.name.value.trim(),email:form.elements.email.value.trim(),message:form.elements.message.value.trim()};
  const signature=JSON.stringify(fields);
  if(previous!==signature){previous=signature;submissionID=crypto.randomUUID();}
  pending=true;refresh();show("Saving your message and sending an email notification");
  try{
   const response=await fetch(new URL("/api/contact",endpoint),{
    method:"POST",headers:{"Content-Type":"application/json"},credentials:"omit",cache:"no-store",
    body:JSON.stringify({...fields,id:submissionID,challenge}),signal:AbortSignal.timeout(25000)
   });
   const data=await response.json();
   if(!response.ok||data.saved!==true)throw new Error(data.error||"Message could not be submitted. Please try again.");
   form.reset();

show("Your message has been received. Thank you!", "success");

// Track only a successfully saved enquiry.
try {
  const consent =
    localStorage.getItem("codesbyabhay-analytics-consent");

  if (
    consent === "granted" &&
    Array.isArray(window.dataLayer) &&
    window["ga-disable-G-CGZ0MH2H32"] !== true
  ) {
    await new Promise((resolve) => {
      const timeout = setTimeout(resolve, 1000);

      window.dataLayer.push({
        event: "portfolio_contact_success",

        eventCallback: () => {
          clearTimeout(timeout);
          resolve();
        },

        eventTimeout: 800
      });
    });
  }
} catch {
  // Analytics must never interrupt the contact form.
}

alert(
  "Thank you! Your message has been received. I'll get back to you as soon as possible."
);

location.replace("index.html");
  }catch(err){
   show(err.name==="TimeoutError"?"The request timed out. Try again with the same details; your message will not be duplicated.":err.message||"Unable to submit. Please try again.","error");
   pending=false;reset();
  }
 });
 setup();
})();

