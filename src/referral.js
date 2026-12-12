// Remembers the coach code from an invite link (?coach=PA-XXXXXX) through sign-up, so the
// paywall can fill the coach in. Storage can be unavailable; the player can still type the code.
const KEY = "pendingCoachCode";
let memory = "";

export function captureCoachCode() {
  try {
    memory = (new URLSearchParams(window.location.search).get("coach") || "").slice(0, 20);
    if (memory) window.localStorage.setItem(KEY, memory);
  } catch (e) {}
  // An influencer link looks like ?ref=SAMGOLF. Kept the same way, in its own slot.
  try {
    refMemory = (new URLSearchParams(window.location.search).get("ref") || "").slice(0, 30);
    if (refMemory) window.localStorage.setItem(REF_KEY, refMemory);
  } catch (e) {}
}
const REF_KEY = "pendingReferrerCode";
let refMemory = "";
export function pendingReferrerCode() {
  try { return window.localStorage.getItem(REF_KEY) || refMemory; } catch (e) { return refMemory; }
}
export function clearReferrerCode() {
  refMemory = "";
  try { window.localStorage.removeItem(REF_KEY); } catch (e) {}
}
export function pendingCoachCode() {
  try { return window.localStorage.getItem(KEY) || memory; } catch (e) { return memory; }
}
export function clearCoachCode() {
  memory = "";
  try { window.localStorage.removeItem(KEY); } catch (e) {}
}
