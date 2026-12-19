// Remote challenges (Range, Putting, Short Game) — the pure logic, no Firebase and no React, so it
// can be tested on its own (see test/challenges.test.mjs).
//
// How it works: there is NO shared challenge document. Every player keeps their own copy of a
// challenge in their own data (appData key "challenges:list"). Copies stay in step by sending small
// messages to each other's compete inbox (users/{id}/competeInbox, the same place shared Compete
// games already travel):
//   invite  - creator -> everyone invited (carries the shots, so everyone plays identical shots)
//   accept / decline - sent by the player answering
//   result  - sent by a player when they finish all their shots
// Invitees may not be friends with each other, so they may not be able to message each other. The
// CREATOR is friends with everyone, so the creator relays accepts, declines and results on to the
// others. Every message is idempotent (applying it twice changes nothing), so duplicates are safe.

export const CHALLENGE_KEY = "challenge:msg"; // inbox "key" used for these messages
export const CHALLENGE_LIST_KEY = "challenges:list"; // this player's own copy (appData key)
export const MAX_CHALLENGE_PLAYERS = 4;
export const DEADLINE_DAYS = [3, 7, 14];
const KEEP_LAST = 40;

const DAY = 24 * 60 * 60 * 1000;

export const GAME_INFO = {
  range: { label: "RANGE", unit: "yd", historyKey: "compete:sessions", rule: "Closest to the target wins each round" },
  putting: { label: "PUTTING", unit: "putts", historyKey: "compete:putting:sessions", rule: "Fewest putts across the round wins" },
  shortgame: { label: "SHORT GAME", unit: "ft", historyKey: "compete:shortgame:sessions", rule: "Closest to the hole wins each round" },
};

// ---------- building a challenge ----------

function randomInt(min, max, rnd) {
  return Math.round(min + rnd() * (max - min));
}

// settings: range {count,minYds,maxYds}, putting {count,minFt,maxFt}, shortgame {count,minYds,maxYds,lies}
export function makeShots(game, settings, rnd = Math.random) {
  const shots = [];
  for (let i = 0; i < settings.count; i++) {
    if (game === "range") shots.push({ target: randomInt(settings.minYds, settings.maxYds, rnd) });
    else if (game === "putting") shots.push({ target: randomInt(settings.minFt, settings.maxFt, rnd) });
    else {
      const lies = settings.lies && settings.lies.length ? settings.lies : ["fairway"];
      shots.push({ lie: lies[Math.floor(rnd() * lies.length)], target: randomInt(settings.minYds, settings.maxYds, rnd) });
    }
  }
  return shots;
}

export function newChallenge({ game, creator, invitees, settings, deadlineDays, now = Date.now(), rnd = Math.random, cid }) {
  const id = cid || `c${now.toString(36)}${Math.floor(rnd() * 1e6).toString(36)}`;
  return {
    cid: id,
    game,
    creatorId: creator.id,
    creatorName: creator.name,
    createdAt: now,
    deadline: now + deadlineDays * DAY,
    settings,
    shots: makeShots(game, settings, rnd),
    participants: [
      { id: creator.id, name: creator.name, status: "accepted" },
      ...invitees.map((p) => ({ id: p.id, name: p.name, status: "invited" })),
    ],
    results: {}, // playerId -> { values: [...], at }
    progress: [], // MY shots so far, saved as I go so I can leave and come back
    seen: false, // has the finished-results popup been shown to me
    saved: false, // has the finished game been copied into my history
  };
}

export function inviteMessage(ch) {
  return {
    kind: "invite",
    cid: ch.cid,
    game: ch.game,
    creatorId: ch.creatorId,
    creatorName: ch.creatorName,
    createdAt: ch.createdAt,
    deadline: ch.deadline,
    settings: ch.settings,
    shots: ch.shots,
    participants: ch.participants.map((p) => ({ id: p.id, name: p.name })),
  };
}

// ---------- reading a challenge ----------

export const findChallenge = (list, cid) => list.find((c) => c.cid === cid) || null;
export const meIn = (ch, myId) => ch.participants.find((p) => p.id === myId) || null;
export const isExpired = (ch, now = Date.now()) => now > ch.deadline;

// Who is still in it: everyone who hasn't declined.
export const activePlayers = (ch) => ch.participants.filter((p) => p.status !== "declined");

export function finishedPlayers(ch) {
  return activePlayers(ch).filter((p) => ch.results[p.id]);
}

// Finished when everyone still in has handed in a result — or the deadline has passed and at least
// two players did finish (the rest are marked "didn't finish").
export function isComplete(ch, now = Date.now()) {
  const active = activePlayers(ch);
  if (active.length < 2) return false;
  const done = finishedPlayers(ch);
  if (done.length === active.length) return true;
  return isExpired(ch, now) && done.length >= 2;
}

