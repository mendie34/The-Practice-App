// Client side of billing: talks to the billing Worker and watches the player's entitlement.
// Entitlement = an active/trialing Stripe subscription (written by the Worker to subscriptions/{uid})
// OR a verified email on the free-for-life list (freeAccess/{email}).
import { createContext } from "react";
import { doc, onSnapshot, getDoc } from "firebase/firestore";
import { sendEmailVerification } from "firebase/auth";
import { auth, db } from "./storage.js";

// ----- switches -----
// The paywall is OFF unless this build (or this browser) turns it on, so shipping this code does not
// change anything for existing users. For testing, open the app with ?paywall=on (remembered in this
// browser; ?paywall=off clears it). For launch, set VITE_PAYWALL=on in the Cloudflare build variables.
export function paywallEnabled() {
  try {
    const q = new URLSearchParams(window.location.search).get("paywall");
    if (q === "on") localStorage.setItem("paywall", "on");
    if (q === "off") localStorage.removeItem("paywall");
    if (localStorage.getItem("paywall") === "on") return true;
  } catch (e) {
    // storage blocked: fall through to the build flag
  }
  return import.meta.env.VITE_PAYWALL === "on";
}

export const BILLING_URL =
  import.meta.env.VITE_BILLING_URL || "https://the-practice-app-billing.mendie34.workers.dev";

export const PLAN_INFO = {
  monthly: { label: "Monthly", price: "£3.99", per: "month" },
  yearly: { label: "Yearly", price: "£39.99", per: "year" },
  yearly_coach: { label: "Yearly (coach rate)", price: "£34.99", per: "year" },
};

const LIVE_STATES = ["trialing", "active", "past_due"];

// Shared with Settings (subscription card) through React context.
export const BillingContext = createContext({ enabled: false, access: null, openPortal: async () => {}, goPaywall: () => {} });

async function call(path, body) {
  const user = auth.currentUser;
  if (!user) throw new Error("Please sign in again.");
  const token = await user.getIdToken();
  let res;
  try {
    res = await fetch(BILLING_URL + path, {
      method: "POST",
      headers: { "content-type": "application/json", Authorization: "Bearer " + token },
      body: JSON.stringify(body || {}),
    });
  } catch (e) {
    throw new Error("Couldn't reach the payment service. Check your connection and try again.");
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Something went wrong. Please try again.");
  return data;
}

// Opens Stripe Checkout (hosted page). plan: "monthly" | "yearly". coachId optional.
export async function startCheckout(plan, coachId, referrerCode) {
  const { url } = await call("/checkout", { plan, coachId: coachId || undefined, referrerCode: referrerCode || undefined });
  window.location.href = url;
}
// Checks an influencer/referrer code with the billing Worker. Resolves {code, name} or null if not recognised.
export async function checkReferrerCode(code) {
  try {
    return await call("/referrer/check", { code });
  } catch (e) {
    return null;
  }
}
export async function openBillingPortal() {
  const { url } = await call("/portal", {});
  window.location.href = url;
}

export async function resendVerificationEmail() {
  if (auth.currentUser) await sendEmailVerification(auth.currentUser);
}
export async function refreshVerification() {
  if (!auth.currentUser) return false;
  await auth.currentUser.reload();
  await auth.currentUser.getIdToken(true); // so the free-list rule sees email_verified
  return auth.currentUser.emailVerified;
}

// Computes the player's access from the two live sources. Calls cb({status, sub, free}) where status is
//   "loading" | "paid" (trialing/active/past_due) | "free" | "lapsed" (had a subscription, no longer) | "none"
export function watchAccess(uid, email, emailVerified, cb) {
  let sub = undefined;
  let free = emailVerified && email ? undefined : false;
  function emit() {
    if (sub === undefined || free === undefined) return cb({ status: "loading", sub: null, free: false });
    if (sub && LIVE_STATES.includes(sub.status)) return cb({ status: "paid", sub, free });
    if (free) return cb({ status: "free", sub, free });
    if (sub && sub.status) return cb({ status: "lapsed", sub, free });
    return cb({ status: "none", sub, free });
  }
  const unsubSub = onSnapshot(
    doc(db, "subscriptions", uid),
    (snap) => {
      sub = snap.exists() ? snap.data() : null;
      emit();
    },
    () => {
      sub = null;
      emit();
    }
  );
  let cancelled = false;
  if (free === undefined) {
    getDoc(doc(db, "freeAccess", email.toLowerCase()))
      .then((s) => {
        if (!cancelled) {
          free = s.exists();
          emit();
        }
      })
      .catch(() => {
        if (!cancelled) {
          free = false;
          emit();
        }
      });
  }
  return () => {
    cancelled = true;
    unsubSub();
  };
}

export function formatDate(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" });
}

export async function getCoach(coachId) {
  const s = await getDoc(doc(db, "coaches", coachId));
  return s.exists() ? { id: coachId, ...s.data() } : null;
}
