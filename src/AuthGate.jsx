import { useState, useEffect, useRef, useMemo, useLayoutEffect } from "react";
import GolfPracticeApp, { COLORS, FONT_IMPORT, ProfileSetupWizard, LOGO_SRC, LOGO_PLAYER_SRC, buildExploreData } from "./App.jsx";
import {
  watchAuthState,
  signUp,
  signIn,
  signOutUser,
  installWindowStorage,
  getUserProfile,
  saveUserProfile,
  importAppDataObject,
  exportProfileData,
  applyToCoach,
} from "./storage.js";
import { paywallEnabled, watchAccess, openBillingPortal, getCoach, BillingContext } from "./billing.js";
import Paywall from "./Paywall.jsx";
import InstallBanner from "./InstallBanner.jsx";
import { findLegacyLocalProfiles, describeLegacyProfile } from "./legacyLocalData.js";

const AUTH_ERROR_MESSAGES = {
  "auth/email-already-in-use": "An account with that email already exists — try signing in instead.",
  "auth/invalid-email": "That doesn't look like a valid email address.",
  "auth/weak-password": "Password should be at least 6 characters.",
  "auth/wrong-password": "Incorrect email or password.",
  "auth/invalid-credential": "Incorrect email or password.",
  "auth/user-not-found": "No account found with that email.",
  "auth/too-many-requests": "Too many attempts — please wait a bit and try again.",
  "auth/network-request-failed": "Couldn't reach the server — check your connection and try again.",
};
function friendlyAuthError(err) {
  return AUTH_ERROR_MESSAGES[err && err.code] || (err && err.message) || "Something went wrong. Please try again.";
}

const shellStyle = {
  minHeight: "100vh",
  background: COLORS.turfDark,
  color: COLORS.cream,
  fontFamily: "'Inter', sans-serif",
  padding: "48px 16px",
  boxSizing: "border-box",
};
const cardStyle = {
  maxWidth: 420,
  margin: "0 auto",
  background: `${COLORS.turf}cc`,
  border: `1px solid ${COLORS.creamDim}22`,
  borderRadius: 14,
  padding: "20px 20px 24px",
};
const titleStyle = { fontFamily: "'Bebas Neue', sans-serif", fontSize: 32, letterSpacing: 1, textAlign: "center", marginBottom: 24 };
const labelStyle = { fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: COLORS.creamDim, marginBottom: 6, marginTop: 14 };
const inputStyle = {
  width: "100%",
  background: COLORS.turfDark,
  border: `1px solid ${COLORS.creamDim}33`,
  borderRadius: 8,
  color: COLORS.cream,
  fontFamily: "'Inter', sans-serif",
  fontSize: 16,
  padding: "10px 12px",
  boxSizing: "border-box",
};
function primaryButtonStyle(disabled) {
  return {
    width: "100%",
    marginTop: 18,
    padding: "12px 0",
    borderRadius: 10,
    border: "none",
    background: disabled ? `${COLORS.fairway}66` : COLORS.fairway,
    color: COLORS.cream,
    fontFamily: "'Bebas Neue', sans-serif",
    fontSize: 18,
    letterSpacing: 1,
    cursor: disabled ? "not-allowed" : "pointer",
  };
}
const linkButtonStyle = {
  display: "block",
  width: "100%",
  marginTop: 14,
  background: "transparent",
  border: "none",
  color: COLORS.creamDim,
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 12,
  textDecoration: "underline",
  cursor: "pointer",
  textAlign: "center",
};
const errorStyle = {
  marginTop: 14,
  fontFamily: "'JetBrains Mono', monospace",
  fontSize: 12,
  color: COLORS.flag,
};

function LoadingScreen() {
  return (
    <div style={{ ...shellStyle, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14 }}>
      <style>{FONT_IMPORT}</style>
      <img src={LOGO_SRC} alt="" style={{ width: 48, height: 48, opacity: 0.8 }} />
      <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.creamDim }}>
        Loading…
      </div>
    </div>
  );
}

