import { createClient } from "npm:@supabase/supabase-js@2";

const headers = {
  "Access-Control-Allow-Origin": "https://hardikladola.github.io",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...headers, "Content-Type": "application/json", "Cache-Control": "no-store" } });

function keyFromEnv(name: string): Uint8Array {
  const raw = Deno.env.get(name);
  if (!raw) throw new Error("Missing server configuration");
  const bytes = Uint8Array.from(atob(raw), c => c.charCodeAt(0));
  if (bytes.length !== 32) throw new Error("Invalid server configuration");
  return bytes;
}
function b64(bytes: Uint8Array) {
  let s = ""; for (const b of bytes) s += String.fromCharCode(b); return btoa(s);
}
async function hmac(pan: string, bytes: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", bytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(new Uint8Array(await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(pan))));
}
async function encrypt(pan: string, bytes: Uint8Array) {
  const k = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, k, new TextEncoder().encode(pan)));
  const out = new Uint8Array(iv.length + cipher.length); out.set(iv); out.set(cipher, iv.length); return b64(out);
}


async function decrypt(value: string, bytes: Uint8Array) {
  const packed = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  if (packed.length <= 12) throw new Error("Invalid encrypted test value");
  const iv = packed.slice(0, 12);
  const cipher = packed.slice(12);
  const k = await crypto.subtle.importKey("raw", bytes, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, k, cipher);
  return new TextDecoder().decode(plain);
}



function decodeXml(s: string): string {
 return s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g,"$1").replace(/&amp;/g,"&").replace(/&lt;/g,"<").replace(/&gt;/g,">").replace(/&quot;/g,'"').replace(/&apos;/g,"'").trim();
}
function parseMufgRows(xml: string): Record<string,string>[] {
 const rows: Record<string,string>[]=[];
 for(const match of xml.matchAll(/<Table(?:\s[^>]*)?>([\s\S]*?)<\/Table>/gi)){
  const row: Record<string,string>={};
  for(const field of match[1].matchAll(/<([A-Za-z_][\w.-]*)(?:\s[^>]*)?>([\s\S]*?)<\/\1>/g)){
   row[field[1].split(":").pop()!.toLowerCase()]=decodeXml(field[2].replace(/<[^>]+>/g,""));
  }
  if(Object.keys(row).length)rows.push(row);
 }
 return rows;
}

function normalizeIpoName(value: unknown): string {
 return String(value||"").toLowerCase()
  .replace(/\b(?:ipo|limited|ltd|public|private|pvt|company|co)\b/g," ")
  .replace(/[^a-z0-9]/g,"");
}
function findIssueByName(catalogue: any[], name: string) {
 const target=normalizeIpoName(name);
 if(!target)return null;
 const exact=catalogue.filter((x:any)=>normalizeIpoName(x.name)===target);
 if(exact.length===1)return exact[0];
 if(exact.length>1)return null;
 // Accept a unique contained-name match for registrar suffix/prefix variations.
 const close=catalogue.filter((x:any)=>{
  const candidate=normalizeIpoName(x.name);
  return candidate.length>=6&&target.length>=6&&(candidate.includes(target)||target.includes(candidate));
 });
 return close.length===1?close[0]:null;
}

function mufgApplicationDetails(record: Record<string,string>) {
 const entries=Object.entries(record).map(([key,value])=>[key.toLowerCase().replace(/[^a-z0-9]/g,""),String(value||"").trim()] as const);
 const pick=(patterns:RegExp[])=>entries.find(([key,value])=>value!==""&&patterns.some(pattern=>pattern.test(key)))?.[1]||null;
 return {
  category:pick([/^category$/, /applicationcategory/, /bidcategory/]),
  applicant_name:pick([/sole.*applicant/, /first.*applicant/, /applicantname/, /applicant/, /^nameofapplicant$/, /^(?:name|fullname|investorname)$/, /name/]),
  securities_applied:pick([/securitiesapplied/, /sharesapplied/, /appliedshares/, /noofsharesapplied/, /quantityapplied/, /bidquantity/]),
  cutoff_price:pick([/cutoffprice/, /cutoff$/, /bidprice/, /offerprice/]),
  securities_allotted:pick([/securitiesallotted/, /sharesallotted/, /allottedshares/, /alloteds?hares/, /noofsharesallotted/]) || entries.find(([key,value])=>value!==""&&/^al+ot/i.test(key))?.[1] || null,
  amount_adjusted:pick([/amountadjusted/, /adjustedamount/, /amountblocked/, /amountdebited/]),
  all_fields:Object.fromEntries(entries.filter(([key,value])=>value!==""&&!/(^pan$|pannumber|aadhaar|mobile|phone|email|bank|account|ifsc|depository|dpid|clientid|address|dateofbirth|dob)/i.test(key)))
 };
}

async function mufgCatalogue() {
 const response=await fetch("https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/GetDetails",{
  method:"POST",headers:{"Content-Type":"application/json","Accept":"application/json, text/plain, */*","User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Origin":"https://in.mpms.mufg.com","Referer":"https://in.mpms.mufg.com/Initial_Offer/public-issues.html"},
  body:"{}",signal:AbortSignal.timeout(15000)
 });
 if(!response.ok)throw new Error("MUFG IPO list unavailable (HTTP "+response.status+").");
 const payload=await response.json(), xml=typeof payload?.d==="string"?payload.d:"";
 const rows=parseMufgRows(xml);
 const issues=rows.map(row=>({name:row.companyname||"",clientId:row.company_id||""})).filter(x=>x.name&&x.clientId);
 if(!issues.length)throw new Error("MUFG IPO list is empty or its response format changed.");
 return issues;
}

