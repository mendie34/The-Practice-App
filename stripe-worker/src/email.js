// Transactional email for The Practice App: welcome, cancellation, monthly summary.
// Sent through Resend's HTTP API. If RESEND_API_KEY is not set, nothing is sent and nothing breaks.

const APP_URL = "https://app.thepracticeapp.co.uk";
const SITE_URL = "https://thepracticeapp.co.uk";
const SUPPORT = "info@thepracticeapp.co.uk";
const GREEN = "#3FA377";

const PLANS = {
  monthly: { label: "Monthly", price: "£3.99", per: "month" },
  yearly: { label: "Yearly", price: "£39.99", per: "year" },
  yearly_coach: { label: "Yearly (coach rate)", price: "£34.99", per: "year" },
};

const esc = (s) =>
  String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

export function formatDate(ms) {
  if (!ms) return "";
  return new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/London" });
}

// ---------- shared building blocks (dark, matches the app) ----------
const IMG = SITE_URL + "/images/email";
const CREAM = "#F2F0EB";
const h2 = (t) => `<h2 style="margin:0 0 8px;font-size:18px;line-height:1.3;color:${CREAM};letter-spacing:.3px">${t}</h2>`;
const p = (t, extra = "") => `<p style="margin:0 0 12px;font-size:15px;line-height:1.6;color:#D8D6D0;${extra}">${t}</p>`;
const small = (t) => `<p style="margin:0 0 10px;font-size:13px;line-height:1.5;color:#9a9a94">${t}</p>`;
const section = (inner, pad = "14px 24px 4px") => `<tr><td style="padding:${pad}">${inner}</td></tr>`;
const eyebrow = (t) => `<div style="font-size:11px;letter-spacing:1.8px;color:#9a9a94;font-weight:700;margin:4px 0 8px">${t}</div>`;
const pill = (t, bg, fg) => `<span style="display:inline-block;background:${bg};color:${fg};font-size:12px;font-weight:700;padding:5px 12px;border-radius:20px">${t}</span>`;
const button = (href, label, color = GREEN, fg = "#0f1a14") =>
  `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:14px 0 16px"><tr><td style="background:${color};border-radius:10px"><a href="${href}" style="display:inline-block;padding:14px 28px;color:${fg};font-weight:800;font-size:15px;letter-spacing:.4px;text-decoration:none">${label}</a></td></tr></table>`;
const img = (src, alt, w = "100%") => `<img src="${src}" alt="${esc(alt)}" width="${w === "100%" ? "552" : w}" style="display:block;width:${w};max-width:100%;height:auto;border:0;border-radius:12px;margin:6px auto 10px">`;
const bullets = (items) =>
  `<ul style="margin:0 0 12px;padding:0 0 0 20px;font-size:14px;line-height:1.7;color:#D8D6D0">${items.map((i) => `<li style="margin-bottom:4px">${i}</li>`).join("")}</ul>`;
const step = (n, title, body) =>
  `<tr><td style="vertical-align:top;padding:0 12px 14px 0;width:30px"><div style="width:26px;height:26px;border-radius:13px;background:#1f3a2d;color:#4CAF7D;font-weight:700;font-size:13px;line-height:26px;text-align:center">${n}</div></td><td style="padding:0 0 14px;font-size:14px;line-height:1.5;color:${CREAM}"><strong>${title}</strong><br><span style="color:#9a9a94">${body}</span></td></tr>`;
const steps = (list) => `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${list.map((s, i) => step(i + 1, s[0], s[1])).join("")}</table>`;
const panel = (label, inner, bg = "#262624", border = "#3a3a37") =>
  `<div style="border:1px solid ${border};border-radius:12px;padding:6px 18px 10px;background:${bg}"><div style="font-size:11px;letter-spacing:1.4px;text-transform:uppercase;color:#D9AA4C;font-weight:700;padding:12px 0 6px">${label}</div>${inner}</div>`;
const kv = (rows) =>
  `<table role="presentation" width="100%" cellpadding="0" cellspacing="0">${rows
    .map(([k, v]) => `<tr><td style="padding:7px 0;color:#9a9a94;font-size:14px;width:38%;vertical-align:top">${k}</td><td style="padding:7px 0;color:${CREAM};font-size:14px;font-weight:600">${v}</td></tr>`)
    .join("")}</table>`;