function AuthScreen({ mode, setMode, onSubmit, submitting, error }) {
  const [firstName, setFirstName] = useState("");
  const [surname, setSurname] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const isSignUp = mode === "signup";
  const canSubmit =
    email.trim() !== "" &&
    password.length >= 6 &&
    !submitting &&
    (!isSignUp || (firstName.trim() !== "" && surname.trim() !== ""));

  function handleSubmit(e) {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmit(email.trim(), password, remember, isSignUp ? { firstName: firstName.trim(), surname: surname.trim() } : null);
  }

  return (
    <div style={shellStyle}>
      <style>{FONT_IMPORT}</style>
      <div style={{ textAlign: "center", marginBottom: 24 }}>
        <img src={LOGO_PLAYER_SRC} alt="The Practice App — Player" style={{ width: 150, height: 195, marginBottom: 10 }} />
        <div style={{ ...titleStyle, marginBottom: 0 }}>THE PRACTICE APP</div>
      </div>
      <form style={cardStyle} onSubmit={handleSubmit}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, letterSpacing: 0.5 }}>
          {isSignUp ? "CREATE ACCOUNT" : "LOG IN"}
        </div>

        {isSignUp && (
          <>
            <div style={labelStyle}>FIRST NAME</div>
            <input
              type="text"
              autoComplete="given-name"
              value={firstName}
              onChange={(e) => setFirstName(e.target.value)}
              placeholder="First name"
              style={inputStyle}
              autoFocus
            />
            <div style={labelStyle}>SURNAME</div>
            <input
              type="text"
              autoComplete="family-name"
              value={surname}
              onChange={(e) => setSurname(e.target.value)}
              placeholder="Surname"
              style={inputStyle}
            />
          </>
        )}

        <div style={labelStyle}>EMAIL</div>
        <input
          type="email"
          autoComplete="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="you@example.com"
          style={inputStyle}
          autoFocus={!isSignUp}
        />

        <div style={labelStyle}>PASSWORD</div>
        <input
          type="password"
          autoComplete={isSignUp ? "new-password" : "current-password"}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          placeholder={isSignUp ? "At least 6 characters" : "Your password"}
          style={inputStyle}
        />

        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            marginTop: 16,
            fontFamily: "'JetBrains Mono', monospace",
            fontSize: 12,
            color: COLORS.creamDim,
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={remember}
            onChange={(e) => setRemember(e.target.checked)}
            style={{ width: 16, height: 16, accentColor: COLORS.fairway, cursor: "pointer" }}
          />
          Remember me
        </label>

        {error && <div style={errorStyle}>{error}</div>}

        <button type="submit" disabled={!canSubmit} style={primaryButtonStyle(!canSubmit)}>
          {submitting ? "PLEASE WAIT…" : isSignUp ? "CREATE ACCOUNT" : "LOG IN"}
        </button>

        <button
          type="button"
          onClick={() => setMode(isSignUp ? "signin" : "signup")}
          style={linkButtonStyle}
        >
          {isSignUp ? "Already have an account? Log in" : "New here? Create an account"}
        </button>
      </form>
    </div>
  );
}