export function waitingOn(ch) {
  return activePlayers(ch).filter((p) => !ch.results[p.id]);
}

// "needs me" = invited and not answered yet
export const needsAnswer = (ch, myId) => {
  const me = meIn(ch, myId);
  return !!me && me.status === "invited";
};
export const needsPlaying = (ch, myId, now = Date.now()) => {
  const me = meIn(ch, myId);
  return !!me && me.status === "accepted" && !ch.results[myId] && !isExpired(ch, now);
};

// ---------- messages ----------

function upsert(list, ch) {
  const out = list.some((c) => c.cid === ch.cid) ? list.map((c) => (c.cid === ch.cid ? ch : c)) : [ch, ...list];
  return out.slice(0, KEEP_LAST);
}

function others(ch, exceptIds) {
  return ch.participants.filter((p) => !exceptIds.includes(p.id)).map((p) => p.id);
}

// Applies one incoming message. Returns { list, outgoing } where outgoing is [{to, msg}] the app
// must send (the creator relaying). Never throws on a message it doesn't understand.
export function applyMessage(list, msg, myId) {
  const outgoing = [];
  if (!msg || !msg.cid || !msg.kind) return { list, outgoing };

  if (msg.kind === "invite") {
    if (findChallenge(list, msg.cid)) return { list, outgoing };
    if (!msg.participants || !msg.participants.some((p) => p.id === myId)) return { list, outgoing };
    const ch = {
      cid: msg.cid,
      game: msg.game,
      creatorId: msg.creatorId,
      creatorName: msg.creatorName,
      createdAt: msg.createdAt,
      deadline: msg.deadline,
      settings: msg.settings,
      shots: msg.shots,
      participants: msg.participants.map((p) => ({ id: p.id, name: p.name, status: p.id === msg.creatorId ? "accepted" : "invited" })),
      results: {},
      progress: [],
      seen: false,
      saved: false,
    };
    return { list: upsert(list, ch), outgoing };
  }

  const ch = findChallenge(list, msg.cid);
  if (!ch) return { list, outgoing }; // a result for a challenge I never got the invite for: ignore
  const who = msg.who;
  if (!who || !ch.participants.some((p) => p.id === who)) return { list, outgoing };

  let next = ch;
  if (msg.kind === "accept" || msg.kind === "decline") {
    const status = msg.kind === "accept" ? "accepted" : "declined";
    // a player who already handed in a result can't be un-accepted by a late message
    if (ch.results[who] && status === "declined") return { list, outgoing };
    next = { ...ch, participants: ch.participants.map((p) => (p.id === who ? { ...p, status } : p)) };
  } else if (msg.kind === "result") {
    if (!msg.data || !Array.isArray(msg.data.values)) return { list, outgoing };
    if (ch.results[who]) return { list, outgoing }; // first result wins
    next = {
      ...ch,
      participants: ch.participants.map((p) => (p.id === who ? { ...p, status: "accepted" } : p)),
      results: { ...ch.results, [who]: { values: msg.data.values, at: msg.data.at || Date.now() } },
    };
  } else {
    return { list, outgoing };
  }

  // The creator passes news on to everyone else, once (never relays a relay).
  if (myId === ch.creatorId && !msg.relayed) {
    for (const to of others(ch, [myId, who])) outgoing.push({ to, msg: { ...msg, relayed: true } });
  }
  return { list: upsert(list, next), outgoing };
}

// ---------- my own actions ----------

function broadcast(ch, myId, msg) {
  return others(ch, [myId]).map((to) => ({ to, msg }));
}

export function answerChallenge(list, cid, myId, accept) {
  const ch = findChallenge(list, cid);
  if (!ch || !meIn(ch, myId)) return { list, outgoing: [] };
  const msg = { kind: accept ? "accept" : "decline", cid, who: myId };
  const next = { ...ch, participants: ch.participants.map((p) => (p.id === myId ? { ...p, status: accept ? "accepted" : "declined" } : p)) };
  return { list: upsert(list, next), outgoing: broadcast(ch, myId, msg) };
}

export function saveProgress(list, cid, values) {
  const ch = findChallenge(list, cid);
  if (!ch) return list;
  return upsert(list, { ...ch, progress: values });
}

export function submitResult(list, cid, myId, values, now = Date.now()) {
  const ch = findChallenge(list, cid);
  if (!ch || ch.results[myId] || values.length !== ch.shots.length) return { list, outgoing: [] };
  const data = { values, at: now };
  const next = { ...ch, progress: [], results: { ...ch.results, [myId]: data } };
  return { list: upsert(list, next), outgoing: broadcast(ch, myId, { kind: "result", cid, who: myId, data }) };
}

