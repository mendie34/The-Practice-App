import { useState, useEffect } from "react";
import { COLORS, FONT_IMPORT, LOGO_SRC } from "./App.jsx";
import { searchCoaches } from "./storage.js";
import { pendingCoachCode, clearCoachCode, pendingReferrerCode, clearReferrerCode } from "./referral.js";
import { startCheckout, resendVerificationEmail, refreshVerification, PLAN_INFO, formatDate, checkReferrerCode } from "./billing.js";

const SYS = "system-ui, -apple-system, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif";
const shell = {
  minHeight: "100vh",
  background: COLORS.turfDark,
  color: COLORS.cream,
  fontFamily: SYS,
  padding: "32px 16px 48px",
  boxSizing: "border-box",
};
const card = {
  maxWidth: 460,
  margin: "0 auto",
  background: `${COLORS.turf}cc`,
  border: `1px solid ${COLORS.creamDim}22`,
  borderRadius: 14,
  padding: "20px 18px 22px",
};
const small = { fontFamily: SYS, fontSize: 12, color: COLORS.creamDim, lineHeight: 1.5 };

function PlanCard({ id, selected, onSelect, badge, price, per, note }) {
  return (
    <button
      type="button"
      onClick={() => onSelect(id)}
      style={{
        flex: 1,
        textAlign: "left",
        padding: "12px 12px 14px",
        borderRadius: 12,
        border: selected ? `2px solid ${COLORS.fairwayLight}` : `1px solid ${COLORS.creamDim}33`,
        background: selected ? `${COLORS.fairway}33` : "transparent",
        color: COLORS.cream,
        fontFamily: SYS,
        cursor: "pointer",
        position: "relative",
      }}
    >
      {badge && (
        <span style={{ position: "absolute", top: -9, right: 10, background: COLORS.fairway, color: COLORS.cream, fontSize: 10, letterSpacing: 1, padding: "2px 8px", borderRadius: 20 }}>
          {badge}
        </span>
      )}
      <div style={{ fontSize: 11, letterSpacing: 1, color: COLORS.creamDim }}>{id === "monthly" ? "MONTHLY" : "YEARLY"}</div>
      <div style={{ fontSize: 26, marginTop: 4 }}>
        {price}
        <span style={{ fontSize: 12, color: COLORS.creamDim }}> / {per}</span>
      </div>
      {note && <div style={{ fontSize: 11, color: COLORS.fairwayLight, marginTop: 4 }}>{note}</div>}
    </button>
  );
}