function MigrationPrompt({ candidates, onMigrate, onSkip, busy }) {
  const [selectedId, setSelectedId] = useState(candidates[0].profileId);
  return (
    <div style={shellStyle}>
      <style>{FONT_IMPORT}</style>
      <div style={cardStyle}>
        <div style={{ fontFamily: "'Bebas Neue', sans-serif", fontSize: 20, letterSpacing: 0.5 }}>
          BRING YOUR DATA IN?
        </div>
        <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12, color: COLORS.creamDim, marginTop: 8, lineHeight: 1.5 }}>
          We found existing practice data saved on this device, from before you had an account.
          Want to copy it into your new account?
        </div>

        {candidates.length > 1 && (
          <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 11, color: COLORS.creamDim, marginTop: 14 }}>
            More than one local dataset was found — choose which one:
          </div>
        )}

        <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
          {candidates.map((c) => (
            <div
              key={c.profileId}
              onClick={() => setSelectedId(c.profileId)}
              style={{
                border: `1px solid ${selectedId === c.profileId ? COLORS.fairwayLight : COLORS.creamDim + "33"}`,
                borderRadius: 10,
                padding: "10px 12px",
                cursor: "pointer",
                background: selectedId === c.profileId ? `${COLORS.fairway}33` : "transparent",
              }}
            >
              <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 12 }}>
                {describeLegacyProfile(c)}
              </div>
            </div>
          ))}
        </div>

        <button
          onClick={() => onMigrate(candidates.find((c) => c.profileId === selectedId))}
          disabled={busy}
          style={primaryButtonStyle(busy)}
        >
          {busy ? "COPYING DATA…" : "BRING IT IN"}
        </button>
        <button type="button" onClick={onSkip} disabled={busy} style={linkButtonStyle}>
          Skip — start fresh instead
        </button>
      </div>
    </div>
  );
}

// Pre-payment "Explore the app": the real app running on a ready-made sample player. Nothing is
// saved (window.storage is swapped for a no-op shim while this is mounted, and the real one is put
// back when it unmounts). A fixed bar at the bottom carries the way into the free trial.
function ExploreMode({ uid, onStart, onSignOut }) {
  const data = useMemo(() => buildExploreData(), []);
  useLayoutEffect(() => {
    window.storage = {
      async get() {
        return null;
      },
      async set() {},
      async delete() {},
    };
    return () => {
      installWindowStorage(uid);
    };
  }, [uid]);
  return (
    <>
      <GolfPracticeApp
        onSwitchProfile={onSignOut}
        onCreateProfile={onSignOut}
        profileName="Sample player"
        profileId={uid}
        profileHandicap="15"
        exploreData={data}
      />
      <div style={{ height: 74 }} />
      <div
        style={{
          position: "fixed",
          left: 0,
          right: 0,
          bottom: 0,
          zIndex: 5000,
          background: COLORS.turfDark,
          borderTop: `1px solid ${COLORS.creamDim}33`,
          padding: "10px 14px calc(10px + env(safe-area-inset-bottom))",
          display: "flex",
          alignItems: "center",
          gap: 12,
          boxSizing: "border-box",
        }}
      >
        <div style={{ flex: 1, fontFamily: "'Inter', sans-serif", fontSize: 12, lineHeight: 1.35, color: COLORS.cream }}>
          Exploring with sample data. Nothing here is saved.
        </div>
        <button
          onClick={onStart}
          style={{
            padding: "10px 16px",
            borderRadius: 10,
            border: "none",
            background: COLORS.fairway,
            color: COLORS.cream,
            fontFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif",
            fontSize: 14,
            letterSpacing: 0.8,
            cursor: "pointer",
            whiteSpace: "nowrap",
          }}
        >
          START FREE TRIAL
        </button>
      </div>
    </>
  );
}