function layout({ title, preheader, body, footerReason, unsubUrl, unsubLabel = "Unsubscribe from monthly summaries" }) {
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="color-scheme" content="dark"><title>${esc(title)}</title></head>
<body style="margin:0;padding:0;background:#141413;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif">
<div style="display:none;max-height:0;overflow:hidden;opacity:0">${esc(preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#141413"><tr><td align="center" style="padding:20px 10px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#1C1C1A;border-radius:16px;overflow:hidden;border:1px solid #2e2e2b">
  <tr><td style="background:#1C1C1A;padding:20px 24px;border-bottom:1px solid #2e2e2b">
    <table role="presentation" cellpadding="0" cellspacing="0"><tr>
      <td style="vertical-align:middle"><img src="${SITE_URL}/images/email/logo-v2.png" width="38" height="38" alt="" style="display:block;border-radius:8px"></td>
      <td style="vertical-align:middle;padding-left:12px;color:${CREAM};font-size:16px;font-weight:700;letter-spacing:1.4px">THE PRACTICE APP</td>
      <td style="vertical-align:middle;padding-left:10px"><span style="display:inline-block;background:#D9AA4C;color:#1C1C1A;font-size:10px;font-weight:800;letter-spacing:1.2px;padding:3px 8px;border-radius:6px">PLAYER</span></td>
    </tr></table>
  </td></tr>
  ${body}
  <tr><td style="background:#161615;padding:18px 24px;border-top:1px solid #2e2e2b">
    <p style="margin:0 0 6px;font-size:12px;line-height:1.6;color:#77776f">${footerReason}</p>
    <p style="margin:0;font-size:12px;line-height:1.6;color:#77776f"><a href="${SITE_URL}/terms.html" style="color:#9a9a94">Terms</a> &middot; <a href="${SITE_URL}/privacy.html" style="color:#9a9a94">Privacy</a> &middot; <a href="${SITE_URL}/refunds.html" style="color:#9a9a94">Refunds</a>${unsubUrl ? ` &middot; <a href="${unsubUrl}" style="color:#9a9a94">${unsubLabel}</a>` : ""}<br>&copy; 2026 Samuel Mendoza, trading as The Practice App, 46 Bath Road, Swindon SN1 4AY</p>
  </td></tr>
</table>
</td></tr></table>
</body></html>`;
}

const signoff = `${section(
  `${p(`Stuck, or have an idea? Just reply to this email or write to <a href="mailto:${SUPPORT}" style="color:#4CAF7D">${SUPPORT}</a>. It comes straight to us.`, "margin:0")}
   ${p("Enjoy the practice,<br><strong>Sam</strong>, The Practice App", "margin:14px 0 0")}`,
  "14px 24px 26px"
)}`;

// A short block explaining why mixed practice beats hitting one shot over and over. Used by the
// welcome email and the monthly summary. Mirrors the "Why it works" page on the website.
const whyVariedHtml = `
${h2("Why you should not practise the same shot over and over")}
${p("Most golfers grab a club, pick one target and hit ball after ball. It feels productive because the shots get better within minutes. That is called <strong>blocked practice</strong>, and it is the most common way to waste a range session.")}
${p("You never hit the same shot twice on the course. Motor-learning research keeps finding that <strong>mixed, random practice feels harder but sticks better</strong>, because every shot makes you decide again: club, target, shape. That decision is the skill you take to the first tee.")}
${bullets([
  "<strong>Change something every shot.</strong> A new target, a new club or a new shot shape. The app randomises targets for you by default.",
  "<strong>Hit it like it counts.</strong> A practice swing and a swing to win are the same motion in a different world. A score you cannot take back rehearses the pressure before it matters.",
  "<strong>Keep it short.</strong> Fifteen focused minutes, a few times a week, beats one long session of tired swings.",
  "<strong>Be honest with the numbers.</strong> Log where the ball really ended up. The score only helps if it is true.",
])}`;

// ======================================================================
// 1. Welcome (sent when the free trial starts)
// info: { firstName, email, plan, trialEnd (ms), coachName }
// ======================================================================
export function welcomeEmail(info) {
  const plan = PLANS[info.plan] || PLANS.yearly;
  const name = (info.firstName || "").trim();
  const greeting = name ? `Hi ${esc(name)},` : "Hi,";
  const trialEnd = formatDate(info.trialEnd);
  const subject = "Welcome to The Practice App: your 30-day free trial has started";

  const rows = [
    ["Account email", esc(info.email)],
    ["Plan", `${plan.label}: ${plan.price} a ${plan.per}`],
  ];
  if (info.coachName) rows.push(["Coach", `${esc(info.coachName)} (request sent, they approve it)`]);
  if (trialEnd) {
    rows.push(["Free trial ends", trialEnd]);
    rows.push(["First payment", `${plan.price} on ${trialEnd}, unless you cancel before then`]);
  }

  const body = [
    section(
      `<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#F2F0EB">Welcome, and thank you for signing up.</h1>
       ${p(greeting)}
       ${p("Your 30-day free trial has started and everything is unlocked. The Practice App scores every drill like a round, so you can see which shots cost you strokes and prove that you are getting better.")}`,
      "30px 24px 8px"
    ),
    section(img(`${IMG}/hero-phones-v2.jpg`, "Landing Zone and Pressure Three in The Practice App"), "0 24px 8px"),
    section(
      panel(
        "Your sign-up details",
        `${kv(rows)}<p style="margin:8px 0 4px;font-size:13px;line-height:1.5;color:#9a9a94">Cancel any time before the trial ends and you will not be charged. Go to Settings, then Subscription, inside the app. We will also email you a reminder before your trial ends.</p>`
      ),
      "8px 24px 8px"
    ),
    section(
      `${h2("Get the app on your phone")}
       ${small("There is nothing to download from the App Store. It runs in your browser and installs to your home screen like any other app.")}
       ${button(APP_URL + "/", "Open The Practice App")}
       ${steps([
         ["iPhone", `Open <a href="${APP_URL}/" style="color:#4CAF7D">app.thepracticeapp.co.uk</a> in <strong>Safari</strong>, tap the Share button, then <strong>Add to Home Screen</strong>.`],
         ["Android", "Open it in <strong>Chrome</strong> and tap <strong>Install</strong> when it appears (or the menu, then Install app)."],
         ["Sign in", "Use the email and password you just created. Your practice is saved to your account, so it follows you to any device."],
       ])}`,
      "22px 24px 4px"
    ),
    section(
      `${h2("How to use it in five minutes")}
       ${steps([
         ["Pick something to work on", "From Home, choose <strong>The Range</strong>, <strong>Short Game</strong>, <strong>Putting</strong> or <strong>Yardages</strong>. Not sure? Start with <strong>Distance Control</strong> or the <strong>9-ball game</strong>."],
         ["Hit the shot, log the result", "The app gives you a target. Hit it, then enter your carry and how far left or right it finished. It takes a few seconds a shot."],
         ["See your score", "Every result is scored with <strong>strokes gained</strong> against a baseline you choose, from a 30 handicap up to PGA Tour. Tap <strong>Analysis</strong> to see your trends, your miss pattern and which shots cost you most."],
         ["Come back and beat it", "Aim for three short sessions a week. The share card on each game lets you post your score, and <strong>Compete</strong> lets you play friends head to head."],
       ])}`,
      "18px 24px 4px"
    ),
    section(`<div style="text-align:center">${img(`${IMG}/phone-analysis.jpg`, "The Analysis screen: strokes gained, trends and miss patterns", "260px")}<div style="font-size:12px;color:#9a9a94;margin:-2px 0 6px">The Analysis tab: your scores, trends and miss pattern.</div></div>`, "0 24px 4px"),
    section(
      `${h2("What you get")}
       ${bullets([
         "<strong>Every drill scored like a round</strong>, so a putt, a chip and a drive sit on the same scale.",
         "<strong>The new games:</strong> Pressure Three and Streak on the range, and Landing Zone in the short game.",
         "<strong>Your real miss</strong>: dispersion maps and miss patterns that show where the ball actually goes.",
         "<strong>Proof of progress</strong>: trends over time, so you can see practice paying off.",
         "<strong>Your coach in the loop</strong>: connect them in Settings, then Add coach, and they can see your practice between lessons.",
         "<strong>Works offline</strong> on the range, and syncs when you are back online.",
       ])}`,
      "18px 24px 4px"
    ),
    section(`<div style="background:#1f3a2d;border:1px solid #2f5240;border-radius:12px;padding:18px 18px 6px">${whyVariedHtml}</div>`, "18px 24px 8px"),
    signoff,
  ].join("");

  const html = layout({
    title: subject,
    preheader: "Your free trial is on. Here is how to get the app on your phone, how to use it, and why mixing up your practice matters.",
    body,
    footerReason: `You are receiving this because you started a free trial of The Practice App with ${esc(info.email)}.`,
  });

  const text = [
    greeting.replace(/&#39;/g, "'"),
    "",
    "Welcome, and thank you for signing up. Your 30-day free trial has started and everything is unlocked.",
    "",
    "YOUR SIGN-UP DETAILS",
    `Account email: ${info.email}`,
    `Plan: ${plan.label}: ${plan.price} a ${plan.per}`,
    ...(info.coachName ? [`Coach: ${info.coachName} (request sent, they approve it)`] : []),
    ...(trialEnd ? [`Free trial ends: ${trialEnd}`, `First payment: ${plan.price} on ${trialEnd}, unless you cancel before then`] : []),
    "Cancel any time before the trial ends and you will not be charged: Settings > Subscription in the app.",
    "",
    "GET THE APP ON YOUR PHONE (nothing to download from the App Store)",
    `Open ${APP_URL}/`,
    "iPhone: open it in Safari, tap Share, then Add to Home Screen.",
    "Android: open it in Chrome and tap Install.",
    "",
    "HOW TO USE IT",
    "1. Pick something to work on: The Range, Short Game, Putting or Yardages.",
    "2. Hit the shot, log the carry and how far left or right it finished.",
    "3. See your strokes gained score and trends in Analysis.",
    "4. Aim for three short sessions a week.",
    "",
    "WHY NOT TO PRACTISE THE SAME SHOT OVER AND OVER",
    "Hitting one club at one target feels productive but it is blocked practice. You never hit the same shot twice on the course. Mixed, random practice feels harder and sticks better: change the target, club or shape every shot, hit it like it counts, keep sessions short, and log the real result.",
    "",
    `Stuck or have an idea? Reply to this email or write to ${SUPPORT}.`,
    "",
    "Enjoy the practice,",
    "Sam, The Practice App",
  ].join("\n");
  return { subject, html, text };
}

// ======================================================================
// 2. Cancellation (sent when someone cancels and still has access)
// info: { firstName, email, accessUntil (ms), plan, inTrial }
// ======================================================================
export function cancelEmail(info) {
  const plan = PLANS[info.plan] || PLANS.yearly;
  const name = (info.firstName || "").trim();
  const greeting = name ? `Hi ${esc(name)},` : "Hi,";
  const until = formatDate(info.accessUntil);
  const subject = until ? `Your Practice App cancellation is confirmed. You still have access until ${until}` : "Your Practice App cancellation is confirmed";
  const yearlyPerMonth = "£3.33";

  const body = [
    section(
      `<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:#F2F0EB">We are sorry to see you go.</h1>
       ${p(greeting)}
       ${p(`Your cancellation is confirmed. ${info.inTrial ? "You will not be charged." : "You will not be charged again."}${until ? ` You keep full access until <strong>${until}</strong>.` : ""}`)}
       ${p("There is nothing more to do. But if there is any chance we can make it work for you, here is what we would say if we were chatting at the range.")}`,
      "30px 24px 8px"
    ),
    section(
      panel(
        "Changed your mind?",
        `${p(`You can undo this in a couple of taps while you still have access: open the app, go to <strong>Settings</strong>, then <strong>Subscription</strong>, and choose to keep your plan.`, "margin:0 0 12px")}
         ${button(APP_URL + "/", "Open the app and keep my plan")}`,
        "#1f3a2d",
        "#2f5240"
      ),
      "8px 24px 8px"
    ),
    section(
      `${h2("Was it one of these?")}
       ${bullets([
         "<strong>\"I forgot to use it.\"</strong> Fair. The best fix is small: one 10-minute session twice a week. Open the <strong>9-ball game</strong> before you leave for the range, and that is your practice sorted.",
         `<strong>"I wasn't sure it was working."</strong> Give it a few more weeks of data. The Analysis tab shows your trend and your real miss pattern, and that only gets useful after a handful of sessions.`,
         `<strong>"It's the price."</strong> The yearly plan is ${PLANS.yearly.price}, which works out at about ${yearlyPerMonth} a month. If you work with a coach, name them when you sign up for ${PLANS.yearly_coach.price} a year.`,
         "<strong>\"It didn't do something I wanted.\"</strong> Tell us. We read every reply and we build from them.",
       ])}`,
      "18px 24px 4px"
    ),
    section(
      `<div style="text-align:center">${img(`${IMG}/phone-home.jpg`, "Your practice home screen", "230px")}<div style="font-size:12px;color:#9a9a94;margin:-2px 0 10px">Everything you have built is still here if you come back.</div></div>
       ${h2("What happens next")}
       ${bullets([
         until ? `Everything works as normal until <strong>${until}</strong>.` : "Everything works as normal until your access ends.",
         "Your practice history stays in your account. If you come back later, it is all still there.",
         "Cancelling does not delete your account. If you want your data deleted, just email us and we will do it.",
       ])}`,
      "14px 24px 4px"
    ),
    section(
      `${p(`<strong>One favour.</strong> If you have 30 seconds, hit reply and tell us the main reason you are leaving. One line is plenty. It helps us more than you would think, and I read every one personally.`)}`,
      "10px 24px 4px"
    ),
    section(`<div style="background:#262624;border:1px solid #3a3a37;border-radius:12px;padding:16px 18px 4px">
      ${h2("One last thought")}
      ${p("Whatever you decide, do not fall back into hitting the same club at the same target. Mix up your targets, keep it short and hit every ball like it counts. That is where the improvement is, with or without us.")}
    </div>`, "14px 24px 8px"),
    signoff,
  ].join("");

  const html = layout({
    title: subject,
    preheader: until ? `You still have full access until ${until}. Changed your mind? Here is how to keep your plan.` : "Your cancellation is confirmed. Changed your mind? Here is how to keep your plan.",
    body,
    footerReason: `You are receiving this because you cancelled your subscription to The Practice App (${esc(plan.label)}) with ${esc(info.email)}.`,
  });

  const text = [
    greeting.replace(/&#39;/g, "'"),
    "",
    "We are sorry to see you go. Your cancellation is confirmed." + (until ? ` You keep full access until ${until}.` : ""),
    "",
    "CHANGED YOUR MIND?",
    "Open the app, go to Settings > Subscription and choose to keep your plan.",
    `${APP_URL}/`,
    "",
    "WAS IT ONE OF THESE?",
    "- I forgot to use it: one 10-minute session twice a week is enough. Try the 9-ball game.",
    "- I was not sure it was working: give it a few weeks of data, then check the Analysis tab.",
    `- It is the price: yearly is ${PLANS.yearly.price} (about ${yearlyPerMonth} a month), or ${PLANS.yearly_coach.price} a year with a coach.`,
    "- It did not do something I wanted: tell us, we read every reply.",
    "",
    "WHAT HAPPENS NEXT",
    "Everything works until your access ends. Your history stays in your account. Cancelling does not delete your account; email us if you want your data deleted.",
    "",
    "One favour: reply and tell us the main reason you are leaving. One line is plenty.",
    "",
    `Questions? ${SUPPORT}`,
    "",
    "Sam, The Practice App",
  ].join("\n");
  return { subject, html, text };
}

// ======================================================================
// 3. Monthly summary
// ======================================================================
const AREAS = [
  { name: "Range", keys: ["golf:sessions", "tee:sessions", "range:nineBallSessions", "range:pressureSessions", "range:streakSessions"] },
  { name: "Short game", keys: ["shortgame:sessions", "shortgame:landingZoneSessions"] },
  { name: "Putting", keys: ["putting:sessions", "putting:clockSessions", "putting:paceSessions", "putting:startLineSessions"] },
  { name: "Yardages", keys: ["wedgematrix:completed", "gapping:completed"] },
  { name: "Compete", keys: ["compete:sessions", "compete:shortgame:sessions", "compete:putting:sessions"] },
];
export const SUMMARY_KEYS = AREAS.flatMap((a) => a.keys);

// Games worth suggesting if the player has never tried them. `key` is the storage key that proves they have.
const GAMES = [
  { key: "range:pressureSessions", name: "Pressure Three", where: "The Range", blurb: "Hit three in a row inside your window to bank it. Every shot has a score you cannot take back.", img: "phone-pressure.jpg" },
  { key: "shortgame:landingZoneSessions", name: "Landing Zone", where: "Short Game", blurb: "The app names the zone to land it in. Pick the carry, not just the pin.", img: "phone-landing.jpg" },
  { key: "range:streakSessions", name: "Streak", where: "The Range", blurb: "How long can you keep the ball inside the window? Beat your best streak.", img: "" },
  { key: "range:nineBallSessions", name: "9-ball game", where: "The Range", blurb: "Nine shots, about ten minutes, one score on the board.", img: "phone-nineball.jpg" },
  { key: "putting:clockSessions", name: "Clock putting", where: "Putting", blurb: "Putts from around the hole, scored. Quick to play and honest about your short stuff.", img: "" },
  { key: "wedgematrix:completed", name: "Wedge Matrix", where: "Yardages", blurb: "Know your real carry for every wedge and swing length.", img: "" },
];

function shotsIn(s) {
  if (Array.isArray(s.shots)) return s.shots.length;
  if (Array.isArray(s.putts)) return s.putts.length;
  if (typeof s.total === "number") return s.total;
  return 0;
}

function parseList(raw) {
  try {
    const v = typeof raw === "string" ? JSON.parse(raw) : raw;
    return Array.isArray(v) ? v : [];
  } catch (e) {
    return [];
  }
}

const ukDay = (t) => new Date(t).toLocaleDateString("en-CA", { timeZone: "Europe/London" });

// data: { [storageKey]: rawJsonString }. [startMs, endMs) is the month being summarised.
export function summariseMonth(data, startMs, endMs, prevStartMs) {
  const out = { sessions: 0, days: 0, shots: 0, prevSessions: 0, areas: [], dayCounts: [], bestStreak: 0, everPlayed: [] };
  const days = new Set();
  const played = new Set();
  for (const area of AREAS) {
    let n = 0;
    for (const key of area.keys) {
      const list = parseList(data[key]);
      if (list.length) played.add(key);
      for (const s of list) {
        const t = new Date(s && s.date).getTime();
        if (!isFinite(t)) continue;
        if (t >= startMs && t < endMs) {
          n++;
          out.shots += shotsIn(s);
          days.add(ukDay(t));
        } else if (t >= prevStartMs && t < startMs) {
          out.prevSessions++;
        }
      }
    }
    out.sessions += n;
    if (n) out.areas.push({ name: area.name, sessions: n });
  }
  out.days = days.size;
  out.dayCounts = [...days].map((d) => Number(d.slice(8, 10))).sort((a, b) => a - b);
  let run = 0, prev = -9;
  for (const d of out.dayCounts) {
    run = d === prev + 1 ? run + 1 : 1;
    prev = d;
    if (run > out.bestStreak) out.bestStreak = run;
  }
  out.everPlayed = [...played];
  out.perf = { cur: perfFor(data, startMs, endMs), prev: perfFor(data, prevStartMs, startMs) };
  out.areas.sort((a, b) => b.sessions - a.sessions);
  return out;
}


// ---- performance metrics (baseline-free, computed from raw shots so they stay true whatever baseline the player uses) ----
const mean = (a) => (a.length ? a.reduce((x, y) => x + y, 0) / a.length : null);
const stdev = (a) => {
  if (a.length < 2) return null;
  const m = mean(a);
  return Math.sqrt(a.reduce((x, y) => x + (y - m) * (y - m), 0) / (a.length - 1));
};
const inRange = (s, a, b) => {
  const t = new Date(s && s.date).getTime();
  return isFinite(t) && t >= a && t < b;
};
function perfFor(data, a, b) {
  const range = [], putts = [], chips = [];
  for (const s of parseList(data["golf:sessions"])) if (inRange(s, a, b) && Array.isArray(s.shots)) range.push(...s.shots);
  for (const s of parseList(data["putting:sessions"])) if (inRange(s, a, b) && Array.isArray(s.putts)) putts.push(...s.putts);
  for (const s of parseList(data["shortgame:sessions"])) if (inRange(s, a, b) && Array.isArray(s.shots)) chips.push(...s.shots);
  const rs = range.filter((x) => x.target > 0 && isFinite(x.diff));
  const off = range.filter((x) => typeof x.offline === "number");
  const ps = putts.filter((x) => x.targetFt > 0 && isFinite(x.strokes));
  const cs = chips.filter((x) => x.target > 0 && isFinite(x.resultFt));
  return {
    range: { n: rs.length, missPct: mean(rs.map((x) => (x.diff / x.target) * 100)), missYds: mean(rs.map((x) => x.diff)), offN: off.length, spread: stdev(off.map((x) => x.offline)), bias: mean(off.map((x) => x.offline)) },
    putting: { n: ps.length, onePutt: ps.length ? (ps.filter((x) => x.strokes === 1).length / ps.length) * 100 : null, avgStrokes: mean(ps.map((x) => x.strokes)) },
    shortgame: { n: cs.length, prox: mean(cs.map((x) => (Math.max(x.resultFt, 0) / (x.target * 3)) * 100)), avgFt: mean(cs.map((x) => x.resultFt)) },
  };
}
const MIN_N = 5;
// Builds display rows: [{ label, value, sub, dir: "better"|"worse"|"steady"|null, delta }]
export function performanceRows(perf) {
  if (!perf) return [];
  const { cur, prev } = perf;
  const rows = [];
  const cmp = (c, p, lowerBetter, nC, nP) => {
    if (c == null || p == null || nC < MIN_N || nP < MIN_N || p === 0) return { dir: null };
    const rel = (c - p) / Math.abs(p);
    if (Math.abs(rel) < 0.05) return { dir: "steady", rel };
    const better = lowerBetter ? rel < 0 : rel > 0;
    return { dir: better ? "better" : "worse", rel };
  };
  if (cur.range.n >= MIN_N) {
    const c = cmp(cur.range.missPct, prev.range.missPct, true, cur.range.n, prev.range.n);
    rows.push({ key: "range", label: "Distance control", value: `${cur.range.missPct.toFixed(1)}%`, unit: "average miss", sub: `${cur.range.missYds.toFixed(1)} yards from target on average, ${cur.range.n} shots`, prevText: prev.range.n >= MIN_N ? `${prev.range.missPct.toFixed(1)}% last month` : "", ...c });
  }
  if (cur.range.offN >= MIN_N && cur.range.spread != null) {
    const c = cmp(cur.range.spread, prev.range.spread, true, cur.range.offN, prev.range.offN);
    const b = cur.range.bias;
    const side = Math.abs(b) >= 1.5 ? `Your misses lean ${b > 0 ? "right" : "left"} by about ${Math.abs(b).toFixed(1)} yards.` : "Your misses are not leaning either way.";
    rows.push({ key: "disp", label: "Dispersion", value: `${cur.range.spread.toFixed(1)} y`, unit: "left to right spread", sub: side, prevText: prev.range.offN >= MIN_N && prev.range.spread != null ? `${prev.range.spread.toFixed(1)} y last month` : "", ...c });
  }
  if (cur.shortgame.n >= MIN_N) {
    const c = cmp(cur.shortgame.prox, prev.shortgame.prox, true, cur.shortgame.n, prev.shortgame.n);
    rows.push({ key: "short", label: "Short game", value: `${cur.shortgame.prox.toFixed(0)}%`, unit: "average proximity", sub: `Finishing about ${cur.shortgame.avgFt.toFixed(1)} ft from the hole, as a share of shot distance. ${cur.shortgame.n} shots`, prevText: prev.shortgame.n >= MIN_N ? `${prev.shortgame.prox.toFixed(0)}% last month` : "", ...c });
  }
  if (cur.putting.n >= MIN_N) {
    const c = cmp(cur.putting.onePutt, prev.putting.onePutt, false, cur.putting.n, prev.putting.n);
    rows.push({ key: "putt", label: "Putting", value: `${cur.putting.onePutt.toFixed(0)}%`, unit: "holed first time", sub: `${cur.putting.avgStrokes.toFixed(2)} strokes per putt attempt, ${cur.putting.n} putts`, prevText: prev.putting.n >= MIN_N ? `${prev.putting.onePutt.toFixed(0)}% last month` : "", ...c });
  }
  return rows;
}

// Returns the UK calendar month before `now`: { startMs, endMs, prevStartMs, label }
export function lastMonthRange(now = new Date()) {
  const y = now.getUTCFullYear(), m = now.getUTCMonth();
  const startMs = Date.UTC(y, m - 1, 1), endMs = Date.UTC(y, m, 1), prevStartMs = Date.UTC(y, m - 2, 1);
  const label = new Date(startMs).toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  return { startMs, endMs, prevStartMs, label, key: `${new Date(startMs).getUTCFullYear()}-${String(new Date(startMs).getUTCMonth() + 1).padStart(2, "0")}` };
}

const TIPS = [
  "Change the target on every shot. The app randomises it for you, so leave that switched on.",
  "Fifteen minutes with a score at the end beats an hour of ball-beating. Short and often wins.",
  "Log where the ball really finished, not where you wish it had. Honest numbers are the only ones that help.",
  "Play the shot you fear most from your Analysis tab. Your miss pattern shows you exactly which one it is.",
];

// Month calendar as an email-safe table. practised = array of day-of-month numbers.
function calendarHtml(monthStartMs, practised) {
  const d = new Date(monthStartMs);
  const y = d.getUTCFullYear(), m = d.getUTCMonth();
  const dim = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const offset = (new Date(Date.UTC(y, m, 1)).getUTCDay() + 6) % 7; // Monday first
  const set = new Set(practised);
  const head = ["M", "T", "W", "T", "F", "S", "S"].map((c) => `<td align="center" style="padding:0 0 6px;font-size:10px;letter-spacing:1px;color:#77776f">${c}</td>`).join("");
  const cells = [];
  for (let i = 0; i < offset; i++) cells.push("");
  for (let day = 1; day <= dim; day++) cells.push(day);
  while (cells.length % 7) cells.push("");
  let rows = "";
  for (let i = 0; i < cells.length; i += 7) {
    rows += "<tr>" + cells.slice(i, i + 7).map((c) => {
      if (c === "") return `<td style="padding:2px"></td>`;
      const on = set.has(c);
      return `<td align="center" style="padding:2px"><div style="width:100%;max-width:38px;margin:0 auto;height:34px;line-height:34px;border-radius:9px;font-size:12px;font-weight:${on ? 700 : 400};background:${on ? GREEN : "#262624"};color:${on ? "#0f1a14" : "#6b6b66"}">${c}</div></td>`;
    }).join("") + "</tr>";
  }
  return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${head}</tr>${rows}</table>`;
}

const bar = (pct, color = GREEN) =>
  `<div style="background:#3a3a37;border-radius:6px;height:10px;overflow:hidden"><div style="width:${Math.max(3, Math.min(100, pct))}%;height:10px;background:${color};border-radius:6px"></div></div>`;

// info: { firstName, email, month (label), monthStartMs, stats (from summariseMonth), unsubUrl }
export function monthlyEmail(info) {
  const name = (info.firstName || "").trim();
  const greeting = name ? `Hi ${esc(name)},` : "Hi,";
  const s = info.stats;
  const active = s.sessions > 0;
  const subject = active
    ? `Your ${info.month} practice: ${s.sessions} session${s.sessions === 1 ? "" : "s"} on ${s.days} day${s.days === 1 ? "" : "s"}`
    : `Your ${info.month} practice summary`;
  const delta = s.sessions - s.prevSessions;
  const monthStartMs = info.monthStartMs || Date.UTC(new Date().getUTCFullYear(), new Date().getUTCMonth() - 1, 1);
  const nextLabel = new Date(Date.UTC(new Date(monthStartMs).getUTCFullYear(), new Date(monthStartMs).getUTCMonth() + 1, 1)).toLocaleDateString("en-GB", { month: "long", timeZone: "UTC" });
  const monthIdx = new Date(monthStartMs).getUTCMonth();

  const deltaPill = !s.prevSessions
    ? ""
    : delta > 0
    ? pill(`&#9650; ${delta} more than the month before`, GREEN, "#0f1a14")
    : delta < 0
    ? pill(`&#9660; ${Math.abs(delta)} fewer than the month before`, "#3a2a28", "#E0655A")
    : pill("Same as the month before", "#3a3a37", "#D8D6D0");

  // Untried games first, then pad with the least-practised areas so there are always three ideas.
  const played = new Set(s.everPlayed || []);
  const untried = GAMES.filter((g) => !played.has(g.key));
  const tryCards = untried.slice(0, 3).map((g) => ({ title: g.name, where: g.where, blurb: g.blurb, tag: "NEW FOR YOU" }));
  if (tryCards.length < 3) {
    const seen = new Set(s.areas.map((a) => a.name));
    const quiet = AREAS.filter((a) => !seen.has(a.name) && a.name !== "Compete").slice(0, 3 - tryCards.length);
    for (const a of quiet) tryCards.push({ title: a.name, where: "Home", blurb: `You did not touch ${a.name.toLowerCase()} in ${info.month}. One short session keeps your all-round picture honest.`, tag: "NEGLECTED" });
  }
  while (tryCards.length < 3 && s.areas.length) {
    const a = s.areas[tryCards.length % s.areas.length];
    tryCards.push({ title: a.name, where: "Home", blurb: `Your strongest habit. Take it up a level: change the target or club on every shot.`, tag: "KEEP GOING" });
  }
  const tryHtml = tryCards.map((c) =>
    `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:10px;background:#262624;border:1px solid #3a3a37;border-radius:12px"><tr><td style="padding:14px 16px">
       <div style="font-size:10px;letter-spacing:1.4px;color:#D9AA4C;font-weight:700">${c.tag} &middot; ${esc(c.where).toUpperCase()}</div>
       <div style="font-size:17px;font-weight:700;color:#F2F0EB;margin:4px 0 4px;letter-spacing:.3px">${esc(c.title)}</div>
       <div style="font-size:13px;line-height:1.5;color:#9a9a94">${esc(c.blurb)}</div>
     </td></tr></table>`).join("");


  const perfRows = performanceRows(s.perf);
  const better = perfRows.filter((r) => r.dir === "better").sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel));
  const worse = perfRows.filter((r) => r.dir === "worse").sort((a, b) => Math.abs(b.rel) - Math.abs(a.rel));
  const chip = (r) =>
    r.dir === "better" ? pill("&#9650; Improving", "#1f3a2d", "#4CAF7D")
    : r.dir === "worse" ? pill("&#9660; Slipping", "#3a2a28", "#E0655A")
    : r.dir === "steady" ? pill("Steady", "#33332f", "#D8D6D0") : "";
  const perfHtml = perfRows.length
    ? perfRows.map((r) =>
        `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:10px;background:#262624;border:1px solid #3a3a37;border-radius:12px"><tr><td style="padding:14px 16px">
           <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
             <td style="font-size:11px;letter-spacing:1.4px;color:#9a9a94;font-weight:700">${esc(r.label).toUpperCase()}</td>
             <td align="right">${chip(r)}</td></tr></table>
           <div style="margin:6px 0 2px"><span style="font-size:30px;font-weight:800;color:#F2F0EB">${esc(r.value)}</span> <span style="font-size:13px;color:#9a9a94">${esc(r.unit)}</span></div>
           <div style="font-size:13px;line-height:1.5;color:#9a9a94">${esc(r.sub)}${r.prevText ? ` <span style="color:#77776f">&middot; ${esc(r.prevText)}</span>` : ""}</div>
         </td></tr></table>`).join("")
    : "";
  const headline = better.length
    ? `Biggest gain: your <strong style="color:#4CAF7D">${esc(better[0].label.toLowerCase())}</strong>${better[0].prevText ? ` went from ${esc(better[0].prevText.replace(" last month", ""))} to ${esc(better[0].value)}` : ` is at ${esc(better[0].value)}`}. That is practice paying off.`
    : "";
  const focus = worse.length
    ? `Worth a look: <strong style="color:#E0655A">${esc(worse[0].label.toLowerCase())}</strong> slipped from ${esc(worse[0].prevText.replace(" last month", ""))} to ${esc(worse[0].value)}. Two short sessions on it this month is the quickest fix.`
    : "";

  const goal = Math.max(s.sessions + 1, 4);
  const topArea = s.areas[0];
  const maxArea = topArea ? topArea.sessions : 1;
  const areaRows = s.areas.map((a) =>
    `<tr><td style="padding:6px 0;width:84px;font-size:13px;color:#D8D6D0;vertical-align:middle">${esc(a.name)}</td><td style="padding:6px 10px;vertical-align:middle">${bar((a.sessions / maxArea) * 100)}</td><td style="padding:6px 0;width:24px;text-align:right;font-size:13px;font-weight:700;color:#F2F0EB;vertical-align:middle">${a.sessions}</td></tr>`).join("");

  const tile = (n, label) =>
    `<td align="center" style="padding:12px 4px"><div style="font-size:32px;font-weight:800;color:#F2F0EB;line-height:1.05">${n}</div><div style="font-size:10px;letter-spacing:1.3px;text-transform:uppercase;color:#9a9a94;margin-top:5px">${label}</div></td>`;

  const heroBlock = active
    ? `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#262624;border:1px solid #3a3a37;border-radius:14px"><tr><td align="center" style="padding:22px 12px 6px">
         <div style="font-size:11px;letter-spacing:2px;color:#D9AA4C;font-weight:700">${esc(info.month).toUpperCase()}</div>
         <div style="font-size:72px;line-height:1;font-weight:800;color:${GREEN};margin:6px 0 2px">${s.sessions}</div>
         <div style="font-size:13px;letter-spacing:2px;color:#D8D6D0;font-weight:700">SESSION${s.sessions === 1 ? "" : "S"} LOGGED</div>
         <div style="margin:12px 0 4px">${deltaPill}</div>
       </td></tr>
       <tr><td style="padding:6px 8px 12px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>${tile(s.days, "Practice days")}${s.shots ? tile(s.shots, "Shots logged") : ""}${s.bestStreak > 1 ? tile(s.bestStreak, "Day streak") : ""}</tr></table></td></tr></table>`
    : `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#262624;border:1px solid #3a3a37;border-radius:14px"><tr><td align="center" style="padding:26px 18px">
         <div style="font-size:11px;letter-spacing:2px;color:#D9AA4C;font-weight:700">${esc(info.month).toUpperCase()}</div>
         <div style="font-size:22px;font-weight:800;color:#F2F0EB;margin:8px 0 6px">A quiet month on the course side</div>
         <div style="font-size:14px;line-height:1.6;color:#9a9a94">Nothing logged, and that is fine. Nine shots and ten minutes gets you a score back on the board.</div>
       </td></tr></table>`;

  const body = [
    section(
      `${p(greeting, "margin:0 0 4px")}
       ${active ? p(`Here is how ${esc(info.month)} went. Your practice, scored.`, "margin:0 0 16px") : p(`You did not log any practice in ${esc(info.month)}. Here is an easy way back in.`, "margin:0 0 16px")}
       ${heroBlock}`,
      "26px 24px 8px"
    ),
    perfRows.length
      ? section(
          `${eyebrow("HOW YOU PERFORMED")}
           ${headline ? p(headline, "margin:0 0 8px;font-size:14px") : ""}${focus ? p(focus, "margin:0 0 10px;font-size:14px") : ""}
           ${perfHtml}`,
          "14px 24px 4px"
        )
      : "",
    active
      ? section(
          `${eyebrow("YOUR MONTH")}
           <div style="background:#262624;border:1px solid #3a3a37;border-radius:14px;padding:16px 16px 12px">${calendarHtml(monthStartMs, s.dayCounts || [])}
             <div style="font-size:12px;color:#9a9a94;margin-top:10px">${s.days} green day${s.days === 1 ? "" : "s"}.${s.bestStreak > 1 ? ` Your best run was ${s.bestStreak} days in a row.` : " Back to back days build the habit fastest."}</div></div>`,
          "14px 24px 8px"
        )
      : "",
    active && s.areas.length
      ? section(
          `${eyebrow("WHERE YOU PRACTISED")}
           <div style="background:#262624;border:1px solid #3a3a37;border-radius:14px;padding:10px 16px"><table role="presentation" width="100%" cellpadding="0" cellspacing="0">${areaRows}</table></div>`,
          "10px 24px 8px"
        )
      : "",
    section(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#1f3a2d;border:1px solid #2f5240;border-radius:14px"><tr><td style="padding:18px 18px 16px">
         <div style="font-size:11px;letter-spacing:1.6px;color:#4CAF7D;font-weight:700">YOUR ${esc(nextLabel).toUpperCase()} TARGET</div>
         <div style="font-size:22px;font-weight:800;color:#F2F0EB;margin:6px 0 10px">${goal} sessions</div>
         ${active ? bar((s.sessions / goal) * 100, "#4CAF7D") : bar(5, "#4CAF7D")}
         <div style="font-size:13px;line-height:1.5;color:#b7d9c6;margin-top:10px">${active ? `You did ${s.sessions} in ${esc(info.month)}. One more than that gets you there, about one short session a week.` : "About one short session a week. Start with the first one this week."}</div>
       </td></tr></table>
       ${button(APP_URL + "/", "Open the app and start session 1", GREEN, "#0f1a14")}`,
      "14px 24px 4px"
    ),
    section(
      `${eyebrow("TRY THIS WEEK")}${tryHtml}
       ${img(`${IMG}/hero-phones-v2.jpg`, "Landing Zone and Pressure Three in The Practice App")}`,
      "8px 24px 8px"
    ),
    section(
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#262624;border-left:3px solid #D9AA4C;border-radius:4px"><tr><td style="padding:14px 16px">
         <div style="font-size:10px;letter-spacing:1.4px;color:#D9AA4C;font-weight:700">THIS MONTH'S TIP</div>
         <div style="font-size:14px;line-height:1.6;color:#D8D6D0;margin-top:5px">${esc(TIPS[monthIdx % TIPS.length])}</div>
       </td></tr></table>`,
      "6px 24px 4px"
    ),
    signoff,
  ].join("");

  const html = layout({
    title: subject,
    preheader: active
      ? `${s.sessions} session${s.sessions === 1 ? "" : "s"}, ${s.days} practice day${s.days === 1 ? "" : "s"}. Here is your target for ${nextLabel}.`
      : "A quick way back in: nine shots, ten minutes.",
    body,
    footerReason: `You are receiving this monthly summary because you have a Practice App account (${esc(info.email)}). It is a summary of your own practice.`,
    unsubUrl: info.unsubUrl,
  });
  const text = [
    greeting.replace(/&#39;/g, "'"),
    "",
    active ? `Your ${info.month}: ${s.sessions} sessions on ${s.days} practice days${s.shots ? `, ${s.shots} shots logged` : ""}${s.bestStreak > 1 ? `, best run ${s.bestStreak} days in a row` : ""}.` : `You did not log any practice in ${info.month}. Try the 9-ball game: ten minutes, nine shots.`,
    s.prevSessions ? (delta > 0 ? `${delta} more than the month before.` : delta < 0 ? `${Math.abs(delta)} fewer than the month before.` : "Same as the month before.") : "",
    ...(s.areas.length ? ["", ...s.areas.map((a) => `${a.name}: ${a.sessions}`)] : []),
    "",
    ...(perfRows.length ? ["HOW YOU PERFORMED", ...perfRows.map((r) => `${r.label}: ${r.value} ${r.unit}${r.prevText ? ` (${r.prevText})` : ""}${r.dir === "better" ? " - improving" : r.dir === "worse" ? " - slipping" : ""}`), ""] : []),
    `Your ${nextLabel} target: ${goal} sessions.`,
    "",
    "TRY THIS WEEK",
    ...tryCards.map((c) => `- ${c.title} (${c.where}): ${c.blurb}`),
    "",
    `Open the app: ${APP_URL}/`,
    "",
    "Sam, The Practice App",
    ...(info.unsubUrl ? ["", `Unsubscribe from monthly summaries: ${info.unsubUrl}`] : []),
  ].filter((l) => l !== null).join("\n");
  return { subject, html, text };
}