async function kfintechCatalogue() {
 const page=await fetch("https://ipostatus.kfintech.com/",{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(12000)});
 if(!page.ok)throw new Error("KFintech portal is unavailable.");
 const html=await page.text(),match=html.match(/(?:\.\/)?(static\/js\/main\.[A-Za-z0-9]+\.js)/);
 if(!match)throw new Error("KFintech IPO catalogue script could not be found.");
 const bundle=await fetch(new URL(match[1],"https://ipostatus.kfintech.com/"),{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"application/javascript"},signal:AbortSignal.timeout(12000)});
 if(!bundle.ok)throw new Error("KFintech IPO catalogue is unavailable.");
 const source=await bundle.text(),marker='"clientId"';let idx=source.indexOf(marker);
 while(idx>=0){
  const start=source.lastIndexOf("[",idx);
  if(start>=0){
   let depth=0,quoted=false,escaped=false;
   for(let pos=start;pos<source.length;pos++){
    const ch=source[pos];
    if(quoted){if(escaped)escaped=false;else if(ch==="\\")escaped=true;else if(ch==='"')quoted=false;continue;}
    if(ch==='"')quoted=true;else if(ch==="[")depth++;else if(ch==="]"&&--depth===0){
     try{const parsed=JSON.parse(source.slice(start,pos+1));if(Array.isArray(parsed)){const issues=parsed.filter((x:any)=>x&&typeof x==="object"&&x.clientId&&x.name).map((x:any)=>({name:String(x.name).trim(),clientId:String(x.clientId).trim()}));if(issues.length)return issues;}}catch{}
     break;
    }
   }
  }
  idx=source.indexOf(marker,idx+1);
 }
 throw new Error("KFintech IPO catalogue format changed.");
}


