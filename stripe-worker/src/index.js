// The Practice App billing Worker.
//
// Endpoints
//   POST /checkout   {plan: "monthly"|"yearly", coachId? | referrerCode?}   -> {url}   Stripe Checkout (30-day trial, card up front)
//   POST /referrer/check {code}                              -> {name}  validates an influencer/referrer code (referrers/{CODE})
//   POST /portal                                             -> {url}   Stripe Customer Portal
//   POST /webhook                                            Stripe webhook (signature verified)
//   GET  /admin/payable?key=...                              referral fees ready to pay (needs ADMIN_KEY)
//   POST /admin/mark-paid {key, playerIds:[...]}             marks fees as paid after you send the transfer
//   GET  /unsubscribe?u=...&t=...                           one-click unsubscribe from monthly summaries
//   GET  /admin/test-email?key=...&type=welcome|cancel|monthly&to=...   sends a sample email (needs ADMIN_KEY)
//   GET  /health
// All player endpoints need a Firebase ID token: "Authorization: Bearer <idToken>".
//
// Data written to Firestore (only this Worker writes them; see firestore.rules.billing):
//   subscriptions/{uid}   status, plan, trial/period dates, Stripe ids
//   referrals/{playerUid} coach/referrer referral ledger (one per player, ever)
//   referrers/{CODE}      you create these by hand in Firestore: {name, email?, active?}. Code = document id, UPPERCASE.

import { welcomeEmail, cancelEmail, monthlyEmail, summariseMonth, lastMonthRange, unsubToken, sendEmail, SUMMARY_KEYS } from "./email.js";

const DAY = 86400000;
const enc = new TextEncoder();