export default function Paywall({ user, profile, access, mode, onBackToReadOnly, onSignOut, onExport, onExplore }) {
  // mode: "new" (never subscribed) | "lapsed" (subscription ended)
  const lapsed = mode === "lapsed";
  const trialAvailable = !(access && access.sub && access.sub.trialUsed);
  const [plan, setPlan] = useState("yearly");
  const [coachQuery, setCoachQuery] = useState((profile && profile.pendingCoachQuery) || "");
  const [coaches, setCoaches] = useState([]);
  const [coach, setCoach] = useState(null);
  const [referrerMatch, setReferrerMatch] = useState(null); // a recognised influencer/referrer code typed in the box
  const [referrer, setReferrer] = useState(null); // the one applied: {code, name}
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [verifyState, setVerifyState] = useState("idle"); // idle | sent | checking | still
  const [searched, setSearched] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const q = coachQuery.trim();
    if (coach || referrer || q.length < 2) {
      setCoaches([]);
      setReferrerMatch(null);
      setSearched(false);
      return;
    }
    const t = setTimeout(async () => {
      try {
        const list = (await searchCoaches(q)).filter((c) => c.id !== user.uid).slice(0, 5);
        // No coach matches: it may be an influencer / referral code instead.
        const ref = !list.length && /^[A-Za-z0-9_-]{2,30}$/.test(q) ? await checkReferrerCode(q) : null;
        if (!cancelled) {
          setCoaches(list);
          setReferrerMatch(ref);
          setSearched(true);
        }
      } catch (e) {
        if (!cancelled) {
          setCoaches([]);
          setReferrerMatch(null);
        }
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(t);
    };
  }, [coachQuery, coach, referrer, user.uid]);

  // Arrived from a coach's invite link or QR code: fill the coach in. "Change" removes them.
  useEffect(() => {
    const code = pendingCoachCode();
    if (!code) return;
    let cancelled = false;
    searchCoaches(code)
      .then((list) => {
        const matches = list.filter((c) => c.id !== user.uid);
        if (!cancelled && matches.length === 1) setCoach(matches[0]);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [user.uid]);

  // Arrived from an influencer link (?ref=CODE): apply it if the code is real.
  useEffect(() => {
    const code = pendingReferrerCode();
    if (!code) return;
    let cancelled = false;
    checkReferrerCode(code).then((r) => {
      if (!cancelled && r) setReferrer(r);
    });
    return () => {
      cancelled = true;
    };
  }, [user.uid]);

  const discounted = !!(coach || referrer);
  const finalPlan = plan === "yearly" && discounted ? "yearly_coach" : plan;
  const info = PLAN_INFO[finalPlan];

  async function go() {
    setBusy(true);
    setError(null);
    try {
      await startCheckout(plan, coach ? coach.id : null, !coach && referrer ? referrer.code : null);
      // the browser is navigating to Stripe; leave busy on
    } catch (e) {
      setError(e.message);
      setBusy(false);
    }
  }
  async function sendVerify() {
    try {
      await resendVerificationEmail();
      setVerifyState("sent");
    } catch (e) {
      setError("Couldn't send the email just now. Please try again in a minute.");
    }
  }
  async function checkVerified() {
    setVerifyState("checking");
    try {
      const v = await refreshVerification();
      setVerifyState(v ? "idle" : "still");
      if (v) window.location.reload();
    } catch (e) {
      setVerifyState("still");
    }
  }

  return (
    <div style={shell}>
      <style>{FONT_IMPORT}</style>
      <div style={{ textAlign: "center", marginBottom: 18 }}>
        <img src={LOGO_SRC} alt="" style={{ width: 44, height: 44 }} />
        <div style={{ fontFamily: SYS, fontSize: 26, letterSpacing: 1, marginTop: 8 }}>
          {lapsed ? "WELCOME BACK" : trialAvailable ? "START YOUR 30-DAY FREE TRIAL" : "SUBSCRIBE"}
        </div>
        <div style={{ ...small, marginTop: 6 }}>
          {lapsed
            ? "Your subscription has ended. Your history is safe, and you can export it any time."
            : "Every drill, game and stat. Cancel any time."}
        </div>
      </div>

      <div style={card}>
        <div style={{ display: "flex", gap: 10, marginTop: 6 }}>
          <PlanCard id="monthly" selected={plan === "monthly"} onSelect={setPlan} price="£3.99" per="month" />
          <PlanCard
            id="yearly"
            selected={plan === "yearly"}
            onSelect={setPlan}
            badge="SAVE 16%"
            price={discounted ? "£34.99" : "£39.99"}
            per="year"
            note={coach ? "Coach rate applied" : referrer ? "Referral rate applied" : null}
          />
        </div>

        <div style={{ marginTop: 18 }}>
          <div style={{ ...small, letterSpacing: 1, marginBottom: 6 }}>COACH OR REFERRAL CODE? (OPTIONAL)</div>
          {referrer && !coach ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, border: `1px solid ${COLORS.fairwayLight}`, borderRadius: 10, padding: "10px 12px", background: `${COLORS.fairway}22` }}>
              <div style={{ flex: 1, fontSize: 14 }}>
                Referral code {referrer.code}
                <div style={small}>
                  {plan === "yearly"
                    ? `Yearly rate £34.99${referrer.name ? `, thanks to ${referrer.name}` : ""}.`
                    : "The referral rate applies to the yearly plan."}
                </div>
              </div>
              <button type="button" onClick={() => { setReferrer(null); setCoachQuery(""); clearReferrerCode(); }} style={{ background: "none", border: "none", color: COLORS.creamDim, textDecoration: "underline", cursor: "pointer", fontFamily: SYS, fontSize: 12 }}>
                Change
              </button>
            </div>
          ) : coach ? (
            <div style={{ display: "flex", alignItems: "center", gap: 10, border: `1px solid ${COLORS.fairwayLight}`, borderRadius: 10, padding: "10px 12px", background: `${COLORS.fairway}22` }}>
              <div style={{ flex: 1, fontSize: 14 }}>
                {coach.name}
                <div style={small}>
                  {plan === "yearly"
                    ? "Yearly coach rate £34.99. We'll send them a connection request."
                    : "We'll send them a connection request. The coach rate applies to the yearly plan."}
                </div>
              </div>
              <button type="button" onClick={() => { setCoach(null); setCoachQuery(""); clearCoachCode(); }} style={{ background: "none", border: "none", color: COLORS.creamDim, textDecoration: "underline", cursor: "pointer", fontFamily: SYS, fontSize: 12 }}>
                Change
              </button>
            </div>
          ) : (
            <>
              <input
                type="text"
                value={coachQuery}
                onChange={(e) => setCoachQuery(e.target.value)}
                placeholder="Coach name, email or code, or a referral code"
                style={{ width: "100%", background: COLORS.turfDark, border: `1px solid ${COLORS.creamDim}33`, borderRadius: 8, color: COLORS.cream, fontFamily: SYS, fontSize: 16, padding: "10px 12px", boxSizing: "border-box" }}
              />
              {coaches.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCoach(c)}
                  style={{ display: "block", width: "100%", textAlign: "left", marginTop: 6, padding: "10px 12px", borderRadius: 8, border: `1px solid ${COLORS.creamDim}33`, background: "transparent", color: COLORS.cream, fontFamily: SYS, fontSize: 14, cursor: "pointer" }}
                >
                  {c.name}
                  {c.email ? <span style={{ ...small, marginLeft: 8 }}>{c.email}</span> : null}
                </button>
              ))}
              {referrerMatch && (
                <button
                  type="button"
                  onClick={() => { setReferrer(referrerMatch); setReferrerMatch(null); }}
                  style={{ display: "block", width: "100%", textAlign: "left", marginTop: 6, padding: "10px 12px", borderRadius: 8, border: `1px solid ${COLORS.fairwayLight}`, background: `${COLORS.fairway}22`, color: COLORS.cream, fontFamily: SYS, fontSize: 14, cursor: "pointer" }}
                >
                  Use referral code {referrerMatch.code}
                  <span style={{ ...small, marginLeft: 8 }}>£5 off the yearly plan</span>
                </button>
              )}
              {searched && !coaches.length && !referrerMatch && <div style={{ ...small, marginTop: 6 }}>No coach or referral code found. You can skip this and add a coach later in Settings.</div>}
            </>
          )}
        </div>

        <div style={{ marginTop: 18, padding: "12px", borderRadius: 10, background: `${COLORS.turfDark}`, border: `1px solid ${COLORS.creamDim}1f` }}>
          <div style={{ fontSize: 14 }}>
            {trialAvailable ? (
              <>Free for 30 days, then <strong>{info.price} a {info.per}</strong>.</>
            ) : (
              <>You'll be charged <strong>{info.price} a {info.per}</strong> today.</>
            )}
          </div>
          <div style={{ ...small, marginTop: 4 }}>
            {trialAvailable
              ? "You add a card to start. We email you before the trial ends, and you pay nothing if you cancel before then. Renews automatically until you cancel."
              : "Renews automatically until you cancel."}{" "}
            <a href="https://thepracticeapp.co.uk/terms.html" target="_blank" rel="noreferrer" style={{ color: COLORS.fairwayLight }}>Terms</a>
            {" · "}
            <a href="https://thepracticeapp.co.uk/refunds.html" target="_blank" rel="noreferrer" style={{ color: COLORS.fairwayLight }}>Refunds</a>
            {" · "}
            <a href="https://thepracticeapp.co.uk/privacy.html" target="_blank" rel="noreferrer" style={{ color: COLORS.fairwayLight }}>Privacy</a>
          </div>
        </div>

        {error && <div style={{ marginTop: 12, fontSize: 12, color: COLORS.flag }}>{error}</div>}

        <button
          type="button"
          onClick={go}
          disabled={busy}
          style={{ width: "100%", marginTop: 16, padding: "13px 0", borderRadius: 10, border: "none", background: busy ? `${COLORS.fairway}66` : COLORS.fairway, color: COLORS.cream, fontFamily: SYS, fontSize: 18, letterSpacing: 1, cursor: busy ? "wait" : "pointer" }}
        >
          {busy ? "OPENING SECURE CHECKOUT…" : trialAvailable ? "START FREE TRIAL" : "SUBSCRIBE"}
        </button>
        <div style={{ ...small, textAlign: "center", marginTop: 8 }}>Payment is handled securely by Stripe.</div>
      </div>

      <div style={{ maxWidth: 460, margin: "16px auto 0", textAlign: "center" }}>
        {!user.emailVerified && (
          <div style={{ ...small, marginBottom: 14 }}>
            Been given free access? Verify your email first.{" "}
            {verifyState === "sent" || verifyState === "still" || verifyState === "checking" ? (
              <>
                We've sent a link to {user.email}.{" "}
                <button type="button" onClick={checkVerified} style={linkBtn}>{verifyState === "checking" ? "Checking…" : "I've verified"}</button>
                {verifyState === "still" && <span style={{ color: COLORS.sand }}> Not verified yet.</span>}
              </>
            ) : (
              <button type="button" onClick={sendVerify} style={linkBtn}>Send verification email</button>
            )}
          </div>
        )}
        {!lapsed && onExplore && (
          <div style={{ marginBottom: 8 }}>
            <button type="button" onClick={onExplore} style={linkBtn}>Look around the app first</button>
          </div>
        )}
        {lapsed && onBackToReadOnly && (
          <button type="button" onClick={onBackToReadOnly} style={linkBtn}>View my history (read-only)</button>
        )}
        {lapsed && onExport && (
          <div style={{ marginTop: 8 }}>
            <button type="button" onClick={onExport} style={linkBtn}>Export my data</button>
          </div>
        )}
        <div style={{ marginTop: 8 }}>
          <button type="button" onClick={onSignOut} style={linkBtn}>Log out</button>
        </div>
        {lapsed && access && access.sub && access.sub.currentPeriodEnd ? (
          <div style={{ ...small, marginTop: 10 }}>Last billing period ended {formatDate(access.sub.currentPeriodEnd)}.</div>
        ) : null}
      </div>
    </div>
  );
}
const linkBtn = { background: "none", border: "none", color: COLORS.creamDim, textDecoration: "underline", cursor: "pointer", fontFamily: SYS, fontSize: 12, padding: 2 };
