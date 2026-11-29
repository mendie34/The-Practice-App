// Offline simulation of the billing Worker with fake Stripe, Firestore and Google endpoints.
import crypto from "node:crypto";
import worker from "../src/index.js";

const { privateKey, publicKey } = crypto.generateKeyPairSync("rsa", { modulusLength: 2048 });
const pem = privateKey.export({ type: "pkcs8", format: "pem" });
const jwk = { ...publicKey.export({ format: "jwk" }), kid: "k1", alg: "RS256", use: "sig" };
const b64u = (b) => Buffer.from(b).toString("base64url");
function idToken(uid, email, verified = true) {
  const h = b64u(JSON.stringify({ alg: "RS256", kid: "k1", typ: "JWT" }));
  const p = b64u(JSON.stringify({ aud: "proj", iss: "https://securetoken.google.com/proj", sub: uid, email, email_verified: verified, exp: Math.floor(Date.now() / 1000) + 600 }));
  const s = crypto.sign("RSA-SHA256", Buffer.from(h + "." + p), privateKey);
  return `${h}.${p}.${b64u(s)}`;
}
const db = new Map(); // path -> fields (typed)
const fromTyped = (v) => ("stringValue" in v ? v.stringValue : "integerValue" in v ? Number(v.integerValue) : "booleanValue" in v ? v.booleanValue : "nullValue" in v ? null : "arrayValue" in v ? (v.arrayValue.values || []).map(fromTyped) : "mapValue" in v ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, fromTyped(x)])) : v.doubleValue);
const stripeObjs = { customers: {}, subs: {}, charges: {} };
let sessionsCreated = [];
globalThis.fetch = async (url, init = {}) => {
  url = String(url);
  const J = (o, s = 200) => new Response(JSON.stringify(o), { status: s });
  if (url.includes("service_accounts/v1/jwk")) return J({ keys: [jwk] });
  if (url.includes("oauth2.googleapis.com/token")) return J({ access_token: "tok", expires_in: 3600 });
  if (url.includes("firestore.googleapis.com")) {
    if (url.endsWith(":runQuery")) {
      const q = JSON.parse(init.body).structuredQuery;
      const col = q.from[0].collectionId, f = q.where.fieldFilter;
      const val = fromTyped(f.value);
      const rows = [...db].filter(([p, d]) => p.startsWith(col + "/") && d[f.field.fieldPath] && fromTyped(d[f.field.fieldPath]) === val).map(([p, d]) => ({ document: { name: "x/" + p, fields: d } }));
      return J(rows.length ? rows : [{}]);
    }
    const path = decodeURIComponent(url.split("/documents/")[1].split("?")[0]);
    if (!init.method || init.method === "GET") return db.has(path) ? J({ fields: db.get(path) }) : J({}, 404);
    const body = JSON.parse(init.body);
    db.set(path, { ...(db.get(path) || {}), ...body.fields });
    return J({});
  }
  if (url.startsWith("https://api.stripe.com/v1")) {
    const u = new URL(url); const p = u.pathname.replace("/v1", "");
    const params = init.body ? Object.fromEntries(new URLSearchParams(init.body)) : {};
    if (p === "/prices") { const k = u.searchParams.get("lookup_keys[0]"); return J({ data: [{ id: "price_" + k }] }); }
    if (p === "/customers" && init.method === "POST") { const id = "cus_" + (Object.keys(stripeObjs.customers).length + 1); stripeObjs.customers[id] = { id, metadata: { uid: params["metadata[uid]"] } }; return J(stripeObjs.customers[id]); }
    if (p.startsWith("/customers/")) return J(stripeObjs.customers[p.split("/")[2]]);
    if (p === "/checkout/sessions") { sessionsCreated.push(params); return J({ url: "https://checkout.stripe.test/s" }); }
    if (p.startsWith("/subscriptions/")) return J(stripeObjs.subs[p.split("/")[2]]);
    if (p.startsWith("/charges/")) return J(stripeObjs.charges[p.split("/")[2]]);
    if (p === "/billing_portal/sessions") return J({ url: "https://portal.test" });
  }
  return J({ error: { message: "unmocked " + url } }, 500);
};
const env = { FIREBASE_PROJECT_ID: "proj", APP_ORIGIN: "https://app.thepracticeapp.co.uk", ALLOWED_ORIGINS: "https://app.thepracticeapp.co.uk", PRICE_MONTHLY: "practice_monthly", PRICE_YEARLY: "practice_yearly", PRICE_YEARLY_COACH: "practice_yearly_coach", TRIAL_DAYS: "30", STRIPE_SECRET_KEY: "sk_test", STRIPE_WEBHOOK_SECRET: "whsec_x", ADMIN_KEY: "adm", FIREBASE_SERVICE_ACCOUNT: JSON.stringify({ client_email: "sa@x", private_key: pem }) };
const typed = (v) => (typeof v === "string" ? { stringValue: v } : typeof v === "number" ? { integerValue: String(v) } : v === null ? { nullValue: null } : { booleanValue: v });
db.set("coaches/coachA", { name: typed("Coach A"), email: typed("coach@a.com") });
let fails = 0; const ok = (c, m) => { console.log((c ? "PASS " : "FAIL ") + m); if (!c) fails++; };
const call = (path, method, body, token) => worker.fetch(new Request("https://w.test" + path, { method, headers: { Authorization: token ? "Bearer " + token : "", "content-type": "application/json", Origin: "https://app.thepracticeapp.co.uk" }, body: body ? JSON.stringify(body) : undefined }), env);
const read = (path) => db.has(path) ? Object.fromEntries(Object.entries(db.get(path)).map(([k, v]) => [k, fromTyped(v)])) : null;
async function hook(type, object) {
  const raw = JSON.stringify({ id: "evt_" + Math.random(), type, data: { object } });
  const t = Math.floor(Date.now() / 1000);
  const sig = crypto.createHmac("sha256", "whsec_x").update(`${t}.${raw}`).digest("hex");
  return worker.fetch(new Request("https://w.test/webhook", { method: "POST", headers: { "Stripe-Signature": `t=${t},v1=${sig}` }, body: raw }), env);
}