// ======================================================================
// 4. One-off announcements, sent as Resend Broadcasts (Resend fills in the name and the unsubscribe link).
// ======================================================================
const BC_NAME = "{{{FIRST_NAME|there}}}";
const BC_UNSUB = "{{{RESEND_UNSUBSCRIBE_URL}}}";

export function waitlistEmail() {
  const subject = "The Practice App is live: your 30-day free trial is waiting";
  const body = [
    section(
      `<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:${CREAM}">It is live. Thanks for waiting.</h1>
       ${p(`Hi ${BC_NAME},`)}
       ${p("You joined the waitlist for The Practice App, and today it opens to everyone. It scores every drill like a round, so you can see which shots cost you strokes and prove you are getting better.")}`,
      "30px 24px 8px"
    ),
    section(img(`${IMG}/hero-phones-v2.jpg`, "Landing Zone and Pressure Three in The Practice App"), "0 24px 8px"),
    section(
      `${h2("What is inside")}
       ${bullets([
         "<strong>Range, short game, putting and yardages</strong>, all scored on the same strokes gained scale.",
         "<strong>New pressure games:</strong> Pressure Three, Streak and Landing Zone.",
         "<strong>Your real miss:</strong> dispersion and miss patterns that show where the ball actually goes.",
         "<strong>Compete mode</strong> to play friends head to head, and a way to connect your coach.",
       ])}`,
      "14px 24px 4px"
    ),
    section(
      `${h2("Get started in two minutes")}
       ${button(APP_URL + "/", "Open The Practice App")}
       ${steps([
         ["Create your account", "Then look around with a sample player before you pay anything."],
         ["Start your 30-day free trial", "You add a card, but you are not charged until the trial ends. Cancel any time before then in Settings."],
         ["Put it on your phone", "<strong>iPhone:</strong> open it in Safari, tap Share, then Add to Home Screen. <strong>Android:</strong> open it in Chrome and tap Install. Nothing to download from the App Store."],
       ])}`,
      "14px 24px 4px"
    ),
    section(
      panel("After the trial", `${kv([["Monthly", `${PLANS.monthly.price} a month`], ["Yearly", `${PLANS.yearly.price} a year`], ["Yearly with a coach", `${PLANS.yearly_coach.price} a year (name your coach when you sign up)`]])}`),
      "10px 24px 8px"
    ),
    section(`<div style="background:#1f3a2d;border:1px solid #2f5240;border-radius:12px;padding:18px 18px 6px">${whyVariedHtml}</div>`, "14px 24px 8px"),
    signoff,
  ].join("");
  const html = layout({
    title: subject,
    preheader: "The app you signed up to hear about is open. Your first 30 days are free.",
    body,
    footerReason: "You are receiving this because you joined The Practice App waitlist on our website. We will only use your email to tell you about the launch.",
    unsubUrl: BC_UNSUB,
    unsubLabel: "Unsubscribe",
  });
  const text = [
    `Hi ${BC_NAME},`, "",
    "You joined the waitlist for The Practice App, and today it opens to everyone.",
    "It scores every drill like a round, so you can see which shots cost you strokes.", "",
    `Open it: ${APP_URL}/`,
    "1. Create your account and look around with a sample player.",
    "2. Start your 30-day free trial. You add a card but are not charged until the trial ends. Cancel any time in Settings.",
    "3. iPhone: open in Safari, Share, Add to Home Screen. Android: open in Chrome and tap Install.", "",
    `After the trial: ${PLANS.monthly.price} a month, ${PLANS.yearly.price} a year, or ${PLANS.yearly_coach.price} a year with a coach.`, "",
    `Questions? Reply to this email or write to ${SUPPORT}.`, "", "Sam, The Practice App", "", `Unsubscribe: ${BC_UNSUB}`,
  ].join("\n");
  return { subject, html, text };
}

