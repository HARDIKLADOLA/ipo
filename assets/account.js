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
let registrarIssues = [];
let ipoFeedNames = [];
let officialDocumentResults = {};
let savedPanCards = [];
let encryptionSelfTestPassed = false;
function notice(text, error=false) { status.textContent=text; status.dataset.state=error?"error":"success"; status.hidden=!text; }
function busy(form, value) { const b=form.querySelector('[type="submit"]'); b.disabled=value; b.textContent=value?"Please wait…":b.dataset.label; }
for (const form of [loginForm,signupForm,panForm]) form.querySelector('[type="submit"]').dataset.label=form.querySelector('[type="submit"]').textContent;
async function vault(body) {
 const {data,error}=await supabase.functions.invoke("pan-vault",{body});
 if(error){
  let detail="";
  try{
   const response=error.context;
   if(response&&typeof response.clone==="function"){
    const payload=await response.clone().json();
    detail=payload?.error||payload?.message||payload?.msg||"";
   }
  }catch{}
  throw new Error(detail||error.message||"Secure PAN service unavailable.");
 }
 if(data?.error) throw new Error(data.error);
 return data;
}
function renderCards(cards) {
 savedPanCards = cards || [];
 cardsList.replaceChildren();
 const panSelect=$("#allotment-pan");
 if(panSelect){panSelect.replaceChildren();const first=document.createElement("option");first.value="";first.textContent=cards.length?"Choose a saved PAN":"No saved PAN cards";panSelect.append(first);for(const card of cards){const option=document.createElement("option");option.value=card.id;option.textContent=card.label+" · ••••"+card.pan_last4;panSelect.append(option);}panSelect.disabled=!cards.length;}
 if(!cards.length){const p=document.createElement("p");p.className="pan-empty";p.textContent="No PAN cards saved yet.";cardsList.append(p);updateAllotmentButton();return;}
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
const officialRegistrarOverrides=[{names:["Jio Platforms","Jio Platforms Limited","JIO PLATFORMS LIMITED","JPL"],registrar:"KFintech",source:"NSE official issue information",url:"https://www.nseindia.in/market-data/issue-information?series=EQ&symbol=JPL&type=Active+Issues"}];
function verifiedRegistrarOverride(name){const target=normalizeIpoName(name);return officialRegistrarOverrides.find(item=>item.names.some(alias=>normalizeIpoName(alias)===target))||null;}
function normalizeIpoName(value){
 return String(value||"").toLowerCase()
  .replace(/\b(?:ipo|limited|ltd|public|private|pvt|company|co)\b/g," ")
  .replace(/[^a-z0-9]/g,"");
}
function registrarAction(registrar){
  const key=String(registrar||"").toLowerCase().replace(/[^a-z]/g,"");
  if(key==="kfintech"||key.includes("kfin"))return "check-kfintech";
  if(key==="mufgintime"||key.includes("linkintime"))return "check-mufg";
  if(key.includes("bigshare"))return "check-bigshare";
  if(key.includes("skyline"))return "check-skyline";
  if(key.includes("purva"))return "check-purva";
  if(key.includes("maashitla"))return "check-maashitla";
  return null;
}
const registrarDirectory=[
 ["KFintech","https://ipostatus.kfintech.com/"],
 ["MUFG Intime","https://in.mpms.mufg.com/Initial_Offer/public-issues.html"],
 ["Bigshare","https://ipo.bigshareonline.com/IPO_Status.html"],
 ["Skyline","https://www.skylinerta.com/ipo.php"],
 ["Purva Sharegistry","https://www.purvashare.com/investor-service/ipo-query"],
 ["Maashitla","https://maashitla.com/allotment-status/public-issues"],
 ["Cameo","https://ipostatus3.cameoindia.com/"],
 ["MAS Services","https://www.masserv.com/"],
 ["Integrated Registry","https://ipostatus.integratedregistry.in/IPOlink_v2.aspx"],
 ["Mudra RTA","https://www.mudrarta.com/ipo.php"],
 ["Alankit","https://ipo.alankit.com/"],
 ["Abhipra Capital","https://www.abhipra.com/services/rta-services/running-ipo"],
 ["Accurate Securities","https://www.bseindia.com/investors/appli_check.aspx"],
 ["Ankit Consultancy","https://www.bseindia.com/investors/appli_check.aspx"],
 ["NSDL Database Management","https://www.bseindia.com/investors/appli_check.aspx"],
 ["Satellite Corporate Services","https://www.bseindia.com/investors/appli_check.aspx"],
 ["Beetal Financial","https://www.bseindia.com/investors/appli_check.aspx"],
 ["BSE Exchange","https://www.bseindia.com/investors/appli_check.aspx"],
 ["NSE Exchange","https://www.nseindia.com/invest/check-trades-bids-verify"]
];
function registrarPortal(registrar){
 const key=String(registrar||"").toLowerCase().replace(/[^a-z]/g,"");
 const found=registrarDirectory.find(([name])=>name.toLowerCase().replace(/[^a-z]/g,"")===key||key.includes(name.toLowerCase().replace(/[^a-z]/g,""))||name.toLowerCase().replace(/[^a-z]/g,"").includes(key));
 return found?.[1]||"";
}
function appendRegistrarFallbackLinks(container){
 const wrap=document.createElement("div");wrap.className="ipo-registrar-fallback";
 const label=document.createElement("p");label.textContent="Registrar and exchange status portals. Use the registrar named in the IPO offer document:";wrap.append(label);
 for(const [name,url] of registrarDirectory){const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener";a.textContent=name;wrap.append(a);}
 const note=document.createElement("small");note.textContent="Some smaller registrars do not expose a public automated lookup. For those issues, the exchange portal or registrar contact details in the offer document are the fallback. IPO Radar will not bypass CAPTCHA or report an unverified result as final.";wrap.append(note);
 container.append(wrap);
}
function findRegistrarIssue(name){
 const target=normalizeIpoName(name);
 if(!target)return null;
 const exact=registrarIssues.filter(x=>normalizeIpoName(x.name)===target);
 if(exact.length===1)return exact[0];
 if(exact.length>1)return null;
 const close=registrarIssues.filter(x=>{
  const candidate=normalizeIpoName(x.name);
  return candidate.length>=6&&target.length>=6&&(candidate.includes(target)||target.includes(candidate));
 });
 return close.length===1?close[0]:null;
}
function updateAllotmentButton(){
 const button=$("#allotment-check"),ipo=$("#allotment-ipo"),pan=$("#allotment-pan");
 if(button)button.disabled=!session||!ipo?.value||!pan?.value;
}
let registrarLoadPromise=null;
async function loadRegistrarDirectory(){
 if(!registrarLoadPromise){
  registrarLoadPromise=(async()=>{
   const {data,error}=await supabase.functions.invoke("pan-vault",{body:{action:"registrar-list"}});
   if(error)throw new Error(error.message||"Registrar directory unavailable.");
   if(data?.error)throw new Error(data.error);
   registrarIssues=Array.isArray(data?.issues)?data.issues:[];
   window.dispatchEvent(new CustomEvent("ipo-registrars-updated",{detail:{issues:registrarIssues,sources:data?.sources||{},loaded:true}}));
   return data;
  })();
 }
 return registrarLoadPromise;
}
function registrarForFeedIpo(name){
 const target=normalizeIpoName(name);
 const override=verifiedRegistrarOverride(name);
 if(override)return {name:override.registrar,confidence:override.source,verified:true};
 const doc=Object.entries(officialDocumentResults).find(([company,result])=>normalizeIpoName(company)===target)?.[1];
 if(doc?.status==="verified"&&doc.registrar)return {name:doc.registrar,confidence:"Official document",verified:true};
 if(doc?.status==="ambiguous")return {name:"Needs review",confidence:"Conflicting document evidence",verified:false};
 const match=findRegistrarIssue(name);
 if(match?.registrar)return {name:match.registrar,confidence:"Live registrar catalogue",verified:false};
 return {name:"Not identified",confidence:doc?.status==="not_found"?"Not announced in available SEBI filings":"Awaiting official evidence",verified:false};
}
function refreshAllotmentIpoOptions(){
 const select=$("#allotment-ipo");if(!select||!session)return;
 const names=[...new Set([...ipoFeedNames,...registrarIssues.map(x=>x.name)].filter(Boolean))];
 const previous=select.value;
 select.replaceChildren();
 const first=document.createElement("option");first.value="";first.textContent=names.length?"Choose an IPO":"No IPO records available";select.append(first);
 const groups=[
  ["Verified by official exchange / offer document",[]],
  ["Matched in registrar catalogue",[]],
  ["Registrar not confirmed",[]]
 ];
 for(const name of names){
  const detected=registrarForFeedIpo(name);
  const option=document.createElement("option");
  option.value=detected.name+"::"+name;
  option.textContent=name+" · "+detected.name;
  option.dataset.evidence=detected.confidence;
  if(detected.verified)groups[0][1].push(option);
  else if(detected.name!=="Not identified"&&detected.name!=="Needs review")groups[1][1].push(option);
  else groups[2][1].push(option);
 }
 for(const [label,options] of groups){
  if(!options.length)continue;
  const group=document.createElement("optgroup");group.label=label;
  options.sort((a,b)=>a.textContent.localeCompare(b.textContent));
  options.forEach(option=>group.append(option));select.append(group);
 }
 if(previous&&[...select.options].some(option=>option.value===previous))select.value=previous;
 select.disabled=!names.length;updateAllotmentButton();
}
async function loadOfficialDocumentRegistrars(names){
 const unique=[...new Set((names||[]).map(x=>String(x||"").trim()).filter(Boolean))].slice(0,200);
 if(!unique.length)return;
 ipoFeedNames=unique;
 try{
  const {data,error}=await supabase.functions.invoke("pan-vault",{body:{action:"official-document-registrars",names:unique}});
  if(error)throw new Error(error.message||"SEBI offer-document lookup unavailable.");
  if(data?.error)throw new Error(data.error);
  officialDocumentResults=data?.documents||{};
  window.dispatchEvent(new CustomEvent("ipo-offer-documents-updated",{detail:{documents:officialDocumentResults,loaded:true,source:"SEBI"}}));
 }catch(error){
  officialDocumentResults={};
  window.dispatchEvent(new CustomEvent("ipo-offer-documents-updated",{detail:{documents:{},loaded:false,error:error.message||"SEBI document lookup unavailable."}}));
 }
 refreshAllotmentIpoOptions();
}
window.addEventListener("ipo-data-loaded",event=>{
 ipoFeedNames=[...new Set((event.detail?.names||[]).map(x=>String(x||"").trim()).filter(Boolean))];
 loadOfficialDocumentRegistrars(ipoFeedNames);
});
window.addEventListener("ipo-registrars-updated",()=>refreshAllotmentIpoOptions());

async function loadKfintechIssues(){
 const select=$("#allotment-ipo"); if(!select||!session)return;
 select.disabled=true;select.replaceChildren();const loading=document.createElement("option");loading.textContent="Loading IPO directory…";select.append(loading);
 try{
  await loadRegistrarDirectory();
  refreshAllotmentIpoOptions();
 }catch(e){refreshAllotmentIpoOptions();if(!select.options.length){select.replaceChildren();const o=document.createElement("option");o.value="";o.textContent="Registrar directory unavailable — IPOs shown as unconfirmed";select.append(o);}select.disabled=!select.options.length;notice("Registrar directory: "+e.message,true);}
}
let syncRevision=0;
async function sync(next){
 const revision=++syncRevision;
 session=next;const signed=!!next?.user;
 $("#account-trigger").textContent=signed?"My account":"Sign in";
 authView.hidden=signed;userView.hidden=!signed;
 if(signed){
  $("#account-email").textContent=next.user.email||"Signed in";
  const pan=$("#allotment-pan"),ipo=$("#allotment-ipo");
  if(pan){pan.replaceChildren();const p=document.createElement("option");p.value="";p.textContent="Loading saved PANs…";pan.append(p);pan.disabled=true;}
  if(ipo){ipo.replaceChildren();const p=document.createElement("option");p.value="";p.textContent="Loading supported IPOs…";ipo.append(p);ipo.disabled=true;}
  updateAllotmentButton();
  await loadCards();
  if(revision!==syncRevision)return;
  await loadKfintechIssues();
  if(revision!==syncRevision)return;
 }else{
  cardsList.replaceChildren();
  const el=$("#allotment-ipo");if(el){el.replaceChildren();const o=document.createElement("option");o.value="";o.textContent="Sign in to load IPOs";el.append(o);el.disabled=true;}
  const pan=$("#allotment-pan");if(pan){pan.replaceChildren();const p=document.createElement("option");p.value="";p.textContent="Sign in to load saved PANs";pan.append(p);pan.disabled=true;}
  updateAllotmentButton();
 }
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
$("#allotment-pan").addEventListener("change",updateAllotmentButton);
$("#allotment-check").addEventListener("click",async()=>{
 const ipoName=$("#allotment-ipo").value,panCardId=$("#allotment-pan").value,button=$("#allotment-check"),result=$("#allotment-result");
 if(!session){notice("Please sign in first.",true);return;}
 if(!ipoName||!panCardId)return;
 const [registrar,selectedIpo]=ipoName.split("::");
 if(!registrar||!selectedIpo)return;
 const action=registrarAction(registrar);
 if(!action){result.replaceChildren();result.dataset.state="warning";const message=document.createElement("div");message.textContent=registrar==="Not identified"||registrar==="Needs review"?"The registrar is not confirmed from available official sources yet. No PAN lookup was attempted and no result was assumed. Check the IPO offer document or use the official registrar directory below.":registrar+" currently requires manual verification (for example, CAPTCHA). IPO Radar will not bypass it or send your PAN automatically.";result.append(message);const url=registrarPortal(registrar);if(url){const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener";a.textContent="Open official "+registrar+" portal";result.append(a);}appendRegistrarFallbackLinks(result);result.hidden=false;return;}
 if(!confirm("Send the selected saved PAN to "+registrar+" now to check "+selectedIpo+"? This will only check this selected PAN and IPO."))return;
 button.disabled=true;button.textContent="Checking securely…";result.hidden=true;
 try{
  const data=await vault({action,panCardId,ipoName:selectedIpo});
  result.dataset.state=data.status==="allotted"?"success":data.status==="not_allotted"?"warning":data.status==="lookup_failed"?"error":"success";
  const statusText={allotted:"SHARES ALLOTTED",not_allotted:"NOT ALLOTTED",not_applied:"NO APPLICATION FOUND",lookup_failed:"COULD NOT VERIFY"}[data.status]||"STATUS UNAVAILABLE";
  result.replaceChildren();
  const heading=document.createElement("strong");heading.textContent=statusText;
  const detail=document.createElement("div");detail.textContent=data.message||"Registrar returned a result.";
  const meta=document.createElement("small");meta.className="allotment-meta";meta.textContent=(data.ipo||selectedIpo)+" · "+(data.registrar||registrar)+" · PAN ending "+(data.pan_last4||"••••")+" · "+new Date(data.checked_at||Date.now()).toLocaleString("en-IN");
  result.append(heading,detail,meta);
  const details=Array.isArray(data.application_details)?data.application_details:[];
  for(const application of details){
   const section=document.createElement("section");section.className="application-detail";
   const title=document.createElement("h4");title.textContent="Application Details"+(application.category?" - "+application.category:"");section.append(title);
   const table=document.createElement("table");table.className="application-detail-table";
   const rows=[
    ["Sole / 1st Applicant",application.applicant_name],
    ["Securities applied",application.securities_applied],
    ["Cut off Price",application.cutoff_price],
    ["Securities Allotted",application.securities_allotted],
    ["Amount Adjusted",application.amount_adjusted]
   ];
   const raw=application.all_fields&&typeof application.all_fields==="object"?application.all_fields:{};
   for(const [key,value] of Object.entries(raw)){
    const normalized=key.toLowerCase().replace(/[^a-z0-9]/g,"");
    if(/^(category|applicationcategory|bidcategory|applicantname|soleapplicant|firstapplicant|nameofapplicant|securitiesapplied|sharesapplied|appliedshares|noofsharesapplied|quantityapplied|bidquantity|cutoffprice|cutoff|bidprice|offerprice|securitiesallotted|sharesallotted|allottedshares|alloteds?hares|noofsharesallotted|amountadjusted|adjustedamount|amountblocked|amountdebited)$/.test(normalized))continue;
    const label=key.replace(/[_-]+/g," ").replace(/([a-z])([A-Z])/g,"$1 $2").replace(/\\b\\w/g,c=>c.toUpperCase());
    rows.push([label,value]);
   }
   for(const [label,value] of rows){if(value===null||value===undefined||value==="")continue;const tr=document.createElement("tr");const th=document.createElement("th");th.textContent=label;const td=document.createElement("td");td.textContent=String(value);tr.append(th,td);table.append(tr);}
   if(table.rows.length)section.append(table);
   result.append(section);
  }
  if(!details.length&&data.shares_allotted!==null&&data.shares_allotted!==undefined){const shares=document.createElement("div");shares.textContent="Shares allotted: "+data.shares_allotted;result.append(shares);}
  result.hidden=false;
 }catch(e){result.dataset.state="error";result.textContent=e.message||"Allotment check failed. Try again later.";result.hidden=false;}
 finally{button.textContent="Check allotment";updateAllotmentButton();}
});

function wait(ms){return new Promise(resolve=>setTimeout(resolve,ms));}
function appendAllotmentResult(container,data,panCard){
 const item=document.createElement("section");item.className="ipo-pan-result";
 const heading=document.createElement("strong");
 heading.textContent=({allotted:"SHARES ALLOTTED",not_allotted:"NOT ALLOTTED",not_applied:"NO APPLICATION FOUND",lookup_failed:"COULD NOT VERIFY"}[data.status]||"STATUS UNAVAILABLE");
 item.dataset.state=data.status==="allotted"?"success":data.status==="not_allotted"?"warning":data.status==="lookup_failed"?"error":"neutral";
 const meta=document.createElement("small");meta.textContent=(panCard.label||"Saved PAN")+" · PAN ending "+(data.pan_last4||panCard.pan_last4||"••••");
 const message=document.createElement("p");message.textContent=data.message||"Registrar returned a result.";
 item.append(heading,meta,message);
 const details=Array.isArray(data.application_details)?data.application_details:[];
 for(const app of details){
  const title=document.createElement("h5");title.textContent="Application Details"+(app.category?" — "+app.category:"");item.append(title);
  const table=document.createElement("table");table.className="application-detail-table";
  const fields=[["Sole / 1st Applicant",app.applicant_name],["Securities applied",app.securities_applied],["Cut off Price",app.cutoff_price],["Securities Allotted",app.securities_allotted],["Amount Adjusted",app.amount_adjusted]];
  for(const [label,value] of fields){if(value===null||value===undefined||value==="")continue;const tr=document.createElement("tr"),th=document.createElement("th"),td=document.createElement("td");th.textContent=label;td.textContent=String(value);tr.append(th,td);table.append(tr);}
  const raw=app.all_fields&&typeof app.all_fields==="object"?app.all_fields:{};
  for(const [key,value] of Object.entries(raw)){
   if(value===null||value===undefined||value==="")continue;
   const normalized=key.toLowerCase().replace(/[^a-z0-9]/g,"");
   if(/^(category|applicationcategory|bidcategory|applicantname|soleapplicant|firstapplicant|nameofapplicant|securitiesapplied|sharesapplied|appliedshares|noofsharesapplied|quantityapplied|bidquantity|cutoffprice|cutoff|bidprice|offerprice|securitiesallotted|sharesallotted|allottedshares|alloteds?hares|noofsharesallotted|amountadjusted|adjustedamount|amountblocked|amountdebited)$/.test(normalized))continue;
   const tr=document.createElement("tr"),th=document.createElement("th"),td=document.createElement("td");
   th.textContent=key.replace(/[_-]+/g," ").replace(/([a-z])([A-Z])/g,"$1 $2");td.textContent=String(value);tr.append(th,td);table.append(tr);
  }
  if(table.rows.length)item.append(table);
 }
 if(!details.length&&data.shares_allotted!==null&&data.shares_allotted!==undefined){const p=document.createElement("p");p.textContent="Shares allotted: "+data.shares_allotted;item.append(p);}
 container.append(item);
}
document.addEventListener("click",async event=>{
 const button=event.target.closest(".ipo-allotment-check");
 if(!button)return;
 event.preventDefault();event.stopPropagation();
 const card=button.closest(".compact-ipo"),panel=card?.querySelector(".ipo-allotment-results");
 if(!panel)return;
 const showPanelMessage=(message,state="error")=>{
  panel.replaceChildren();panel.hidden=false;
  const p=document.createElement("p");p.className="ipo-check-progress";p.dataset.state=state;p.textContent=message;panel.append(p);
 };
 if(!session){
  showPanelMessage("Sign in first, then save PAN cards with owner permission to run this check.");
  modal.hidden=false;document.body.classList.add("account-open");
  notice("Please sign in to check allotment using your saved PAN cards.",true);
  return;
 }
 const ipoName=button.dataset.ipoName||"";
 const issue=findRegistrarIssue(ipoName);
 if(!issue){
  const documentRegistrar=button.dataset.registrar||"";
  if(documentRegistrar){
   showPanelMessage((button.dataset.registrarDocument==="true"?"The official offer document identifies ":"The available registrar evidence identifies ")+documentRegistrar+", but its live issue ID is not available in the registrar catalogue yet. No automatic lookup was attempted and no result was assumed.");
   const url=registrarPortal(documentRegistrar);
   if(url){const link=document.createElement("a");link.href=url;link.target="_blank";link.rel="noopener";link.textContent="Open official "+documentRegistrar+" portal";panel.append(link);}
   appendRegistrarFallbackLinks(panel);
  }else{
   showPanelMessage("This IPO is not currently present in the live registrar catalogues, and no reliable registrar match was found in its offer document. No result was assumed.");
   appendRegistrarFallbackLinks(panel);
  }
  return;
 }
 const action=registrarAction(issue.registrar);
 if(!action){
  panel.replaceChildren();panel.hidden=false;
  const p=document.createElement("p");p.className="ipo-check-progress";p.textContent=issue.registrar+" is identified for this IPO, but its portal requires manual verification. IPO Radar will not bypass CAPTCHA or guess the result.";panel.append(p);
  const url=registrarPortal(issue.registrar);
  if(url){const a=document.createElement("a");a.href=url;a.target="_blank";a.rel="noopener";a.textContent="Open official "+issue.registrar+" allotment portal";panel.append(a);}
  return;
 }
 const eligible=savedPanCards.filter(card=>card.owner_consent===true);
 if(!eligible.length){
  showPanelMessage("No saved PAN card with recorded owner permission is available. Add the PAN cards in My account.");
  modal.hidden=false;document.body.classList.add("account-open");
  notice("Save a PAN card with owner permission before checking allotment.",true);
  return;
 }
 if(!confirm("Check "+issue.name+" against all "+eligible.length+" saved PAN card(s) with recorded owner permission? Each saved PAN will be sent securely to "+issue.registrar+" for this IPO only."))return;
 panel.replaceChildren();panel.hidden=false;button.disabled=true;
 const original=button.textContent;let failed=0,verifiedResults=0;
 button.textContent="Checking 0/"+eligible.length+"…";
 try{
  for(let i=0;i<eligible.length;i++){
   const saved=eligible[i];
   const progress=document.createElement("p");progress.className="ipo-check-progress";progress.textContent="Checking "+(i+1)+" of "+eligible.length+" · "+saved.label+"…";panel.append(progress);
   if(i>0)await wait(5200);
   try{
    const data=await vault({action,panCardId:saved.id,ipoName:issue.name});
    progress.remove();appendAllotmentResult(panel,data,saved);
    if(data.status==="lookup_failed")failed++;else verifiedResults++;
   }catch(error){failed++;progress.textContent=saved.label+" · Could not verify: "+(error.message||"Registrar lookup failed.");}
   button.textContent="Checking "+(i+1)+"/"+eligible.length+"…";
  }
  const done=document.createElement("p");done.className="ipo-check-complete";
  done.textContent="Finished checking "+eligible.length+" saved PAN card(s): "+verifiedResults+" verified result(s), "+failed+" could not be verified.";
  panel.append(done);
 }finally{button.disabled=false;button.textContent=original;}
});

loadRegistrarDirectory().catch(error=>{window.dispatchEvent(new CustomEvent("ipo-registrars-updated",{detail:{issues:[],sources:{},loaded:false,error:error.message}}));});
supabase.auth.onAuthStateChange((_event,next)=>{queueMicrotask(()=>sync(next));});
const {data:initial}=await supabase.auth.getSession();await sync(initial.session);window.dispatchEvent(new CustomEvent("ipo-account-ready"));