// --- auth + checkout
ok((await call("/checkout", "POST", { plan: "yearly" })).status === 401, "checkout needs sign-in");
const tk = idToken("u1", "player@x.com");
let r = await call("/checkout", "POST", { plan: "yearly", coachId: "coachA" }, tk);
ok(r.status === 200 && (await r.json()).url.includes("stripe"), "checkout with coach returns url");
let s = sessionsCreated.at(-1);
ok(s["line_items[0][price]"] === "price_practice_yearly_coach", "coach uses coach price");
ok(s["subscription_data[trial_period_days]"] === "30", "30-day trial set");
ok(s["payment_method_collection"] === "always", "card up front");
r = await call("/checkout", "POST", { plan: "monthly", coachId: "coachA" }, tk);
ok(sessionsCreated.at(-1)["line_items[0][price]"] === "price_practice_monthly", "monthly stays monthly price even with coach");
r = await call("/checkout", "POST", { plan: "yearly", coachId: "u1" }, tk);
ok(r.status === 400, "cannot name yourself (uid)");
db.set("coaches/u9", { name: typed("Me"), email: typed("PLAYER@x.com") });
r = await call("/checkout", "POST", { plan: "yearly", coachId: "u9" }, tk);
ok(r.status === 400, "cannot name own email as coach");
r = await call("/checkout", "POST", { plan: "yearly", coachId: "nope" }, tk);
ok(r.status === 400, "unknown coach rejected");
db.set("freeAccess/free@x.com", { note: typed("friend") });
r = await call("/checkout", "POST", { plan: "yearly" }, idToken("u2", "free@x.com"));
ok(r.status === 409, "free-list user cannot check out");
r = await call("/checkout", "POST", { plan: "yearly" }, idToken("u2", "free@x.com", false));
ok(r.status === 200, "unverified email is not treated as free-list");

// --- webhook: yearly coach referral
const cust = Object.values(stripeObjs.customers).find((c) => c.metadata.uid === "u1").id;
ok((await hook("x", {})).status === 200, "signed webhook accepted");
const bad = await worker.fetch(new Request("https://w.test/webhook", { method: "POST", headers: { "Stripe-Signature": "t=1,v1=00" }, body: "{}" }), env);
ok(bad.status === 400, "bad signature rejected");
const sub = { id: "sub_1", customer: cust, status: "trialing", trial_end: 2000000000, cancel_at_period_end: false, current_period_end: 2000000000, metadata: { uid: "u1", plan: "yearly_coach", coachId: "coachA" }, items: { data: [{ price: { lookup_key: "practice_yearly_coach" } }] } };
stripeObjs.subs.sub_1 = sub;
await hook("checkout.session.completed", { mode: "subscription", customer: cust, subscription: "sub_1", client_reference_id: "u1", metadata: { uid: "u1", plan: "yearly_coach", coachId: "coachA" }, customer_details: { email: "player@x.com" } });
ok(read("subscriptions/u1").status === "trialing" && read("subscriptions/u1").plan === "yearly_coach", "subscription synced (trialing, coach plan)");
ok(read("referrals/u1").status === "pending", "referral created pending");
await hook("invoice.paid", { id: "in_0", customer: cust, amount_paid: 0, lines: { data: [] } });
ok(read("referrals/u1").paidCount === 0, "free trial invoice does not count");
const paidAt = Math.floor(Date.now() / 1000);
await hook("invoice.paid", { id: "in_1", customer: cust, amount_paid: 3499, status_transitions: { paid_at: paidAt }, lines: { data: [{ price: { lookup_key: "practice_yearly_coach" } }] } });
let ref = read("referrals/u1");
ok(ref.paidCount === 1 && ref.payableAt === paidAt * 1000 + 14 * 86400000, "yearly payable 14 days after first payment");
await hook("invoice.paid", { id: "in_1", customer: cust, amount_paid: 3499, status_transitions: { paid_at: paidAt }, lines: { data: [] } });
ok(read("referrals/u1").paidCount === 1, "duplicate invoice event ignored");
// refund before payable voids
const refundCust = cust;
await hook("charge.refunded", { customer: refundCust });
ok(read("referrals/u1").status === "void" && read("referrals/u1").voidReason === "refunded", "refund before payable voids fee");

