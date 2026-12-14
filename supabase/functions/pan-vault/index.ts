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
     try{const parsed=JSON.parse(source.slice(start,pos+1));if(Array.isArray(parsed)){const issues=parsed.filter((x:any)=>x&&typeof x==="object"&&x.clientId&&x.name).map((x:any)=>({name:String(x.name).trim()}));if(issues.length)return issues;}}catch{}
     break;
    }
   }
  }
  idx=source.indexOf(marker,idx+1);
 }
 throw new Error("KFintech IPO catalogue format changed.");
}

Deno.serve(async req => {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return reply({ error: "Method not allowed" }, 405);
  if (req.headers.get("origin") !== "https://hardikladola.github.io") return reply({ error: "Origin not allowed" }, 403);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const pub = JSON.parse(Deno.env.get("SUPABASE_PUBLISHABLE_KEYS") || "{}").default;
    const secret = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}").default;
    if (!url || !pub || !secret) return reply({ error: "Function keys are not configured." }, 503);
    const auth = req.headers.get("authorization") || "";
    const token = auth.replace(/^Bearer\s+/i, "");
    if (!token || token === auth) return reply({ error: "Sign in required." }, 401);
    const userClient = createClient(url, pub, { auth: { persistSession: false, autoRefreshToken: false }, global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: authData, error: authError } = await userClient.auth.getUser(token);
    if (authError || !authData.user) return reply({ error: "Invalid or expired session." }, 401);
    const userId = authData.user.id;
    const admin = createClient(url, secret, { auth: { persistSession: false, autoRefreshToken: false } });
    const body = await req.json();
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
    if (body.action === "kfintech-list") {
      const issues = await kfintechCatalogue();
      return reply({ issues });
    }
    if (body.action === "list") {
      const { data, error } = await admin.from("pan_cards").select("id,label,pan_last4,created_at").eq("user_id", userId).order("created_at", { ascending: false });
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
  } catch {
    // Never log request bodies, PAN values, or cryptographic keys.
    return reply({ error: "Secure PAN service configuration error." }, 500);
  }
});