export function freeUsersEmail() {
  const subject = "The Practice App: your free access, and one quick step";
  const body = [
    section(
      `<h1 style="margin:0 0 14px;font-size:24px;line-height:1.25;color:${CREAM}">Your account stays free, for life.</h1>
       ${p(`Hi ${BC_NAME},`)}
       ${p("Thank you for being one of the first people to use The Practice App. It has just opened to the public with paid plans, and I want you to know that nothing changes for you.")}`,
      "30px 24px 8px"
    ),
    section(
      panel(
        "One quick step",
        `${p("We now confirm everyone's email address. The next time you open the app, tap the link in the verification email we send you. Check your spam folder if you do not see it, and use the same email you signed up with.", "margin:0 0 10px")}
         ${small("It takes a few seconds, and your practice history stays exactly as it is.")}
         ${button(APP_URL + "/", "Open the app")}`,
        "#1f3a2d",
        "#2f5240"
      ),
      "8px 24px 8px"
    ),
    section(img(`${IMG}/hero-phones-v2.jpg`, "Landing Zone and Pressure Three in The Practice App"), "6px 24px 4px"),
    section(
      `${h2("New since you last looked")}
       ${bullets([
         "<strong>Pressure Three</strong> and <strong>Streak</strong> on the range, and <strong>Landing Zone</strong> in the short game.",
         "<strong>A tidier layout</strong> that fits on one screen, like a normal app.",
         "<strong>A monthly summary email</strong> showing how your distance control, dispersion, short game and putting are changing. There is an unsubscribe link in each one.",
       ])}`,
      "14px 24px 4px"
    ),
    section(
      `${p("<strong>Your feedback matters most.</strong> As one of the first users, what you tell me shapes what gets built next. If something is confusing, broken or missing, just hit reply.", "margin:0")}`,
      "10px 24px 4px"
    ),
    signoff,
  ].join("");
  const html = layout({
    title: subject,
    preheader: "Nothing changes for you, your account is still free. One quick step to keep it that way.",
    body,
    footerReason: "You are receiving this because you have a free account on The Practice App.",
    unsubUrl: BC_UNSUB,
    unsubLabel: "Unsubscribe",
  });
  const text = [
    `Hi ${BC_NAME},`, "",
    "Thank you for being one of the first people to use The Practice App. It has just opened to the public with paid plans. Nothing changes for you: your account stays free, for life.", "",
    "One quick step: the next time you open the app, tap the link in the verification email we send you (check spam, and use the email you signed up with).", "",
    `Open the app: ${APP_URL}/`, "",
    "New: Pressure Three, Streak and Landing Zone; a tidier one-screen layout; and a monthly practice summary email (with an unsubscribe link).", "",
    "Your feedback matters most. Hit reply with anything confusing, broken or missing.", "", "Sam, The Practice App", "", `Unsubscribe: ${BC_UNSUB}`,
  ].join("\n");
  return { subject, html, text };
}

// ---------- unsubscribe tokens ----------
async function hmacHex(secret, msg) {
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(msg));
  return [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
export const unsubToken = (secret, uid) => hmacHex(secret, "unsub:" + uid);

// ---------- sending ----------
// Returns true if sent, false if skipped (no key), throws on a send failure.
export async function sendEmail(env, { to, subject, html, text, headers }) {
  const apiKey = env.RESEND_API_KEY || env.resend_api_key;
  if (!apiKey) return false;
  const r = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: "Bearer " + apiKey, "Content-Type": "application/json" },
    body: JSON.stringify({
      from: env.EMAIL_FROM || "The Practice App <hello@mail.thepracticeapp.co.uk>",
      reply_to: env.EMAIL_REPLY_TO || SUPPORT,
      to: [to],
      subject,
      html,
      text,
      ...(headers ? { headers } : {}),
    }),
  });
  if (!r.ok) throw new Error("email send failed: " + r.status + " " + (await r.text()).slice(0, 200));
  return true;
}