// --- monthly: payable after 6th payment, cancel before 6th voids
const tk3 = idToken("u3", "p3@x.com");
await call("/checkout", "POST", { plan: "monthly", coachId: "coachA" }, tk3);
const c3 = Object.values(stripeObjs.customers).find((c) => c.metadata.uid === "u3").id;
stripeObjs.subs.sub_3 = { id: "sub_3", customer: c3, status: "trialing", metadata: { uid: "u3", plan: "monthly", coachId: "coachA" }, items: { data: [{ price: { lookup_key: "practice_monthly" } }] } };
await hook("checkout.session.completed", { mode: "subscription", customer: c3, subscription: "sub_3", metadata: { uid: "u3", plan: "monthly", coachId: "coachA" }, customer_details: { email: "p3@x.com" } });
for (let i = 1; i <= 5; i++) await hook("invoice.paid", { id: "m" + i, customer: c3, amount_paid: 399, lines: { data: [{ price: { lookup_key: "practice_monthly" } }] } });
ok(read("referrals/u3").payableAt === null && read("referrals/u3").paidCount === 5, "monthly not payable after 5");
await hook("invoice.paid", { id: "m6", customer: c3, amount_paid: 399, lines: { data: [{ price: { lookup_key: "practice_monthly" } }] } });
ok(read("referrals/u3").payableAt !== null, "monthly payable after 6th");
const ar = await call("/admin/payable?key=adm", "GET");
ok(ar.status === 200, "admin endpoint reachable with key");
ok((await call("/admin/payable?key=wrong", "GET")).status === 403, "admin endpoint rejects wrong key");
await worker.scheduled({}, env, { waitUntil: (p) => p });
await new Promise((r) => setTimeout(r, 50));
ok(read("referrals/u3").status === "payable", "cron marks due fee payable");
const pay = await (await call("/admin/payable?key=adm", "GET")).json();
ok(pay.coaches[0].totalPounds === 5 && pay.coaches[0].players[0].playerId === "u3", "payable list totals £5");
await call("/admin/mark-paid", "POST", { key: "adm", playerIds: ["u3"] });
ok(read("referrals/u3").status === "paid", "mark paid works");

const tk4 = idToken("u4", "p4@x.com");
await call("/checkout", "POST", { plan: "monthly", coachId: "coachA" }, tk4);
const c4 = Object.values(stripeObjs.customers).find((c) => c.metadata.uid === "u4").id;
await hook("checkout.session.completed", { mode: "subscription", customer: c4, subscription: "sub_4", metadata: { uid: "u4", plan: "monthly", coachId: "coachA" }, customer_details: { email: "p4@x.com" } }).catch(() => {});
stripeObjs.subs.sub_4 = { id: "sub_4", customer: c4, status: "trialing", metadata: { uid: "u4", plan: "monthly", coachId: "coachA" }, items: { data: [{ price: { lookup_key: "practice_monthly" } }] } };
await hook("checkout.session.completed", { mode: "subscription", customer: c4, subscription: "sub_4", metadata: { uid: "u4", plan: "monthly", coachId: "coachA" }, customer_details: { email: "p4@x.com" } });
await hook("invoice.paid", { id: "q1", customer: c4, amount_paid: 399, lines: { data: [] } });
await hook("customer.subscription.deleted", { ...stripeObjs.subs.sub_4, status: "canceled" });
ok(read("referrals/u4").status === "void" && read("referrals/u4").voidReason === "cancelled_before_6th_payment", "monthly cancel before 6th voids");
ok(read("subscriptions/u4").status === "canceled", "cancelled status synced");
r = await call("/portal", "POST", null, tk3);
ok((await r.json()).url === "https://portal.test", "portal session created");
console.log(fails ? `\n${fails} FAILED` : "\nALL PASSED");
process.exit(fails ? 1 : 0);
