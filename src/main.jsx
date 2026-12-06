import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { captureCoachCode } from "./referral.js";
import AuthGate from "./AuthGate.jsx";

// Moves visitors from the old workers.dev address to the real domain. Off by default: browser storage is
// per-address, so turn it on (VITE_REDIRECT_WORKERS_DEV=on in the Cloudflare build variables) only after
// signing in on app.thepracticeapp.co.uk has been tested.
const OLD_HOST = "the-practice-app.mendie34.workers.dev";
const NEW_ORIGIN = "https://app.thepracticeapp.co.uk";
captureCoachCode(); // keep ?coach= from an invite link
if (import.meta.env.VITE_REDIRECT_WORKERS_DEV === "on" && window.location.hostname === OLD_HOST) {
  window.location.replace(NEW_ORIGIN + window.location.pathname + window.location.search + window.location.hash);
} else {
  createRoot(document.getElementById("root")).render(
    <StrictMode>
      <AuthGate />
    </StrictMode>
  );
}