// ---------- small utilities ----------
function json(data, status = 200, extra = {}) {
  return new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json", ...extra } });
}
function b64urlToBytes(s) {
  s = s.replace(/-/g, "+").replace(/_/g, "/");
  while (s.length % 4) s += "=";
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function bytesToB64url(buf) {
  let s = "";
  const b = new Uint8Array(buf);
  for (let i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function corsHeaders(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  const ok = allowed.includes(origin);
  return {
    "Access-Control-Allow-Origin": ok ? origin : allowed[0] || "",
    "Access-Control-Allow-Headers": "authorization, content-type",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Access-Control-Max-Age": "86400",
    Vary: "Origin",
  };
}
function pickOrigin(request, env) {
  const origin = request.headers.get("Origin") || "";
  const allowed = (env.ALLOWED_ORIGINS || "").split(",").map((s) => s.trim());
  return allowed.includes(origin) && origin.startsWith("https://") ? origin : env.APP_ORIGIN;
}

// ---------- Firebase ID token verification ----------
let jwkCache = { keys: null, at: 0 };
async function firebaseJwks() {
  if (jwkCache.keys && Date.now() - jwkCache.at < 3600000) return jwkCache.keys;
  const r = await fetch("https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com");
  const { keys } = await r.json();
  jwkCache = { keys, at: Date.now() };
  return keys;
}
async function verifyIdToken(token, env) {
  const parts = (token || "").split(".");
  if (parts.length !== 3) throw new Error("bad token");
  const header = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[0])));
  const payload = JSON.parse(new TextDecoder().decode(b64urlToBytes(parts[1])));
  if (header.alg !== "RS256") throw new Error("bad alg");
  const jwk = (await firebaseJwks()).find((k) => k.kid === header.kid);
  if (!jwk) throw new Error("unknown key");
  const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, b64urlToBytes(parts[2]), enc.encode(parts[0] + "." + parts[1]));
  if (!ok) throw new Error("bad signature");
  const now = Math.floor(Date.now() / 1000);
  if (payload.aud !== env.FIREBASE_PROJECT_ID) throw new Error("bad aud");
  if (payload.iss !== "https://securetoken.google.com/" + env.FIREBASE_PROJECT_ID) throw new Error("bad iss");
  if (payload.exp < now) throw new Error("expired");
  if (!payload.sub) throw new Error("no sub");
  return { uid: payload.sub, email: (payload.email || "").toLowerCase(), emailVerified: !!payload.email_verified };
}
async function authUser(request, env) {
  const h = request.headers.get("Authorization") || "";
  const m = h.match(/^Bearer (.+)$/);
  if (!m) throw new HttpError(401, "Please sign in again.");
  try {
    return await verifyIdToken(m[1], env);
  } catch (e) {
    throw new HttpError(401, "Please sign in again.");
  }
}
class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// ---------- Firestore REST (service account) ----------
let tokenCache = { token: null, exp: 0 };
async function googleAccessToken(env) {
  if (tokenCache.token && Date.now() < tokenCache.exp - 60000) return tokenCache.token;
  const sa = JSON.parse(env.FIREBASE_SERVICE_ACCOUNT);
  const now = Math.floor(Date.now() / 1000);
  const head = bytesToB64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = bytesToB64url(
    enc.encode(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/datastore",
        aud: "https://oauth2.googleapis.com/token",
        iat: now,
        exp: now + 3600,
      })
    )
  );
  const pem = sa.private_key.replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const keyBytes = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("pkcs8", keyBytes, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(head + "." + claim));
  const assertion = head + "." + claim + "." + bytesToB64url(sig);
  const r = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error("Google token exchange failed");
  tokenCache = { token: j.access_token, exp: Date.now() + (j.expires_in || 3600) * 1000 };
  return tokenCache.token;
}
function toFs(v) {
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === "boolean") return { booleanValue: v };
  if (typeof v === "number") return Number.isInteger(v) ? { integerValue: String(v) } : { doubleValue: v };
  if (typeof v === "string") return { stringValue: v };
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toFs) } };
  return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toFs(x)])) } };
}
function fromFs(v) {
  if ("nullValue" in v) return null;
  if ("booleanValue" in v) return v.booleanValue;
  if ("integerValue" in v) return Number(v.integerValue);
  if ("doubleValue" in v) return v.doubleValue;
  if ("stringValue" in v) return v.stringValue;
  if ("timestampValue" in v) return Date.parse(v.timestampValue);
  if ("arrayValue" in v) return (v.arrayValue.values || []).map(fromFs);
  if ("mapValue" in v) return Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromFs(x)]));
  return null;
}
function fsBase(env) {
  return `https://firestore.googleapis.com/v1/projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents`;
}
async function fsGet(env, path) {
  const r = await fetch(`${fsBase(env)}/${path}`, { headers: { Authorization: "Bearer " + (await googleAccessToken(env)) } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`Firestore get ${path}: ${r.status}`);
  const d = await r.json();
  return Object.fromEntries(Object.entries(d.fields || {}).map(([k, x]) => [k, fromFs(x)]));
}
// Merge-writes the given top-level fields (creates the doc if missing).
async function fsSet(env, path, data) {
  const mask = Object.keys(data).map((k) => "updateMask.fieldPaths=" + encodeURIComponent(k)).join("&");
  const body = { fields: Object.fromEntries(Object.entries(data).map(([k, v]) => [k, toFs(v)])) };
  const r = await fetch(`${fsBase(env)}/${path}?${mask}`, {
    method: "PATCH",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "content-type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`Firestore set ${path}: ${r.status} ${await r.text()}`);
}
async function fsQueryEq(env, collection, field, value) {
  const r = await fetch(`${fsBase(env)}:runQuery`, {
    method: "POST",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "content-type": "application/json" },
    body: JSON.stringify({
      structuredQuery: {
        from: [{ collectionId: collection }],
        where: { fieldFilter: { field: { fieldPath: field }, op: "EQUAL", value: toFs(value) } },
      },
    }),
  });
  if (!r.ok) throw new Error(`Firestore query ${collection}: ${r.status}`);
  const rows = await r.json();
  return rows
    .filter((x) => x.document)
    .map((x) => ({
      id: x.document.name.split("/").pop(),
      ...Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, fromFs(v)])),
    }));
}

// ---------- Stripe REST ----------
function flatten(obj, prefix = "", out = []) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (Array.isArray(v)) v.forEach((x, i) => (typeof x === "object" ? flatten(x, `${key}[${i}]`, out) : out.push([`${key}[${i}]`, String(x)])));
    else if (typeof v === "object") flatten(v, key, out);
    else out.push([key, String(v)]);
  }
  return out;
}
async function stripe(env, path, method = "GET", params) {
  const init = { method, headers: { Authorization: "Bearer " + env.STRIPE_SECRET_KEY } };
  let url = "https://api.stripe.com/v1" + path;
  if (params && method === "GET") url += "?" + new URLSearchParams(flatten(params)).toString();
  else if (params) {
    init.headers["content-type"] = "application/x-www-form-urlencoded";
    init.body = new URLSearchParams(flatten(params)).toString();
  }
  const r = await fetch(url, init);
  const j = await r.json();
  if (!r.ok) throw new Error("Stripe: " + ((j.error && j.error.message) || r.status));
  return j;
}
const priceCache = {};
async function priceIdForLookup(env, lookupKey) {
  if (priceCache[lookupKey]) return priceCache[lookupKey];
  const j = await stripe(env, "/prices", "GET", { "lookup_keys": [lookupKey], active: "true" });
  if (!j.data.length) throw new Error("Price not found: " + lookupKey);
  priceCache[lookupKey] = j.data[0].id;
  return j.data[0].id;
}
function planFromLookup(env, key) {
  if (key === env.PRICE_MONTHLY) return "monthly";
  if (key === env.PRICE_YEARLY) return "yearly";
  if (key === env.PRICE_YEARLY_COACH) return "yearly_coach";
  return null;
}
const isYearly = (plan) => plan === "yearly" || plan === "yearly_coach";