// ---------- results ----------

// Names must be unique inside a game (two "Sam Smith"s). Me first, then in order; duplicates get (2), (3).
export function uniqueNames(ch, myId) {
  const ordered = [...ch.participants].sort((a, b) => (a.id === myId ? -1 : b.id === myId ? 1 : 0));
  const seen = {};
  const out = {};
  for (const p of ordered) {
    const base = (p.name || "Player").trim() || "Player";
    seen[base] = (seen[base] || 0) + 1;
    out[p.id] = seen[base] === 1 ? base : `${base} (${seen[base]})`;
  }
  return out;
}

// Turns a finished challenge into a normal Compete session, in exactly the shape the existing
// Compete screens, history and Insights already read. assignTiedPoints is passed in from App.jsx so
// the scoring is the same code the local games use.
export function buildSession(ch, myId, assignTiedPoints) {
  const names = uniqueNames(ch, myId);
  const players = finishedPlayers(ch);
  const base = {
    id: `ch_${ch.cid}`,
    date: new Date(Math.max(...players.map((p) => ch.results[p.id].at || ch.createdAt))).toISOString(),
    players: players.map((p) => names[p.id]),
    remote: true,
    challengeId: ch.cid,
  };
  if (ch.game === "range") {
    return {
      key: GAME_INFO.range.historyKey,
      session: {
        ...base,
        mode: "distance",
        minDist: ch.settings.minYds,
        maxDist: ch.settings.maxYds,
        rounds: ch.shots.map((s, i) => {
          const sorted = players
            .map((p) => ({ player: names[p.id], distance: ch.results[p.id].values[i], diff: Math.abs(ch.results[p.id].values[i] - s.target) }))
            .sort((a, b) => a.diff - b.diff);
          return {
            target: s.target,
            entries: players.map((p) => ({ player: names[p.id], distance: ch.results[p.id].values[i] })),
            standings: assignTiedPoints(sorted, (e) => e.diff),
          };
        }),
      },
    };
  }
  if (ch.game === "putting") {
    return {
      key: GAME_INFO.putting.historyKey,
      session: {
        ...base,
        minFt: ch.settings.minFt,
        maxFt: ch.settings.maxFt,
        holes: ch.shots.map((s, i) => ({
          target: s.target,
          putts: players.map((p) => ({ player: names[p.id], strokes: ch.results[p.id].values[i] })),
        })),
      },
    };
  }
  return {
    key: GAME_INFO.shortgame.historyKey,
    session: {
      ...base,
      mode: "distance",
      minYds: ch.settings.minYds,
      maxYds: ch.settings.maxYds,
      lies: ch.settings.lies,
      rounds: ch.shots.map((s, i) => {
        const entries = players.map((p) => ({ player: names[p.id], resultFt: ch.results[p.id].values[i] }));
        const sorted = [...entries].sort((a, b) => a.resultFt - b.resultFt);
        return { lie: s.lie, target: s.target, entries, standings: assignTiedPoints(sorted, (e) => e.resultFt) };
      }),
    },
  };
}

// Final table: [{id, name, rank, total, label}] best first, plus the players who didn't finish.
export function finalTable(ch, myId, assignTiedPoints) {
  const names = uniqueNames(ch, myId);
  const { session } = buildSession(ch, myId, assignTiedPoints);
  const totals = {};
  session.players.forEach((n) => (totals[n] = 0));
  if (ch.game === "putting") {
    session.holes.forEach((h) => h.putts.forEach((e) => (totals[e.player] += e.strokes)));
  } else {
    session.rounds.forEach((r) => r.standings.forEach((s) => (totals[s.player] += s.points)));
  }
  const low = ch.game === "putting";
  const rows = finishedPlayers(ch)
    .map((p) => ({ id: p.id, name: names[p.id], total: totals[names[p.id]] }))
    .sort((a, b) => (low ? a.total - b.total : b.total - a.total));
  rows.forEach((r, i) => {
    r.rank = i > 0 && rows[i - 1].total === r.total ? rows[i - 1].rank : i + 1;
    r.label = low ? `${r.total} putts` : `${Math.round(r.total * 10) / 10} pts`;
  });
  const dnf = activePlayers(ch)
    .filter((p) => !ch.results[p.id])
    .map((p) => names[p.id]);
  const declined = ch.participants.filter((p) => p.status === "declined").map((p) => names[p.id]);
  return { rows, dnf, declined };
}