export default function AuthGate() {
  // loading | signedOut | needsProfile | ready
  const [authState, setAuthState] = useState("loading");
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [mode, setMode] = useState("signin");
  const [submitting, setSubmitting] = useState(false);
  const [authError, setAuthError] = useState(null);
  // Local data found on THIS device at the moment sign-up was submitted, offered once right
  // after account creation, before the profile-setup wizard. null = nothing to offer / already
  // resolved (migrated or skipped).
  const [migrationCandidates, setMigrationCandidates] = useState(null);
  const [migrationBusy, setMigrationBusy] = useState(false);
  // {firstName, surname} captured at sign-up, purely to pre-fill ProfileSetupWizard — cleared
  // once the wizard finishes and the real profile doc is saved.
  const [pendingName, setPendingName] = useState(null);

  // ----- billing (only active when the paywall switch is on; see billing.js) -----
  const billingOn = useRef(paywallEnabled()).current;
  const [access, setAccess] = useState({ status: "loading", sub: null, free: false });
  const [readOnlyView, setReadOnlyView] = useState(false);
  const [checkoutReturn, setCheckoutReturn] = useState(() => {
    try {
      return new URLSearchParams(window.location.search).get("checkout") === "success";
    } catch (e) {
      return false;
    }
  });
  const [waitedTooLong, setWaitedTooLong] = useState(false);
  // null = default for where the person is (new account: Explore first; existing account: plan screen)
  const [explorePhase, setExplorePhase] = useState(null); // null | "explore" | "plan"
  const coachRequestedRef = useRef(false);

  useEffect(() => {
    // Tidy ?checkout=... out of the address bar once we've read it.
    try {
      const u = new URL(window.location.href);
      if (u.searchParams.has("checkout")) {
        u.searchParams.delete("checkout");
        window.history.replaceState({}, "", u.pathname + (u.search ? u.search : "") + u.hash);
      }
    } catch (e) {
      // ignore
    }
  }, []);

  useEffect(() => {
    if (!billingOn || (authState !== "ready" && authState !== "needsProfile") || !user) return undefined;
    return watchAccess(user.uid, user.email, user.emailVerified, setAccess);
  }, [billingOn, authState, user]);

  // After a successful Checkout, send the coach connection request the player chose (once).
  useEffect(() => {
    if (!billingOn || !checkoutReturn || authState !== "ready" || access.status !== "paid" || coachRequestedRef.current) return;
    coachRequestedRef.current = true;
    const coachId = access.sub && access.sub.coachId;
    if (!coachId || !user) return;
    (async () => {
      try {
        const coach = await getCoach(coachId);
        await applyToCoach(user.uid, (profile && profile.name) || "Player", user.email || "", coachId, (coach && coach.name) || "");
      } catch (e) {
        // non-fatal: they can still add the coach from Settings
      }
    })();
  }, [billingOn, checkoutReturn, authState, access, user, profile]);

  useEffect(() => {
    if (!checkoutReturn || access.status === "paid" || access.status === "free") {
      setWaitedTooLong(false);
      return undefined;
    }
    const t = setTimeout(() => setWaitedTooLong(true), 25000);
    return () => clearTimeout(t);
  }, [checkoutReturn, access.status]);

  // Lapsed accounts can look at their history but nothing new is saved.
  function enterReadOnly() {
    const real = window.storage;
    window.storage = {
      get: (k, f) => real.get(k, f),
      async set() {},
      async delete() {},
    };
    setReadOnlyView(true);
  }
  function leaveReadOnly() {
    if (user) installWindowStorage(user.uid);
    setReadOnlyView(false);
  }
  useEffect(() => {
    if (billingOn && user && (access.status === "paid" || access.status === "free") && readOnlyView) leaveReadOnly();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [access.status]);

  useEffect(() => {
    const unsub = watchAuthState(async (fbUser) => {
      if (!fbUser) {
        setUser(null);
        setProfile(null);
        setAuthState("signedOut");
        return;
      }
      setUser(fbUser);
      installWindowStorage(fbUser.uid);
      try {
        const existingProfile = await getUserProfile(fbUser.uid);
        if (existingProfile) {
          setProfile(existingProfile);
          setAuthState("ready");
        } else {
          setAuthState("needsProfile");
        }
      } catch (e) {
        // Firestore unreachable (offline on first-ever login, before anything is cached) — fall
        // back to the setup wizard rather than getting stuck; saving will retry once online.
        setAuthState("needsProfile");
      }
    });
    return unsub;
  }, []);

  async function handleAuthSubmit(email, password, remember, nameInfo) {
    setSubmitting(true);
    setAuthError(null);
    try {
      if (mode === "signup") {
        // Scan THIS device for pre-login local data before creating the account, so we can offer
        // to migrate it right after — see legacyLocalData.js. Read-only, never touches the data.
        const localProfiles = await findLegacyLocalProfiles();
        await signUp(email, password, remember);
        // Held in state (not yet saved to Firestore) purely to pre-fill the wizard below — it's
        // written for real in handleWizardComplete once the wizard is actually finished.
        if (nameInfo) setPendingName(nameInfo);
        if (localProfiles.length) setMigrationCandidates(localProfiles);
      } else {
        await signIn(email, password, remember);
      }
      // onAuthStateChanged (above) picks up from here and drives the rest of the flow.
    } catch (e) {
      setAuthError(friendlyAuthError(e));
    } finally {
      setSubmitting(false);
    }
  }

  function handleSwitchProfile() {
    // Ordinary sign-out — someone logging back in either to this same account or a different
    // existing one. Reset to "signin" explicitly in case mode was left on "signup" from an
    // abandoned attempt earlier in the session (AuthGate itself never unmounts on sign-out).
    setMode("signin");
    signOutUser();
  }

  function handleCreateProfile() {
    // "Create New Profile" from Settings — each profile is its own login (see AuthGate.jsx
    // note above GolfPracticeApp), so this just signs the current one out and lands straight
    // on the Create Account form instead of Log In, skipping the extra tap. A genuinely new
    // account has no profile doc yet, so onAuthStateChanged naturally routes it through
    // ProfileSetupWizard once they sign up — no separate wiring needed for that part.
    setMode("signup");
    signOutUser();
  }

  async function handleMigrate(candidate) {
    setMigrationBusy(true);
    try {
      await importAppDataObject(user.uid, candidate.data);
    } finally {
      setMigrationBusy(false);
      setMigrationCandidates(null);
    }
  }

  async function handleWizardComplete(payload) {
    const uid = user.uid;
    const fallbackName = (user.displayName || (user.email ? user.email.split("@")[0] : "") || "Player").trim();
    const profileDoc = {
      name: payload.name || fallbackName,
      handicap: payload.handicap,
      email: payload.email,
      trackingMode: payload.trackingMode,
      hasCoach: payload.hasCoach,
      pendingCoachQuery: payload.pendingCoachQuery,
      monthlyEmailOptIn: payload.monthlyEmailOptIn,
      onboardingComplete: payload.onboardingComplete,
      createdAt: Date.now(),
    };
    await saveUserProfile(uid, profileDoc);
    try {
      await window.storage.set(
        "settings:preferences",
        JSON.stringify({
          baselineHandicap: payload.baselineHandicap || "tour",
          units: payload.units || "imperial",
          rangeTrackingMode: payload.rangeTrackingMode || "distance",
        }),
        false
      );
    } catch (e) {
      // non-fatal: Settings falls back to sensible defaults
    }
    setProfile(profileDoc);
    setPendingName(null);
    setAuthState("ready");
  }

  if (authState === "loading") {
    return <LoadingScreen />;
  }

  if (authState === "signedOut") {
    return (
      <>
        <AuthScreen mode={mode} setMode={setMode} onSubmit={handleAuthSubmit} submitting={submitting} error={authError} />
        <InstallBanner />
      </>
    );
  }

  async function handleExport() {
    try {
      await exportProfileData(user.uid, (profile && profile.name) || "profile");
    } catch (e) {
      alert((e && e.message) || "Couldn't export just now.");
    }
  }

  function settingUpScreen() {
    return (
      <div style={{ ...shellStyle, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 14, textAlign: "center" }}>
        <style>{FONT_IMPORT}</style>
        <img src={LOGO_SRC} alt="" style={{ width: 48, height: 48, opacity: 0.8 }} />
        <div style={{ fontFamily: "'JetBrains Mono', monospace", fontSize: 13 }}>
          {waitedTooLong ? "Your payment went through but is taking a moment to confirm." : "Setting up your free trial…"}
        </div>
        {waitedTooLong && (
          <div style={{ display: "flex", gap: 10 }}>
            <button onClick={() => window.location.reload()} style={{ ...primaryButtonStyle(false), width: "auto", padding: "10px 24px", marginTop: 0 }}>
              REFRESH
            </button>
            <button onClick={() => setCheckoutReturn(false)} style={{ ...linkButtonStyle, width: "auto", marginTop: 0 }}>
              Back
            </button>
          </div>
        )}
      </div>
    );
  }

  // The billing gate, shared by brand-new accounts (before setup) and existing ones. Returns the
  // screen to show instead of the app, or null to carry on. New accounts land in Explore first,
  // then the plan screen; setup comes after payment.
  function billingGate() {
    if (!billingOn) return null;
    if (access.status === "loading") return <LoadingScreen />;
    const hasAccess = access.status === "paid" || access.status === "free";
    if (hasAccess) return null;
    if (checkoutReturn) return settingUpScreen();
    const lapsedNow = access.status === "lapsed";
    if (lapsedNow && readOnlyView) return null;
    const phase = explorePhase || (authState === "needsProfile" ? "explore" : "plan");
    if (!lapsedNow && phase === "explore") {
      return <ExploreMode uid={user.uid} onStart={() => setExplorePhase("plan")} onSignOut={handleSwitchProfile} />;
    }
    if (access.status === "none" || lapsedNow) {
      return (
        <Paywall
          user={user}
          profile={profile}
          access={access}
          mode={lapsedNow ? "lapsed" : "new"}
          onBackToReadOnly={lapsedNow ? enterReadOnly : null}
          onSignOut={handleSwitchProfile}
          onExport={handleExport}
          onExplore={lapsedNow ? null : () => setExplorePhase("explore")}
        />
      );
    }
    return null;
  }

  if (authState === "needsProfile") {
    if (migrationCandidates && migrationCandidates.length) {
      return (
        <MigrationPrompt
          candidates={migrationCandidates}
          busy={migrationBusy}
          onMigrate={handleMigrate}
          onSkip={() => setMigrationCandidates(null)}
        />
      );
    }
    const gate = billingGate();
    if (gate) return gate;
    return (
      <ProfileSetupWizard
        onComplete={handleWizardComplete}
        initialFirstName={pendingName ? pendingName.firstName : ""}
        initialSurname={pendingName ? pendingName.surname : ""}
        initialEmail={user.email || ""}
      />
    );
  }

  const gate = billingGate();
  if (gate) return gate;

  const billingValue = {
    enabled: billingOn,
    access,
    openPortal: openBillingPortal,
    goPaywall: leaveReadOnlyToPaywall,
  };
  function leaveReadOnlyToPaywall() {
    if (user) installWindowStorage(user.uid);
    setReadOnlyView(false);
  }

  return (
    <BillingContext.Provider value={billingValue}>
      {billingOn && access.status === "lapsed" && readOnlyView && (
        <div style={{ background: COLORS.flag, color: COLORS.cream, fontFamily: "'JetBrains Mono', monospace", fontSize: 12, padding: "8px 12px", textAlign: "center" }}>
          Read-only: your subscription has ended, so new sessions won't be saved.{" "}
          <button onClick={leaveReadOnlyToPaywall} style={{ background: "none", border: "none", color: COLORS.cream, textDecoration: "underline", cursor: "pointer", fontFamily: "inherit", fontSize: "inherit" }}>
            Resubscribe
          </button>
        </div>
      )}
      <GolfPracticeApp
        onSwitchProfile={handleSwitchProfile}
        onCreateProfile={handleCreateProfile}
        profileName={profile ? profile.name : ""}
        profileId={user.uid}
        profileHandicap={profile ? profile.handicap : null}
      />
      <InstallBanner />
    </BillingContext.Provider>
  );
}