// ---------- player endpoints ----------
const LIVE_STATES = ["trialing", "active", "past_due"];

async function ensureCustomer(env, user) {
  const sub = await fsGet(env, `subscriptions/${user.uid}`);
  if (sub && sub.customerId) return { customerId: sub.customerId, sub };
  const c = await stripe(env, "/customers", "POST", { email: user.email || undefined, metadata: { uid: user.uid } });
  await fsSet(env, `subscriptions/${user.uid}`, { uid: user.uid, customerId: c.id, updatedAt: Date.now() });
  return { customerId: c.id, sub };
}

// Referrer (influencer) codes live in referrers/{CODE}. They get the same player discount and £5 fee as a coach,
// but are just a name and a code: no account, no connection request.
const normReferrerCode = (c) => String(c || "").toUpperCase().replace(/[^A-Z0-9_-]/g, "").slice(0, 30);
async function loadReferrer(env, rawCode) {
  const code = normReferrerCode(rawCode);
  if (code.length < 2) return null;
  const r = await fsGet(env, `referrers/${code}`);
  if (!r || r.active === false) return null;
  return { code, name: r.name || "", email: (r.email || "").toLowerCase() };
}
async function handleReferrerCheck(request, env) {
  await authUser(request, env);
  const body = await request.json().catch(() => ({}));
  const r = await loadReferrer(env, body.code);
  if (!r) throw new HttpError(404, "That code isn't recognised.");
  return json({ code: r.code, name: r.name });
}

async function handleCheckout(request, env) {
  const user = await authUser(request, env);
  const body = await request.json().catch(() => ({}));
  const plan = body.plan === "monthly" ? "monthly" : body.plan === "yearly" ? "yearly" : null;
  if (!plan) throw new HttpError(400, "Choose monthly or yearly.");

  const { customerId, sub } = await ensureCustomer(env, user);
  if (sub && LIVE_STATES.includes(sub.status)) throw new HttpError(409, "You already have a subscription. Use Manage billing in Settings.");

  // Free-list players never need Checkout.
  if (user.email && user.emailVerified && (await fsGet(env, `freeAccess/${user.email}`))) {
    throw new HttpError(409, "Your account already has free access.");
  }

  // Optional coach: must be a real, registered coach and not the player themself.
  let coach = null;
  if (body.coachId) {
    const c = await fsGet(env, `coaches/${body.coachId}`);
    if (!c) throw new HttpError(400, "We couldn't find that coach.");
    if (body.coachId === user.uid || (c.email && user.email && String(c.email).toLowerCase() === user.email)) {
      throw new HttpError(400, "You can't name yourself as your coach.");
    }
    coach = { id: body.coachId, name: c.name || "", email: (c.email || "").toLowerCase() };
  }

  // Or a referrer code instead (a coach takes priority if both are sent): same discount, no account link.
  let referrer = null;
  if (!coach && body.referrerCode) {
    referrer = await loadReferrer(env, body.referrerCode);
    if (!referrer) throw new HttpError(400, "That referral code isn't recognised.");
    if (referrer.email && user.email && referrer.email === user.email) throw new HttpError(400, "You can't use your own referral code.");
  }
  const discounted = !!(coach || referrer);

  const lookup = plan === "monthly" ? env.PRICE_MONTHLY : discounted ? env.PRICE_YEARLY_COACH : env.PRICE_YEARLY;
  const priceId = await priceIdForLookup(env, lookup);
  const finalPlan = plan === "yearly" && discounted ? "yearly_coach" : plan;
  const origin = pickOrigin(request, env);
  const meta = { uid: user.uid, plan: finalPlan, coachId: coach ? coach.id : "", referrerCode: referrer ? referrer.code : "" };
  const trialDays = !(sub && sub.trialUsed) ? Number(env.TRIAL_DAYS || 30) : 0;

  const params = {
    mode: "subscription",
    customer: customerId,
    client_reference_id: user.uid,
    line_items: [{ price: priceId, quantity: 1 }],
    payment_method_collection: "always",
    subscription_data: {
      ...(trialDays ? { trial_period_days: trialDays, trial_settings: { end_behavior: { missing_payment_method: "cancel" } } } : {}),
      metadata: meta,
    },
    metadata: meta,
    success_url: `${origin}/?checkout=success`,
    cancel_url: `${origin}/?checkout=cancel`,
    custom_text: {
      submit: {
        message: trialDays
          ? "Your free trial lasts 30 days and you can cancel any time before it ends. If you don't, your card is charged for the plan above and it renews until you cancel. Terms: thepracticeapp.co.uk/terms.html"
          : "Renews until you cancel. Terms: thepracticeapp.co.uk/terms.html",
      },
    },
  };
  const session = await stripe(env, "/checkout/sessions", "POST", params);
  return json({ url: session.url });
}