function htmlText(value:string):string {
 return value.replace(/<[^>]+>/g," ").replace(/&nbsp;/gi," ").replace(/&amp;/gi,"&").replace(/&lt;/gi,"<").replace(/&gt;/gi,">").replace(/&quot;/gi,'"').replace(/&#39;|&apos;/gi,"'").replace(/\s+/g," ").trim();
}
function htmlOptions(html:string,selectName:string):{id:string;name:string}[] {
 const select=html.match(new RegExp("<select[^>]*(?:name|id)=['\"]"+selectName+"['\"][^>]*>([\\s\\S]*?)<\\/select>","i"));
 if(!select)return [];
 const out:{id:string;name:string}[]=[];
 for(const m of select[1].matchAll(/<option[^>]*value=['"]([^'"]+)['"][^>]*>([\s\S]*?)<\/option>/gi)){
  const id=String(m[1]||"").trim(),name=htmlText(m[2]);
  if(id&&name&&!/^select|choose|--/i.test(name))out.push({id,name});
 }
 return out;
}
function cookieHeader(response:Response,previous=""):string {
 const values=(response.headers as any).getSetCookie?.()||[response.headers.get("set-cookie")||""];
 const map=new Map<string,string>();
 for(const part of previous.split(";")){const p=part.trim().split("=");if(p.length>1)map.set(p.shift()!,p.join("="));}
 for(const header of values)for(const item of String(header||"").split(/,(?=[^;,]+=)/)){
  const pair=item.trim().split(";")[0],at=pair.indexOf("=");
  if(at>0)map.set(pair.slice(0,at).trim(),pair.slice(at+1).trim());
 }
 return [...map].map(([k,v])=>k+"="+v).join("; ");
}
function htmlCsrf(html:string,name:string):string|null {
 const m=html.match(new RegExp("name=['\"]"+name+"['\"][^>]*value=['\"]([^'\"]+)","i"));
 return m?.[1]||null;
}
function parseHtmlAllotment(html:string) {
 const text=htmlText(html);
 if(/no\s*record|not\s*found|not\s*applied|no\s*data|invalid\s*(pan|application)|no\s*result|could not find any application/i.test(text))
  return {status:"not_applied",message:"Registrar found no application for this PAN and IPO.",details:[] as any[]};
 const tables=html.match(/<table[\s\S]*?<\/table>/gi)||[];
 const details:any[]=[];
 for(const table of tables){
  const fields:any={};
  for(const row of table.match(/<tr[\s\S]*?<\/tr>/gi)||[]){
   const cells=(row.match(/<t[dh][\s\S]*?<\/t[dh]>/gi)||[]).map(htmlText).filter(Boolean);
   if(cells.length<2)continue;
   const label=cells[0].toLowerCase(),value=cells.slice(1).join(" ");
   if(/applicant|investor|holder|name/.test(label)&&!fields.applicant_name)fields.applicant_name=value;
   if(/applied|application.*shares|bid.*quantity/.test(label))fields.securities_applied=value;
   if(/allot|allotted/.test(label))fields.securities_allotted=value;
   if(/cut.?off|price/.test(label))fields.cutoff_price=value;
   if(/amount.*adjust|adjusted.*amount|amount.*debit/.test(label))fields.amount_adjusted=value;
  }
  if(Object.keys(fields).length)details.push(fields);
 }
 const first=details[0]||{},raw=first.securities_allotted;
 const num=raw===undefined?NaN:Number(String(raw).replace(/[^\d.-]/g,""));
 if(Number.isFinite(num)&&num>=0)return {status:num>0?"allotted":"not_allotted",shares_allotted:num,message:num>0?"Registrar reports that shares were allotted.":"Application found, but registrar reports no shares allotted.",details};
 return {status:"lookup_failed",message:"Registrar response did not contain a verifiable allotment quantity. No result was assumed.",details};
}
async function skylineCatalogue(){
 const r=await fetch("https://www.skylinerta.com/ipo.php",{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error("Skyline IPO list unavailable.");
 const issues=htmlOptions(await r.text(),"company").map(x=>({name:x.name,clientId:x.id}));
 if(!issues.length)throw new Error("Skyline IPO list format changed.");
 return issues;
}
async function purvaCatalogue(){
 const r=await fetch("https://www.purvashare.com/investor-service/ipo-query",{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error("Purva IPO list unavailable.");
 const issues=htmlOptions(await r.text(),"company_id").map(x=>({name:x.name,clientId:x.id}));
 if(!issues.length)throw new Error("Purva IPO list format changed.");
 return issues;
}
async function maashitlaCatalogue(){
 const r=await fetch("https://api.maashitla.com/api/public-issue/companies",{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"application/json"},signal:AbortSignal.timeout(15000)});
 if(!r.ok)throw new Error("Maashitla IPO list unavailable.");
 const rows=await r.json();
 const issues=Array.isArray(rows)?rows.map((x:any)=>({name:String(x.company_name||"").trim(),clientId:String(x.company_id||"")})).filter((x:any)=>x.name&&x.clientId):[];
 if(!issues.length)throw new Error("Maashitla IPO list is empty or its format changed.");
 return issues;
}
async function postForm(url:string,body:Record<string,string>,cookie:string,referer:string){
 return await fetch(url,{method:"POST",headers:{"Content-Type":"application/x-www-form-urlencoded","Accept":"text/html,application/xhtml+xml","User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Cookie":cookie,"Referer":referer},body:new URLSearchParams(body),redirect:"manual",signal:AbortSignal.timeout(20000)});
}


async function bigshareCatalogue(){
 const mirrors=["ipo.bigshareonline.com","ipo1.bigshareonline.com","ipo2.bigshareonline.com"];
 let lastError:unknown=null;
 for(const host of mirrors){
  try{
   const response=await fetch("https://"+host+"/IPO_Status.html",{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(15000)});
   if(!response.ok)throw new Error("HTTP "+response.status);
   const html=(await response.text()).replace(/<!--[\\s\\S]*?-->/g," ");
   const issues=htmlOptions(html,"ddlCompany").map(x=>({name:x.name,clientId:x.id}));
   if(!issues.length)throw new Error("IPO dropdown empty or changed.");
   return issues;
  }catch(error){lastError=error;}
 }
 throw new Error("Bigshare IPO list unavailable: "+String(lastError||"unknown error"));
}



function normalizeDocumentCompany(value:unknown):string{
 return String(value||"").toLowerCase().replace(/\b(?:limited|ltd|private|pvt|public|company|co|ipo)\b/g," ").replace(/[^a-z0-9]/g,"");
}
function registrarFromOfferText(text:string){
 const labels=[...text.matchAll(/registrar\s+to\s+(?:the\s+)?(?:issue|offer)/gi)];
 const windowText=labels.map(m=>text.slice(m.index!,m.index!+1800)).join("\n");
 const scan=windowText||text.slice(0,25000);
 const rules=[
  ["KFintech",/\bKFin(?:tech| Technologies?)\b/i],
  ["MUFG Intime",/\b(?:MUFG Intime|Link Intime|Linkintime)\b/i],
  ["Bigshare",/\bBigshare Services?\b/i],
  ["Skyline",/\bSkyline Financial Services?\b/i],
  ["Purva Sharegistry",/\bPurva Sharegistry\b/i],
  ["Maashitla",/\bMaashitla Securities?\b/i],
  ["Cameo",/\bCameo Corporate Services?\b/i],
  ["Integrated Registry",/\bIntegrated Registry\b/i],
  ["MAS Services",/\bMAS Services?\b/i],
  ["Beetal Financial",/\bBeetal Financial\b/i],
  ["Ankit Consultancy",/\bAnkit Consultancy\b/i],
  ["Accurate Securities",/\bAccurate Securities\b/i],
  ["Alankit",/\bAlankit Assignments?\b/i],
  ["Purva",/\bPurva Sharegistry\b/i],
  ["NSDL Database Management",/\bNSDL Database Management\b/i]
 ];
 const found=rules.filter(([,re])=>re.test(scan)).map(([name])=>name);
 return found.length===1?{registrar:found[0],confidence:"high"}:found.length>1?{registrar:null,confidence:"ambiguous",candidates:found}:{registrar:null,confidence:"unrecognized"};
}
async function sebiOfferDocumentRegistrar(companyName:string,listingHtml?:string){
 const listingUrl="https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=3&smid=0&ssid=15";
 let html=listingHtml;
 if(!html){const listing=await fetch(listingUrl,{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(12000)});if(!listing.ok)throw new Error("SEBI public-issues filing list unavailable.");html=await listing.text();}
 const target=normalizeDocumentCompany(companyName);
 const candidates:{title:string;url:string}[]=[];
 for(const m of html.matchAll(/<a\b[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi)){
  const title=m[2].replace(/<[^>]+>/g," ").replace(/&amp;/g,"&").replace(/\s+/g," ").trim();
  const normalized=normalizeDocumentCompany(title);
  if(title&&normalized&&target.length>=6&&(normalized.includes(target)||target.includes(normalized))&&/\b(?:RHP|DRHP|red herring|prospectus)\b/i.test(title)){
   const url=new URL(m[1],listingUrl);
   if(url.hostname==="www.sebi.gov.in"&&(url.pathname.startsWith("/filings/")||/\.pdf$/i.test(url.pathname)||url.pathname==="/web/"))candidates.push({title,url:url.toString()});
  }
 }
 const unique=[...new Map(candidates.map(x=>[x.url,x])).values()];
 if(!unique.length)return {status:"not_found",source:"SEBI",checked_at:new Date().toISOString()};
 for(const item of unique.slice(0,3)){
  let pdfLinks:URL[]=[];
  if(/\.pdf(?:\?|$)/i.test(item.url))pdfLinks=[new URL(item.url)];
  else{
   const page=await fetch(item.url,{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(12000)});
   if(!page.ok)continue;
   const pageHtml=await page.text();
   pdfLinks=[...pageHtml.matchAll(/href=["']([^"']+\.pdf(?:\?[^"']*)?)["']/gi)].map(m=>new URL(m[1],item.url)).filter(u=>["www.sebi.gov.in","www.bseindia.com","www.nseindia.com","nsearchives.nseindia.com"].includes(u.hostname));
  }
  for(const pdfUrl of pdfLinks.slice(0,2)){
   try{
    const pdfResponse=await fetch(pdfUrl,{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"application/pdf"},signal:AbortSignal.timeout(18000)});
    if(!pdfResponse.ok)continue;
    const contentType=pdfResponse.headers.get("content-type")||"";
    const bytes=new Uint8Array(await pdfResponse.arrayBuffer());
    if(bytes.length<1000||bytes.length>18*1024*1024||(!contentType.includes("pdf")&&bytes[0]!==0x25))continue;
    const pdfjs=await import("npm:pdfjs-dist@4.10.38/legacy/build/pdf.mjs");
    const doc=await pdfjs.getDocument({data:bytes,disableWorker:true,useSystemFonts:true,isEvalSupported:false}).promise;
    let textContent="";
    for(let pageNo=1;pageNo<=Math.min(doc.numPages,35);pageNo++){
     const page=await doc.getPage(pageNo),content=await page.getTextContent();
     textContent+=" "+content.items.map((x:any)=>x.str||"").join(" ");
     if(textContent.length>250000)break;
    }
    const detected=registrarFromOfferText(textContent);
    if(detected.registrar||detected.confidence==="ambiguous"){
     return {status:detected.registrar?"verified":"ambiguous",...detected,document_type:item.title.match(/DRHP|RHP|Prospectus/i)?.[0]||"Offer document",document_url:pdfUrl.toString(),filing_url:item.url,source:"SEBI",checked_at:new Date().toISOString()};
    }
   }catch(_){/* Continue to another official document; never infer a registrar from a failed PDF. */}
  }
 }
 return {status:"document_unreadable",source:"SEBI",filing_url:unique[0].url,checked_at:new Date().toISOString()};
}
type CatalogueCacheEntry={value:any[];at:number;pending?:Promise<any[]>};
const catalogueCache=new Map<string,CatalogueCacheEntry>();
async function cachedCatalogue(key:string,loader:()=>Promise<any[]>):Promise<any[]>{
 const now=Date.now(),entry=catalogueCache.get(key);
 if(entry&&entry.value.length&&now-entry.at<5*60*1000)return entry.value;
 if(entry?.pending)return entry.pending;
 const pending=loader().then(value=>{
  catalogueCache.set(key,{value,at:Date.now()});
  return value;
 }).catch(error=>{
  if(entry&&entry.value.length&&now-entry.at<30*60*1000)return entry.value;
  catalogueCache.delete(key);
  throw error;
 });
 catalogueCache.set(key,{value:entry?.value||[],at:entry?.at||0,pending});
 try{return await pending;}
 finally{
  const current=catalogueCache.get(key);
  if(current?.pending===pending){
   delete current.pending;
   catalogueCache.set(key,current);
  }
 }
}

async function officialDocumentRegistrarBatch(names:unknown[]){
 const list=[...new Set(names.map(x=>String(x||"").trim()).filter(x=>x.length>2))].slice(0,200);
 const results:Record<string,any>={};
 const listingUrl="https://www.sebi.gov.in/sebiweb/home/HomeAction.do?doListing=yes&sid=3&smid=0&ssid=15";
 let listingHtml="";
 try{const response=await fetch(listingUrl,{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(12000)});if(!response.ok)throw new Error("SEBI public-issues filing list unavailable.");listingHtml=await response.text();}
 catch(_){for(const name of list)results[name]={status:"source_unavailable",source:"SEBI"};return results;}
 for(let i=0;i<list.length;i+=3){
  await Promise.all(list.slice(i,i+3).map(async name=>{
   try{const found=await sebiOfferDocumentRegistrar(name,listingHtml);if(found.status!=="not_found")results[name]=found;}
   catch(_){results[name]={status:"source_unavailable",source:"SEBI"};}
  }));
 }
 return results;
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (req.headers.get("origin") !== "https://hardikladola.github.io") return reply({ error: "Origin not allowed" }, 403);
  let stage = "request";
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const pub = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
    const secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (!url || !pub) return reply({ error: "Function keys are not configured." }, 503);
    const body = await req.json();
    // Public, read-only discovery: only registrar IPO names and source health are returned.
    // No PAN data, user records, or account operations are accessible through this action.
    if (body.action === "official-document-registrars") {
      const names=Array.isArray(body.names)?body.names:[];
      if(!names.length)return reply({documents:{}});
      if(names.length>200)return reply({error:"A maximum of 200 IPO names can be checked at once."},400);
      const documents=await officialDocumentRegistrarBatch(names);
      return reply({documents,source:"SEBI"});
    }
    if (body.action === "registrar-list") {
      const [kf,mf,sk,pv,ma,bs]=await Promise.allSettled([cachedCatalogue("kfintech",kfintechCatalogue),cachedCatalogue("mufg",mufgCatalogue),cachedCatalogue("skyline",skylineCatalogue),cachedCatalogue("purva",purvaCatalogue),cachedCatalogue("maashitla",maashitlaCatalogue),cachedCatalogue("bigshare",bigshareCatalogue)]);
      const issues=[
       ...(kf.status==="fulfilled"?kf.value.map((x:any)=>({name:x.name,registrar:"KFintech"})):[]),
       ...(mf.status==="fulfilled"?mf.value.map((x:any)=>({name:x.name,registrar:"MUFG Intime"})):[]),
       ...(sk.status==="fulfilled"?sk.value.map((x:any)=>({name:x.name,registrar:"Skyline"})):[]),
       ...(pv.status==="fulfilled"?pv.value.map((x:any)=>({name:x.name,registrar:"Purva"})):[]),
       ...(ma.status==="fulfilled"?ma.value.map((x:any)=>({name:x.name,registrar:"Maashitla"})):[]),
       ...(bs.status==="fulfilled"?bs.value.map((x:any)=>({name:x.name,registrar:"Bigshare"})):[])
      ];
      if(!issues.length)return reply({error:"All live registrar IPO lists are temporarily unavailable."},503);
      return reply({issues,sources:{kfintech:kf.status==="fulfilled",mufg:mf.status==="fulfilled",skyline:sk.status==="fulfilled",purva:pv.status==="fulfilled",maashitla:ma.status==="fulfilled",bigshare:bs.status==="fulfilled"}});
    }
    if (!secret) return reply({ error: "Function keys are not configured." }, 503);
    const auth = req.headers.get("authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token || token === auth) return reply({ error: "Sign in required." }, 401);
    const userClient = createClient(url, pub, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Invalid or expired session." }, 401);
    const userId = authData.user.id;
    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    if (body.action === "self-test") {
      const sample = "IPO_RADAR_SYNTHETIC_ENCRYPTION_CHECK";
      const encryptionKey = keyFromEnv("PAN_ENCRYPTION_KEY");
      const hashKey = keyFromEnv("PAN_HASH_KEY");
      const encrypted = await encrypt(sample, encryptionKey);
      const recovered = await decrypt(encrypted, encryptionKey);
      const fingerprint = await hmac(sample, hashKey);
      if (recovered !== sample || !fingerprint) return reply({ error: "Encryption self-test failed." }, 500);
      return reply({ self_test: "passed", encryption: "passed", fingerprint: "passed", stored: false });
    }
    if (["check-skyline","check-purva","check-maashitla","check-bigshare"].includes(body.action)) {
      const action=String(body.action),panCardId=String(body.panCardId||""),ipoName=String(body.ipoName||"").trim();
      if(!panCardId||!ipoName||ipoName.length>180)return reply({error:"Choose a saved PAN and IPO."},400);
      const {data:card,error:cardError}=await admin.from("pan_cards").select("id,user_id,encrypted_pan,pan_last4,owner_consent").eq("id",panCardId).eq("user_id",userId).maybeSingle();
      if(cardError||!card)return reply({error:"Saved PAN not found in your account."},404);
      if(card.owner_consent!==true)return reply({error:"This PAN has no recorded owner consent."},403);
      const recentSince=new Date(Date.now()-5000).toISOString();
      const {count:recentCount,error:rateError}=await admin.from("allotment_checks").select("id",{count:"exact",head:true}).eq("user_id",userId).gte("checked_at",recentSince);
      if(rateError)return reply({error:"Unable to verify the request limit. Please retry shortly."},503);
      if((recentCount||0)>0)return reply({error:"Please wait a few seconds before checking another IPO."},429);
      stage="decrypt-saved-pan-for-"+action;
      const pan=await decrypt(String(card.encrypted_pan),keyFromEnv("PAN_ENCRYPTION_KEY"));
      if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan))return reply({error:"Saved PAN could not be validated."},500);
      const catalogue=await cachedCatalogue(action==="check-skyline"?"skyline":action==="check-purva"?"purva":action==="check-bigshare"?"bigshare":"maashitla",action==="check-skyline"?skylineCatalogue:action==="check-purva"?purvaCatalogue:action==="check-bigshare"?bigshareCatalogue:maashitlaCatalogue);
      const issue=findIssueByName(catalogue,ipoName);
      if(!issue)return reply({error:"This IPO is not currently in the selected registrar's live issue list. No result was assumed."},409);
      stage="request-"+action;
      let status="lookup_failed",message="Registrar response could not be verified.",sharesAllotted:number|null=null,applicationDetails:any[]=[];
      if(action==="check-bigshare"){
       const bodyData={Applicationno:"",Company:String(issue.clientId),SelectionType:"PN",PanNo:pan,txtcsdl:"",txtDPID:"",txtClId:"",ddlType:"",lang:"en"};
       let lastError="";
       const mirrors=["ipo.bigshareonline.com","ipo1.bigshareonline.com","ipo2.bigshareonline.com"];
       let record:any=null;
       for(const host of mirrors){
        try{
         const response=await fetch("https://"+host+"/Data.aspx/FetchIpodetails",{method:"POST",headers:{"Content-Type":"application/json; charset=utf-8","Accept":"application/json, text/javascript, */*; q=0.01","User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Origin":"https://"+host,"Referer":"https://"+host+"/IPO_Status.html"},body:JSON.stringify(bodyData),signal:AbortSignal.timeout(18000)});
         if(response.status===429)return reply({error:"Bigshare rate limit reached. Please try again later. No result was assumed."},429);
         if(!response.ok){lastError="HTTP "+response.status;continue;}
         const payload=await response.json();
         record=payload?.d;
         if(!record||typeof record!=="object"){lastError="Unexpected response";continue;}
         break;
        }catch(error){lastError=String(error);}
       }
       if(!record)return reply({error:"Bigshare lookup unavailable ("+lastError+"). No result was assumed."},502);
       const upstreamStatus=String(record.Status||"").toUpperCase();
       if(upstreamStatus==="CAPTCHA"){status="lookup_failed";message="Bigshare requires CAPTCHA verification. IPO Radar will not bypass CAPTCHA; please use the official portal.";}
       else{
       const recordText=[record.DPID,record.Name,record.APPLICATION_NO].filter(Boolean).join(" ");
       if(["NOTFOUND","NO_RECORD","NO_DATA","NODATA"].includes(upstreamStatus)||/no\s*data|no\s*record|not\s*found|not\s*applied|invalid/i.test(recordText)){
        status="not_applied";message="Bigshare found no application record for this PAN and IPO.";
       }else{
        const hasFields=record.DPID!==undefined||record.ALLOTED!==undefined||record.APPLIED!==undefined;
        if(!hasFields)return reply({error:"Bigshare returned an unrecognized response format. No result was assumed."},502);
        const count=(v:any)=>{if(v===undefined||v===null||v==="")return null;const n=Number(String(v).replace(/[^0-9.-]/g,""));return Number.isFinite(n)&&n>=0?n:null;};
        const allotted=count(record.ALLOTED),applied=count(record.APPLIED);
        if(allotted===null&&applied===null)return reply({error:"Bigshare returned no verifiable share counts. No result was assumed."},502);
        sharesAllotted=allotted??0;status=sharesAllotted>0?"allotted":"not_allotted";message=sharesAllotted>0?"Bigshare reports that shares were allotted.":"Bigshare found the application, but reports no shares allotted.";
        applicationDetails=[{category:"Application",applicant_name:record.Name||null,securities_applied:applied,securities_allotted:sharesAllotted,all_fields:{application_no:record.APPLICATION_NO||"",dpid:record.DPID||""}}];
       }
       }
      }else if(action==="check-maashitla"){
       const url=new URL("https://api.maashitla.com/api/public-issue/search");url.searchParams.set("company_name",issue.name);url.searchParams.set("pan",pan);
       const response=await fetch(url,{headers:{"Accept":"application/json","User-Agent":"Mozilla/5.0 IPO-Radar/1.0"},signal:AbortSignal.timeout(20000)});
       if(response.status===404){status="not_applied";message="Maashitla found no application for this PAN and IPO.";}
       else if(!response.ok)return reply({error:"Maashitla lookup unavailable (HTTP "+response.status+"). No result was assumed."},502);
       else{
        const record=await response.json(),allotted=Number(record.shares_alloted),applied=Number(record.shares_applied);
        if(!Number.isFinite(allotted)||allotted<0)return reply({error:"Maashitla returned an unrecognized allotment response. No result was assumed."},502);
        sharesAllotted=allotted;status=allotted>0?"allotted":"not_allotted";message=allotted>0?"Maashitla reports that shares were allotted.":"Maashitla found the application, but reports no shares allotted.";
        applicationDetails=[{category:"Application",applicant_name:record.name||null,securities_applied:Number.isFinite(applied)?applied:null,securities_allotted:allotted,all_fields:{application_no:record.application_no||"",dpid_client_id:record.dpid_client_id||""}}];
       }
      }else if(action==="check-skyline"){
       const base="https://www.skylinerta.com",formUrl=base+"/display_application.php";
       const first=await postForm(formUrl,{company:issue.clientId},"",base+"/ipo.php");
       if(!first.ok)return reply({error:"Skyline search form unavailable (HTTP "+first.status+")."},502);
       const cookie=cookieHeader(first),form=await first.text(),csrf=htmlCsrf(form,"csrf_token");
       if(!csrf)return reply({error:"Skyline did not provide a valid search token. No result was assumed."},502);
       const second=await postForm(formUrl,{company:issue.clientId,csrf_token:csrf,action:"search",pan,client_id:"",application_no:""},cookie,formUrl);
       if(!second.ok)return reply({error:"Skyline lookup failed (HTTP "+second.status+"). No result was assumed."},502);
       const parsed=parseHtmlAllotment(await second.text());
       status=parsed.status;message=parsed.message;sharesAllotted=parsed.shares_allotted??null;applicationDetails=parsed.details;
      }else{
       const base="https://www.purvashare.com",formUrl=base+"/investor-service/ipo-query";
       const first=await fetch(formUrl,{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html"},signal:AbortSignal.timeout(15000)});
       if(!first.ok)return reply({error:"Purva search form unavailable (HTTP "+first.status+")."},502);
       let cookie=cookieHeader(first),form=await first.text(),csrf=htmlCsrf(form,"csrfmiddlewaretoken");
       if(!csrf)return reply({error:"Purva did not provide a valid search token. No result was assumed."},502);
       let response=await postForm(formUrl,{csrfmiddlewaretoken:csrf,company_id:issue.clientId,applicationNumber:"",panNumber:pan},cookie,formUrl);
       cookie=cookieHeader(response,cookie);
       if(response.status>=300&&response.status<400){
        const location=response.headers.get("location");
        if(!location)return reply({error:"Purva lookup redirected without a result location. No result was assumed."},502);
        response=await fetch(new URL(location,formUrl),{headers:{"User-Agent":"Mozilla/5.0 IPO-Radar/1.0","Accept":"text/html","Cookie":cookie,"Referer":formUrl},signal:AbortSignal.timeout(20000)});
       }
       if(!response.ok)return reply({error:"Purva lookup failed (HTTP "+response.status+"). No result was assumed."},502);
       const parsed=parseHtmlAllotment(await response.text());
       status=parsed.status;message=parsed.message;sharesAllotted=parsed.shares_allotted??null;applicationDetails=parsed.details;
      }
      const checkedAt=new Date().toISOString();
      const {error:historyError}=await admin.from("allotment_checks").insert({user_id:userId,pan_card_id:card.id,ipo_name:issue.name,allotment_status:status,checked_at:checkedAt});
      if(historyError)return reply({error:"Registrar responded, but IPO Radar could not save check history."},500);
      return reply({ipo:issue.name,status,shares_allotted:sharesAllotted,application_details:applicationDetails,message,pan_last4:card.pan_last4,checked_at:checkedAt,registrar:action==="check-skyline"?"Skyline":action==="check-purva"?"Purva Sharegistry":action==="check-bigshare"?"Bigshare":"Maashitla"});
    }

    if (body.action === "check-mufg") {
      const panCardId = String(body.panCardId || "");
      const ipoName = String(body.ipoName || "").trim();
      if (!panCardId || !ipoName || ipoName.length > 180) return reply({ error: "Choose a saved PAN and IPO." }, 400);
      const { data: card, error: cardError } = await admin.from("pan_cards").select("id,user_id,encrypted_pan,pan_last4,owner_consent").eq("id",panCardId).eq("user_id",userId).maybeSingle();
      if(cardError||!card)return reply({error:"Saved PAN not found in your account."},404);
      if(card.owner_consent!==true)return reply({error:"This PAN has no recorded owner consent."},403);
      const recentSince=new Date(Date.now()-5000).toISOString();
      const {count:recentCount,error:rateError}=await admin.from("allotment_checks").select("id",{count:"exact",head:true}).eq("user_id",userId).gte("checked_at",recentSince);
      if(rateError)return reply({error:"Unable to verify the request limit. Please retry shortly."},503);
      if((recentCount||0)>0)return reply({error:"Please wait a few seconds before checking another IPO."},429);
      stage="decrypt-saved-pan-for-mufg";
      const pan=await decrypt(String(card.encrypted_pan),keyFromEnv("PAN_ENCRYPTION_KEY"));
      if(!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan))return reply({error:"Saved PAN could not be validated."},500);
      stage="load-mufg-catalogue";
      const catalogue=await cachedCatalogue("mufg",mufgCatalogue);
      const issue=findIssueByName(catalogue,ipoName);
      if(!issue)return reply({error:"This IPO is not in MUFG Intime's live list. Refresh and choose again."},409);
      stage="request-mufg-result";
      const response=await fetch("https://in.mpms.mufg.com/Initial_Offer/IPO.aspx/SearchOnPan",{
       method:"POST",
       headers:{"Content-Type":"application/json","Accept":"application/json, text/plain, */*","User-Agent":"Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/140.0 Safari/537.36","Origin":"https://in.mpms.mufg.com","Referer":"https://in.mpms.mufg.com/Initial_Offer/public-issues.html"},
       body:JSON.stringify({clientid:String(issue.clientId),PAN:pan,IFSC:"",CHKVAL:"1",token:""}),
       signal:AbortSignal.timeout(20000)
      });
      if(!response.ok){const detail=(await response.text().catch(()=>"")).replaceAll(pan,"[REDACTED]").replace(/\s+/g," ").slice(0,180);return reply({error:"MUFG lookup failed (HTTP "+response.status+"). "+detail+" No allotment result was assumed."},502);}
      stage="parse-mufg-result";
      const payload=await response.json(),xml=typeof payload?.d==="string"?payload.d:"";
      const records=parseMufgRows(xml);
      let status="lookup_failed",sharesAllotted:number|null=null,message="MUFG returned an unexpected response. No result was assumed.";
      let applicationDetails:ReturnType<typeof mufgApplicationDetails>[]=[];
      if(records.length===0){status="not_applied";message="MUFG found no application record for this PAN and IPO.";}
      else{
       const record=records[0],text=Object.values(record).join(" ");
       if(/no\s*record|not\s*found|not\s*applied|no\s*data|invalid\s*pan/i.test(text)){status="not_applied";message="MUFG found no application record for this PAN and IPO.";}
       else{
        applicationDetails=records.map(mufgApplicationDetails);
        // Preserve MUFG's original allotment-field detection as a fallback:
        // the registrar has used several spellings for this field.
        const allotmentKey=Object.keys(record).find(key=>/^al+ot/i.test(key));
        const raw=applicationDetails[0]?.securities_allotted ?? (allotmentKey?record[allotmentKey]:null);
        const parsed=raw===null?NaN:Number(String(raw).replace(/[^\d.-]/g,""));
        if(Number.isFinite(parsed)&&parsed>=0){sharesAllotted=parsed;status=parsed>0?"allotted":"not_allotted";message=parsed>0?"MUFG reports that shares were allotted.":"MUFG found the application, but reports no shares allotted.";}
       }
      }
      const checkedAt=new Date().toISOString();
      stage="save-mufg-check-history";
      const {error:historyError}=await admin.from("allotment_checks").insert({user_id:userId,pan_card_id:card.id,ipo_name:issue.name,allotment_status:status,checked_at:checkedAt});
      if(historyError)return reply({error:"MUFG responded, but IPO Radar could not save check history."},500);
      return reply({ipo:issue.name,status,shares_allotted:sharesAllotted,application_details:applicationDetails,message,pan_last4:card.pan_last4,checked_at:checkedAt,registrar:"MUFG Intime"});
    }

    if (body.action === "check-kfintech") {
      const panCardId = String(body.panCardId || "");
      const ipoName = String(body.ipoName || "").trim();
      if (!panCardId || !ipoName || ipoName.length > 180) return reply({ error: "Choose a saved PAN and IPO." }, 400);
      const { data: card, error: cardError } = await admin.from("pan_cards")
        .select("id,user_id,encrypted_pan,pan_last4,owner_consent")
        .eq("id", panCardId).eq("user_id", userId).maybeSingle();
      if (cardError || !card) return reply({ error: "Saved PAN not found in your account." }, 404);
      if (card.owner_consent !== true) return reply({ error: "This PAN has no recorded owner consent." }, 403);
      const recentSince = new Date(Date.now() - 5000).toISOString();
      const { count: recentCount, error: rateError } = await admin.from("allotment_checks")
        .select("id", { count: "exact", head: true }).eq("user_id", userId).gte("checked_at", recentSince);
      if (rateError) return reply({ error: "Unable to verify the request limit. Please retry shortly." }, 503);
      if ((recentCount || 0) > 0) return reply({ error: "Please wait a few seconds before checking another IPO." }, 429);
      stage = "decrypt-saved-pan";
      const pan = await decrypt(String(card.encrypted_pan), keyFromEnv("PAN_ENCRYPTION_KEY"));
      if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return reply({ error: "Saved PAN could not be validated." }, 500);
      stage = "load-kfintech-catalogue";
      const catalogue = await cachedCatalogue("kfintech",kfintechCatalogue);
      stage = "match-selected-ipo";
      const issue = findIssueByName(catalogue,ipoName);
      if (!issue) return reply({ error: "This IPO is no longer in KFintech's live list. Refresh and choose again." }, 409);
      const apiUrl = "https://0uz601ms56.execute-api.ap-south-1.amazonaws.com/prod/api/query?type=pan";
      stage = "request-kfintech-result";
      const response = await fetch(apiUrl, {
        method: "GET",
        headers: {
          "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36",
          "Accept": "application/json, text/plain, */*",
          "Accept-Language": "en-US,en;q=0.9",
          "reqparam": pan,
          "client_id": String(issue.clientId),
          "Origin": "https://ipostatus.kfintech.com",
          "Referer": "https://ipostatus.kfintech.com/"
        },
        signal: AbortSignal.timeout(15000)
      });
      if (!response.ok) {
        const rawError = await response.text().catch(() => "");
        const safeError = rawError.replaceAll(pan, "[REDACTED]").replace(/\s+/g, " ").slice(0, 220);
        console.error("KFintech HTTP response", { status: response.status, contentType: response.headers.get("content-type"), detail: safeError });
        return reply({ error: "KFintech lookup is temporarily unavailable (HTTP " + response.status + "). " + (safeError || "Registrar rejected the request.") + " No allotment result was assumed." }, 502);
      }
      stage = "parse-kfintech-result";
      const payload = await response.json();
      const records = payload && typeof payload === "object" ? (payload as any).data : null;
      let status = "lookup_failed", sharesAllotted: number | null = null, message = "KFintech returned an unexpected response. No result was assumed.";
      if (Array.isArray(records) && records.length === 0) {
        status = "not_applied"; message = "No application was found for this PAN against this IPO.";
      } else if (Array.isArray(records) && records.length > 0 && records[0] && typeof records[0] === "object") {
        const record = records[0] as Record<string, unknown>;
        const appliedRaw = record.App_Shares;
        const allottedRaw = record.All_Shares;
        if (appliedRaw !== undefined || allottedRaw !== undefined) {
          const parsed = Number(String(allottedRaw ?? "0").replace(/,/g, ""));
          if (Number.isFinite(parsed) && parsed >= 0) {
            sharesAllotted = parsed;
            status = parsed > 0 ? "allotted" : "not_allotted";
            message = parsed > 0 ? "KFintech reports that shares were allotted." : "Application found, but KFintech reports no shares allotted.";
          }
        }
      }
      const checkedAt = new Date().toISOString();
      stage = "save-check-history";
      const { error: historyError } = await admin.from("allotment_checks").insert({
        user_id: userId, pan_card_id: card.id, ipo_name: issue.name,
        allotment_status: status, checked_at: checkedAt
      });
      if (historyError) return reply({ error: "KFintech responded, but IPO Radar could not save the check history. Please retry later." }, 500);
      return reply({
        ipo: issue.name, status, shares_allotted: sharesAllotted,
        message, pan_last4: card.pan_last4, checked_at: checkedAt,
        registrar: "KFintech"
      });
    }
    if (body.action === "list") {
      const { data, error } = await admin.from("pan_cards").select("id,label,pan_last4,owner_consent,created_at").eq("user_id", userId).order("created_at", { ascending: false });
      if (error) return reply({ error: "Unable to load saved PAN cards." }, 500);
      return reply({ cards: data || [] });
    }
    if (body.action === "delete") {
      const { data, error } = await admin.from("pan_cards").delete().eq("id", String(body.id || "")).eq("user_id", userId).select("id");
      if (error) return reply({ error: "Unable to delete PAN card." }, 500);
      if (!data?.length) return reply({ error: "PAN card not found." }, 404);
      return reply({ deleted: true });
    }
    if (body.action !== "add") return reply({ error: "Unsupported action." }, 400);
    const pan = String(body.pan || "").replace(/\s+/g, "").toUpperCase();
    const label = String(body.label || "").trim().slice(0, 40);
    if (!/^[A-Z]{5}[0-9]{4}[A-Z]$/.test(pan)) return reply({ error: "Enter a valid PAN number." }, 400);
    if (!label) return reply({ error: "Enter a card label." }, 400);
    if (body.ownerConsent !== true) return reply({ error: "Confirm permission from the PAN owner." }, 400);
    const ciphertext = await encrypt(pan, keyFromEnv("PAN_ENCRYPTION_KEY"));
    const fingerprint = await hmac(pan, keyFromEnv("PAN_HASH_KEY"));
    const { error } = await admin.from("pan_cards").insert({ user_id: userId, label, encrypted_pan: ciphertext, pan_last4: pan.slice(-4), pan_hash: fingerprint, owner_consent: true });
    if (error?.code === "23505") return reply({ error: "This PAN is already saved in your account." }, 409);
    if (error) return reply({ error: "Unable to securely save PAN." }, 500);
    return reply({ saved: true, masked_pan: "••••••" + pan.slice(-4) });
  } catch (error) {
    // Log only the processing stage and sanitized exception text. Never log PANs, request bodies, or keys.
    const detail = error instanceof Error ? error.message.slice(0, 180) : "Unknown runtime error";
    console.error("pan-vault failure", { stage, detail });
    return reply({ error: "Allotment check failed at stage: " + stage + ". " + detail }, 500);
  }
});
