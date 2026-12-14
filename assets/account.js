import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const supabase = createClient(
  "https://olgbojkqoxrnysucmkpk.supabase.co",
  "sb_publishable_yDeebvee8SWJtDFRcaPicw_zhnR9McV",
  { auth: { autoRefreshToken: true, persistSession: true, detectSessionInUrl: true } }
);
const $ = (s) => document.querySelector(s);
const modal = $("#account-modal"), status = $("#account-status");
const authView = $("#account-auth"), userView = $("#account-user");
const loginForm = $("#account-login-form"), signupForm = $("#account-signup-form"), panForm = $("#pan-save-form");
const cardsList = $("#saved-pan-list");
const googleButton = $("#google-signin");
let session = null;
let kfintechIssues = [];
let encryptionSelfTestPassed = false;
function notice(text, error=false) { status.textContent=text; status.dataset.state=error?"error":"success"; status.hidden=!text; }
function busy(form, value) { const b=form.querySelector('[type="submit"]'); b.disabled=value; b.textContent=value?"Please wait…":b.dataset.label; }
for (const form of [loginForm,signupForm,panForm]) form.querySelector('[type="submit"]').dataset.label=form.querySelector('[type="submit"]').textContent;
async function vault(body) {
 const {data,error}=await supabase.functions.invoke("pan-vault",{body});
 if(error) throw new Error(error.message||"Secure PAN service unavailable.");
 if(data?.error) throw new Error(data.error);
 return data;
}
function renderCards(cards) {
 cardsList.replaceChildren();
 if(!cards.length){const p=document.createElement("p");p.className="pan-empty";p.textContent="No PAN cards saved yet.";cardsList.append(p);return;}
 for(const card of cards){
  const item=document.createElement("div");item.className="pan-card-row";
  const copy=document.createElement("div"),label=document.createElement("strong"),masked=document.createElement("span");
  label.textContent=card.label;masked.textContent="••••••"+card.pan_last4;copy.append(label,masked);
  const remove=document.createElement("button");remove.type="button";remove.className="pan-remove";remove.textContent="Remove";
  remove.addEventListener("click",async()=>{if(!confirm("Remove this PAN from your account?"))return;remove.disabled=true;try{await vault({action:"delete",id:card.id});await loadCards();notice("PAN card removed.");}catch(e){notice(e.message,true);remove.disabled=false;}});
  item.append(copy,remove);cardsList.append(item);
 }
}
async function loadCards(){if(!session)return;cardsList.textContent="Loading your private PAN cards…";try{const data=await vault({action:"list"});renderCards(data.cards||[]);if(!encryptionSelfTestPassed){const test=await vault({action:"self-test"});if(test?.self_test!=="passed"||test?.stored!==false)throw new Error("Encryption self-test did not return the expected result.");encryptionSelfTestPassed=true;notice("Security check passed. Encryption keys are working; no PAN was saved.");}}catch(e){cardsList.textContent=cardsList.textContent==="Loading your private PAN cards…"?"":cardsList.textContent;notice("Security check: "+e.message,true);}}
function updateAllotmentButton(){
 const button=$("#allotment-check"),ipo=$("#allotment-ipo");
 if(button)button.disabled=!session||!ipo?.value;
}
async function loadKfintechIssues(){
 const select=$("#allotment-ipo"); if(!select||!session)return;
 select.disabled=true;select.replaceChildren();const loading=document.createElement("option");loading.textContent="Loading KFintech IPO list…";select.append(loading);
 try{
  const data=await vault({action:"kfintech-list"});
  kfintechIssues=data.issues||[];
  select.replaceChildren();
  const first=document.createElement("option");first.value="";first.textContent=kfintechIssues.length?"Choose an IPO":"No KFintech IPOs currently listed";select.append(first);
  for(const issue of kfintechIssues){const o=document.createElement("option");o.value=issue.name;o.textContent=issue.name;select.append(o);}
  select.disabled=!kfintechIssues.length;updateAllotmentButton();
 }catch(e){select.replaceChildren();const o=document.createElement("option");o.value="";o.textContent="Could not load IPO list — retry";select.append(o);select.disabled=false;notice("KFintech IPO list: "+e.message,true);}
}
async function sync(next){
 session=next;const signed=!!next?.user;
 $("#account-trigger").textContent=signed?"My account":"Sign in";
 authView.hidden=signed;userView.hidden=!signed;
 if(signed){$("#account-email").textContent=next.user.email||"Signed in";await loadCards();await loadKfintechIssues();}
 else{cardsList.replaceChildren();const el=$("#allotment-ipo");if(el){el.replaceChildren();const o=document.createElement("option");o.value="";o.textContent="Sign in to load IPOs";el.append(o);el.disabled=true;}updateAllotmentButton();}
}
$("#account-trigger").addEventListener("click",async()=>{modal.hidden=false;document.body.classList.add("account-open");const {data}=await supabase.auth.getSession();await sync(data.session);});
function close(){modal.hidden=true;document.body.classList.remove("account-open");notice("");}
$("#account-close").addEventListener("click",close);
modal.addEventListener("click",e=>{if(e.target===modal)close();});
document.addEventListener("keydown",e=>{if(e.key==="Escape"&&!modal.hidden)close();});
$("#auth-mode-login").addEventListener("click",()=>{loginForm.hidden=false;signupForm.hidden=true;$("#auth-mode-login").classList.add("active");$("#auth-mode-signup").classList.remove("active");notice("");});
$("#auth-mode-signup").addEventListener("click",()=>{loginForm.hidden=true;signupForm.hidden=false;$("#auth-mode-signup").classList.add("active");$("#auth-mode-login").classList.remove("active");notice("");});
googleButton.addEventListener("click",async()=>{googleButton.disabled=true;notice("");try{const {error}=await supabase.auth.signInWithOAuth({provider:"google",options:{redirectTo:"https://hardikladola.github.io/ipo/"}});if(error)throw error;}catch(err){notice(err.message||"Google sign-in could not start.",true);googleButton.disabled=false;}});
loginForm.addEventListener("submit",async e=>{e.preventDefault();busy(loginForm,true);notice("");try{const {error}=await supabase.auth.signInWithPassword({email:$("#login-email").value.trim(),password:$("#login-password").value});if(error)throw error;const {data}=await supabase.auth.getSession();await sync(data.session);notice("Signed in successfully.");}catch(err){notice(err.message||"Sign-in failed.",true);}finally{busy(loginForm,false);}});
signupForm.addEventListener("submit",async e=>{e.preventDefault();busy(signupForm,true);notice("");try{const {error}=await supabase.auth.signUp({email:$("#signup-email").value.trim(),password:$("#signup-password").value,options:{emailRedirectTo:"https://hardikladola.github.io/ipo/"}});if(error)throw error;loginForm.hidden=false;signupForm.hidden=true;notice("Registration started. Check your email to confirm your account.");}catch(err){notice(err.message||"Registration failed.",true);}finally{busy(signupForm,false);}});
$("#account-reset").addEventListener("click",async()=>{const email=$("#login-email").value.trim();if(!email)return notice("Enter your email address first.",true);try{const {error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:"https://hardikladola.github.io/ipo/"});if(error)throw error;notice("Password reset email requested.");}catch(e){notice(e.message,true);}});
panForm.addEventListener("submit",async e=>{e.preventDefault();if(!session)return notice("Please sign in first.",true);busy(panForm,true);notice("");try{await vault({action:"add",label:$("#pan-label").value.trim(),pan:$("#pan-number").value,ownerConsent:$("#pan-owner-consent").checked});panForm.reset();await loadCards();notice("PAN encrypted and saved to your account.");}catch(err){notice(err.message||"Could not save PAN.",true);}finally{busy(panForm,false);}});
$("#account-signout").addEventListener("click",async()=>{const {error}=await supabase.auth.signOut();if(error)return notice(error.message,true);await sync(null);notice("Signed out.");});

$("#allotment-ipo").addEventListener("change",updateAllotmentButton);
$("#allotment-check").addEventListener("click",()=>{
 const ipoName=$("#allotment-ipo").value;
 if(!session){notice("Please sign in first.",true);return;}
 if(!ipoName)return;
 const result=$("#allotment-result");
 result.dataset.state="success";
 result.textContent="Opening KFintech for "+ipoName+". Select the IPO, choose PAN, complete the CAPTCHA and submit on the official site.";
 result.hidden=false;
 window.open("https://ipostatus.kfintech.com/","_blank","noopener,noreferrer");
});
supabase.auth.onAuthStateChange((_event,next)=>{queueMicrotask(()=>sync(next));});
const {data:initial}=await supabase.auth.getSession();await sync(initial.session);