async function handlePortal(request, env) {
  const user = await authUser(request, env);
  const sub = await fsGet(env, `subscriptions/${user.uid}`);
  if (!sub || !sub.customerId) throw new HttpError(404, "No billing account yet.");
  const s = await stripe(env, "/billing_portal/sessions", "POST", { customer: sub.customerId, return_url: pickOrigin(request, env) + "/" });
  return json({ url: s.url });
}

// ---------- webhook ----------
async function verifyStripeSignature(raw, header, secret) {
  if (!header) return false;
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  const t = parts.t;
  const v1 = header.split(",").filter((p) => p.startsWith("v1=")).map((p) => p.slice(3));
  if (!t || !v1.length) return false;
  if (Math.abs(Date.now() / 1000 - Number(t)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, enc.encode(`${t}.${raw}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
  return v1.some((s) => timingSafeEqual(s, hex));
}

async function uidForCustomer(env, customerId) {
  if (!customerId) return null;
  const c = await stripe(env, `/customers/${customerId}`);
  return (c.metadata && c.metadata.uid) || null;
}

function periodEndOf(sub) {
  const t = sub.current_period_end || (sub.items && sub.items.data[0] && sub.items.data[0].current_period_end);
  return t ? t * 1000 : null;
}

// Stripe's newer API versions mark a cancellation with `cancel_at` (a date) rather than `cancel_at_period_end`.
const isCancelling = (sub) => !!(sub.cancel_at_period_end || (sub.cancel_at && sub.cancel_at * 1000 > Date.now()));
const cancelsAtMs = (sub) => (sub.cancel_at ? sub.cancel_at * 1000 : periodEndOf(sub));

async function syncSubscription(env, sub) {
  const uid = (sub.metadata && sub.metadata.uid) || (await uidForCustomer(env, sub.customer));
  if (!uid) return null;
  const item = sub.items && sub.items.data[0];
  const lookup = item && item.price && item.price.lookup_key;
  const plan = planFromLookup(env, lookup) || (sub.metadata && sub.metadata.plan) || null;
  const coachId = (sub.metadata && sub.metadata.coachId) || "";
  const referrerCode = (sub.metadata && sub.metadata.referrerCode) || "";
  await fsSet(env, `subscriptions/${uid}`, {
    uid,
    customerId: sub.customer,
    subscriptionId: sub.id,
    status: sub.status,
    plan,
    coachRate: plan === "yearly_coach",
    coachId,
    referrerCode,
    trialUsed: true,
    trialEnd: sub.trial_end ? sub.trial_end * 1000 : null,
    currentPeriodEnd: periodEndOf(sub),
    cancelAtPeriodEnd: isCancelling(sub),
    updatedAt: Date.now(),
  });
  return { uid, plan, status: sub.status };
}

// Turns a pending referral into payable if its date has passed.
function settle(ref, now = Date.now()) {
  if (ref && ref.status === "pending" && ref.payableAt && ref.payableAt <= now) return { ...ref, status: "payable", payableSince: now };
  return ref;
}
async function loadReferral(env, uid) {
  const r = await fsGet(env, `referrals/${uid}`);
  return r ? settle(r) : null;
}
async function voidReferral(env, uid, reason) {
  const r = await loadReferral(env, uid);
  if (!r || r.status !== "pending") return; // once payable or paid, fees are not taken back
  await fsSet(env, `referrals/${uid}`, { status: "void", voidReason: reason, voidedAt: Date.now() });
}

async function createReferralIfEligible(env, uid, session) {
  const coachId = session.metadata && session.metadata.coachId;
  const referrerCode = session.metadata && session.metadata.referrerCode;
  if (!coachId && !referrerCode) return;
  if (await fsGet(env, `referrals/${uid}`)) return; // one fee per player, ever
  const customerEmail = ((session.customer_details && session.customer_details.email) || "").toLowerCase();
  if (!coachId) {
    // Influencer / referrer: ledger entry keyed to "ref:CODE" so it groups in /admin/payable like a coach.
    const r = await loadReferrer(env, referrerCode);
    if (!r) return;
    if (customerEmail && r.email && r.email === customerEmail) return;
    if (customerEmail && (await fsGet(env, `freeAccess/${customerEmail}`))) return;
    await fsSet(env, `referrals/${uid}`, {
      playerId: uid,
      playerEmail: customerEmail,
      kind: "referrer",
      referrerCode: r.code,
      coachId: `ref:${r.code}`,
      coachName: r.name,
      coachEmail: r.email,
      plan: session.metadata.plan || null,
      status: "pending",
      feePence: 500,
      paidCount: 0,
      paidInvoiceIds: [],
      firstPaidAt: null,
      payableAt: null,
      createdAt: Date.now(),
    });
    return;
  }
  const coach = await fsGet(env, `coaches/${coachId}`);
  if (!coach || coachId === uid) return;
  if (customerEmail && coach.email && String(coach.email).toLowerCase() === customerEmail) return;
  if (customerEmail && (await fsGet(env, `freeAccess/${customerEmail}`))) return; // no fee for free-list players
  await fsSet(env, `referrals/${uid}`, {
    playerId: uid,
    playerEmail: customerEmail,
    coachId,
    coachName: coach.name || "",
    coachEmail: (coach.email || "").toLowerCase(),
    plan: session.metadata.plan || null,
    status: "pending",
    feePence: 500,
    paidCount: 0,
    paidInvoiceIds: [],
    firstPaidAt: null,
    payableAt: null,
    createdAt: Date.now(),
  });
}

async function onInvoicePaid(env, invoice) {
  if (!invoice.amount_paid || invoice.amount_paid <= 0) return; // the free trial does not count
  const uid = await uidForCustomer(env, invoice.customer);
  if (!uid) return;
  let ref = await loadReferral(env, uid);
  if (!ref || ref.status !== "pending") return;
  if ((ref.paidInvoiceIds || []).includes(invoice.id)) return;
  const paidAt = ((invoice.status_transitions && invoice.status_transitions.paid_at) || Math.floor(Date.now() / 1000)) * 1000;
  const line = invoice.lines && invoice.lines.data && invoice.lines.data[0];
  const lookup = line && ((line.price && line.price.lookup_key) || (line.pricing && line.pricing.price_details && line.pricing.price_details.price_lookup_key));
  const plan = planFromLookup(env, lookup) || ref.plan;
  const paidCount = (ref.paidCount || 0) + 1;
  const update = {
    plan,
    paidCount,
    paidInvoiceIds: [...(ref.paidInvoiceIds || []), invoice.id].slice(-12),
    firstPaidAt: ref.firstPaidAt || paidAt,
  };
  if (isYearly(plan)) {
    // Yearly (or a monthly player who switched to yearly): payable 14 days after the yearly payment clears.
    if (!ref.payableAt || !isYearly(ref.plan)) update.payableAt = paidAt + 14 * DAY;
  } else if (paidCount >= 6 && !ref.payableAt) {
    update.payableAt = paidAt; // monthly: after the 6th successful payment
  }
  await fsSet(env, `referrals/${uid}`, update);
}

async function onSubscriptionEnded(env, sub) {
  const s = await syncSubscription(env, sub);
  if (!s) return;
  const ref = await loadReferral(env, s.uid);
  if (!ref || ref.status !== "pending") return;
  if (!ref.paidCount) return voidReferral(env, s.uid, "never_paid");
  if (!isYearly(ref.plan) && ref.paidCount < 6) return voidReferral(env, s.uid, "cancelled_before_6th_payment");
}

// Welcome email, sent once per account when the free trial starts. Never lets an email problem fail the
// webhook (Stripe would retry and we could send twice): errors are logged and swallowed.
async function sendWelcomeOnce(env, uid, session, synced) {
  try {
    if (!env.RESEND_API_KEY) return;
    const email = session.customer_details && session.customer_details.email;
    if (!email) return;
    const existing = await fsGet(env, `subscriptions/${uid}`);
    if (existing && existing.welcomeEmailSentAt) return;
    const sub = session.subscription ? await stripe(env, `/subscriptions/${session.subscription}`) : null;
    const fullName = (session.customer_details && session.customer_details.name) || "";
    const msg = welcomeEmail({
      firstName: fullName.split(" ")[0],
      email,
      plan: (synced && synced.plan) || (session.metadata && session.metadata.plan),
      trialEnd: sub && sub.trial_end ? sub.trial_end * 1000 : null,
    });
    if (await sendEmail(env, { to: email, ...msg })) await fsSet(env, `subscriptions/${uid}`, { welcomeEmailSentAt: Date.now() });
  } catch (e) {
    console.error("welcome email failed:", String(e && e.message ? e.message : e));
  }
}

// Cancellation email: sent when someone sets their subscription to cancel (they still have access until the
// period ends, which is when we can still win them back). Once per cancelled period.
async function sendCancelOnce(env, sub, synced) {
  try {
    if (!env.RESEND_API_KEY || !synced) return;
    const accessUntil = cancelsAtMs(sub);
    const existing = await fsGet(env, `subscriptions/${synced.uid}`);
    if (existing && existing.cancelEmailFor && existing.cancelEmailFor === accessUntil) return;
    const customer = await stripe(env, `/customers/${sub.customer}`);
    if (!customer || !customer.email) return;
    const profile = await fsGet(env, `users/${synced.uid}`);
    const msg = cancelEmail({
      firstName: (profile && profile.firstName) || (customer.name || "").split(" ")[0],
      email: customer.email,
      plan: synced.plan,
      accessUntil,
      inTrial: sub.status === "trialing",
    });
    if (await sendEmail(env, { to: customer.email, ...msg })) await fsSet(env, `subscriptions/${synced.uid}`, { cancelEmailFor: accessUntil });
  } catch (e) {
    console.error("cancel email failed:", String(e && e.message ? e.message : e));
  }
}

// ---------- monthly summary ----------
const ACCESS_STATUSES = ["trialing", "active", "past_due"];
const docName = (env, path) => `projects/${env.FIREBASE_PROJECT_ID}/databases/(default)/documents/${path}`;

async function fsList(env, collection, pageSize, pageToken) {
  const q = `pageSize=${pageSize}` + (pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : "");
  const r = await fetch(`${fsBase(env)}/${collection}?${q}`, { headers: { Authorization: "Bearer " + (await googleAccessToken(env)) } });
  if (!r.ok) throw new Error(`Firestore list ${collection}: ${r.status}`);
  const d = await r.json();
  return {
    docs: (d.documents || []).map((x) => ({ id: x.name.split("/").pop(), data: Object.fromEntries(Object.entries(x.fields || {}).map(([k, v]) => [k, fromFs(v)])) })),
    next: d.nextPageToken || null,
  };
}

// One request for many documents. Returns { path: fields|null }.
async function fsBatchGet(env, paths) {
  const r = await fetch(`${fsBase(env)}:batchGet`, {
    method: "POST",
    headers: { Authorization: "Bearer " + (await googleAccessToken(env)), "content-type": "application/json" },
    body: JSON.stringify({ documents: paths.map((p) => docName(env, p)) }),
  });
  if (!r.ok) throw new Error(`Firestore batchGet: ${r.status}`);
  const out = Object.fromEntries(paths.map((p) => [p, null]));
  for (const row of await r.json()) {
    if (!row.found) continue;
    const path = row.found.name.split("/documents/")[1];
    out[path] = Object.fromEntries(Object.entries(row.found.fields || {}).map(([k, v]) => [k, fromFs(v)]));
  }
  return out;
}

function unsubSecret(env) {
  return env.EMAIL_SECRET || env.STRIPE_WEBHOOK_SECRET;
}
async function unsubUrl(env, uid) {
  return `${env.BILLING_ORIGIN || "https://the-practice-app-billing.mendie34.workers.dev"}/unsubscribe?u=${encodeURIComponent(uid)}&t=${await unsubToken(unsubSecret(env), uid)}`;
}

// Builds and sends one person's summary. Returns "sent" | "skipped".
async function summariseAndSend(env, uid, user, month) {
  const email = (user.email || "").trim();
  if (!email || user.emailMonthly === false) return "skipped";
  const paths = [`subscriptions/${uid}`, `freeAccess/${email.toLowerCase()}`, ...SUMMARY_KEYS.map((k) => `users/${uid}/appData/${k}`)];
  const got = await fsBatchGet(env, paths);
  const sub = got[paths[0]];
  const hasAccess = (sub && ACCESS_STATUSES.includes(sub.status)) || !!got[paths[1]];
  if (!hasAccess) return "skipped";
  const data = {};
  SUMMARY_KEYS.forEach((k) => {
    const d = got[`users/${uid}/appData/${k}`];
    if (d && d.value) data[k] = d.value;
  });
  const stats = summariseMonth(data, month.startMs, month.endMs, month.prevStartMs);
  const url = await unsubUrl(env, uid);
  const msg = monthlyEmail({ firstName: user.firstName, email, month: month.label, stats, unsubUrl: url });
  const sent = await sendEmail(env, { to: email, ...msg, headers: { "List-Unsubscribe": `<${url}>`, "List-Unsubscribe-Post": "List-Unsubscribe=One-Click" } });
  return sent ? "sent" : "skipped";
}

// Runs on the 1st of the month in small batches (the cron fires every 10 minutes that morning). Each person is
// marked with the month once handled, so a rerun never double-sends.
async function sendMonthlySummaries(env, now = new Date()) {
  if (!env.RESEND_API_KEY) return { processed: 0, sent: 0 };
  const month = lastMonthRange(now);
  const limit = Number(env.MONTHLY_BATCH || 5);
  let processed = 0, sent = 0, token = null;
  do {
    const page = await fsList(env, "users", 300, token);
    for (const u of page.docs) {
      if (processed >= limit) return { processed, sent };
      if (u.data.monthlySentFor === month.key) continue;
      let result = "skipped";
      try {
        result = await summariseAndSend(env, u.id, u.data, month);
      } catch (e) {
        console.error("monthly summary failed for a user:", String(e && e.message ? e.message : e));
        continue; // leave unmarked so the next run retries
      }
      await fsSet(env, `users/${u.id}`, { monthlySentFor: month.key });
      processed++;
      if (result === "sent") sent++;
    }
    token = page.next;
  } while (token);
  return { processed, sent };
}

async function handleUnsubscribe(request, env) {
  const u = new URL(request.url);
  const uid = u.searchParams.get("u") || "", t = u.searchParams.get("t") || "";
  const page = (title, msg) => new Response(`<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title><body style="font-family:system-ui,sans-serif;background:#1C1C1A;color:#F2F0EB;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><div style="max-width:420px;padding:24px;text-align:center"><h1 style="font-size:22px">${title}</h1><p style="color:#9a9a94;line-height:1.5">${msg}</p><p><a style="color:#4CAF7D" href="https://app.thepracticeapp.co.uk/">Open The Practice App</a></p></div></body>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  if (!uid || !t || !timingSafeEqual(t, await unsubToken(unsubSecret(env), uid))) return page("That link did not work", "Please email info@thepracticeapp.co.uk and we will unsubscribe you.");
  await fsSet(env, `users/${uid}`, { emailMonthly: false });
  return page("You are unsubscribed", "You will not get monthly summary emails any more. Account and billing emails will still reach you.");
}

// Sends a sample of one email so you can check it end to end (needs ADMIN_KEY).
async function handleAdminTestEmail(request, env) {
  const u = new URL(request.url);
  requireAdmin(env, u.searchParams.get("key"));
  const to = u.searchParams.get("to"), type = u.searchParams.get("type") || "welcome";
  if (!to) throw new HttpError(400, "Missing to");
  const now = Date.now();
  let msg;
  if (type === "welcome") msg = welcomeEmail({ firstName: "Sam", email: to, plan: "yearly", trialEnd: now + 30 * DAY });
  else if (type === "cancel") msg = cancelEmail({ firstName: "Sam", email: to, plan: "yearly", accessUntil: now + 20 * DAY, inTrial: true });
  else if (type === "monthly") {
    const m = lastMonthRange(new Date());
    msg = monthlyEmail({ firstName: "Sam", email: to, month: m.label, stats: { sessions: 9, days: 6, shots: 214, prevSessions: 5, areas: [{ name: "Range", sessions: 5 }, { name: "Putting", sessions: 3 }, { name: "Short game", sessions: 1 }] }, unsubUrl: SITE_FALLBACK_UNSUB });
  } else throw new HttpError(400, "type must be welcome, cancel or monthly");
  const sent = await sendEmail(env, { to, ...msg });
  return json({ sent, type });
}
const SITE_FALLBACK_UNSUB = "https://thepracticeapp.co.uk/";

async function handleWebhook(request, env) {
  const raw = await request.text();
  const ok = await verifyStripeSignature(raw, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return json({ error: "bad signature" }, 400);
  const event = JSON.parse(raw);
  const obj = event.data.object;
  try {
    switch (event.type) {
      case "checkout.session.completed": {
        const uid = (obj.metadata && obj.metadata.uid) || obj.client_reference_id;
        if (uid && obj.mode === "subscription") {
          await fsSet(env, `subscriptions/${uid}`, { uid, customerId: obj.customer, subscriptionId: obj.subscription, trialUsed: true, updatedAt: Date.now() });
          await createReferralIfEligible(env, uid, obj);
          let synced = null;
          if (obj.subscription) synced = await syncSubscription(env, await stripe(env, `/subscriptions/${obj.subscription}`));
          await sendWelcomeOnce(env, uid, obj, synced);
        }
        break;
      }
      case "customer.subscription.created":
      case "customer.subscription.updated": {
        const synced = await syncSubscription(env, obj);
        const prev = event.data.previous_attributes;
        const justCancelled = !!prev && (prev.cancel_at_period_end === false || ("cancel_at" in prev && !prev.cancel_at));
        if (event.type === "customer.subscription.updated" && isCancelling(obj) && justCancelled) {
          await sendCancelOnce(env, obj, synced);
        }
        break;
      }
      case "customer.subscription.deleted":
        await onSubscriptionEnded(env, obj);
        break;
      case "invoice.paid":
        await onInvoicePaid(env, obj);
        if (obj.subscription || (obj.parent && obj.parent.subscription_details)) {
          const sid = obj.subscription || obj.parent.subscription_details.subscription;
          if (sid) await syncSubscription(env, await stripe(env, `/subscriptions/${sid}`));
        }
        break;
      case "invoice.payment_failed": {
        const sid = obj.subscription || (obj.parent && obj.parent.subscription_details && obj.parent.subscription_details.subscription);
        if (sid) await syncSubscription(env, await stripe(env, `/subscriptions/${sid}`));
        break;
      }
      case "charge.refunded": {
        const uid = await uidForCustomer(env, obj.customer);
        if (uid) await voidReferral(env, uid, "refunded");
        break;
      }
      case "charge.dispute.created": {
        const ch = await stripe(env, `/charges/${obj.charge}`);
        const uid = await uidForCustomer(env, ch.customer);
        if (uid) await voidReferral(env, uid, "disputed");
        break;
      }
      default:
        break;
    }
  } catch (e) {
    // 500 makes Stripe retry, which is what we want for transient failures.
    return json({ error: String(e.message || e) }, 500);
  }
  return json({ received: true });
}

// ---------- referral upkeep + admin ----------
async function settleDueReferrals(env) {
  const pending = await fsQueryEq(env, "referrals", "status", "pending");
  let n = 0;
  for (const r of pending) {
    const s = settle(r);
    if (s.status === "payable") {
      await fsSet(env, `referrals/${r.id}`, { status: "payable", payableSince: Date.now() });
      n++;
    }
  }
  return n;
}
function requireAdmin(env, key) {
  if (!env.ADMIN_KEY || !key || !timingSafeEqual(String(key), String(env.ADMIN_KEY))) throw new HttpError(403, "Forbidden");
}
async function handleAdminPayable(request, env) {
  const url = new URL(request.url);
  requireAdmin(env, url.searchParams.get("key"));
  await settleDueReferrals(env);
  const rows = await fsQueryEq(env, "referrals", "status", "payable");
  const byCoach = {};
  for (const r of rows) {
    (byCoach[r.coachId] ||= { coachId: r.coachId, kind: r.kind || "coach", referrerCode: r.referrerCode || undefined, coachName: r.coachName, coachEmail: r.coachEmail, players: [], totalPounds: 0 });
    byCoach[r.coachId].players.push({ playerId: r.playerId, playerEmail: r.playerEmail, plan: r.plan, payableSince: r.payableSince || r.payableAt });
    byCoach[r.coachId].totalPounds += (r.feePence || 500) / 100;
  }
  return json({ coaches: Object.values(byCoach) });
}
async function handleAdminMarkPaid(request, env) {
  const body = await request.json().catch(() => ({}));
  requireAdmin(env, body.key);
  let n = 0;
  for (const pid of body.playerIds || []) {
    const r = await fsGet(env, `referrals/${pid}`);
    if (r && r.status === "payable") {
      await fsSet(env, `referrals/${pid}`, { status: "paid", paidOutAt: Date.now() });
      n++;
    }
  }
  return json({ marked: n });
}

// ---------- entry points ----------
const MONTHLY_CRON = "*/10 8-11 1 * *"; // every 10 minutes from 08:00 to 11:50 UTC on the 1st (keep in sync with wrangler.jsonc)
// The Resend key was saved in Cloudflare under a lowercase name; accept either spelling.
const withEmailKey = (env) => (env.RESEND_API_KEY || !env.resend_api_key ? env : { ...env, RESEND_API_KEY: env.resend_api_key });

export default {
  async fetch(request, env) {
    env = withEmailKey(env);
    const cors = corsHeaders(request, env);
    if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
    const { pathname } = new URL(request.url);
    try {
      let res;
      if (pathname === "/health") res = json({ ok: true });
      else if (pathname === "/checkout" && request.method === "POST") res = await handleCheckout(request, env);
      else if (pathname === "/portal" && request.method === "POST") res = await handlePortal(request, env);
      else if (pathname === "/referrer/check" && request.method === "POST") res = await handleReferrerCheck(request, env);
      else if (pathname === "/webhook" && request.method === "POST") res = await handleWebhook(request, env);
      else if (pathname === "/admin/payable" && request.method === "GET") res = await handleAdminPayable(request, env);
      else if (pathname === "/admin/mark-paid" && request.method === "POST") res = await handleAdminMarkPaid(request, env);
      else if (pathname === "/admin/test-email" && request.method === "GET") res = await handleAdminTestEmail(request, env);
      else if (pathname === "/unsubscribe" && request.method === "GET") res = await handleUnsubscribe(request, env);
      else res = json({ error: "Not found" }, 404);
      const out = new Response(res.body, res);
      for (const [k, v] of Object.entries(cors)) out.headers.set(k, v);
      return out;
    } catch (e) {
      const status = e instanceof HttpError ? e.status : 500;
      const message = e instanceof HttpError ? e.message : "Something went wrong. Please try again.";
      if (!(e instanceof HttpError)) console.error(e);
      return json({ error: message }, status, cors);
    }
  },
  async scheduled(event, env, ctx) {
    env = withEmailKey(env);
    if (event.cron === MONTHLY_CRON) ctx.waitUntil(sendMonthlySummaries(env));
    else ctx.waitUntil(settleDueReferrals(env));
  },
};
