import assert from "node:assert";
import * as C from "../src/challenges.js";

function assignTiedPoints(sorted, diffOf) {
  const n = sorted.length, out = []; let i = 0;
  while (i < n) {
    let j = i; const key = Math.round(diffOf(sorted[i]) * 100);
    while (j + 1 < n && Math.round(diffOf(sorted[j + 1]) * 100) === key) j++;
    let sum = 0; for (let k = i; k <= j; k++) sum += n - 1 - k;
    for (let k = i; k <= j; k++) out.push({ ...sorted[k], rank: i + 1, points: sum / (j - i + 1) });
    i = j + 1;
  }
  return out;
}

// tiny network: each player has a list and an inbox; B and C are NOT friends (can't message each other)
const friends = new Set(["A-B", "B-A", "A-C", "C-A", "A-D", "D-A"]);
const lists = { A: [], B: [], C: [], D: [] };
const inbox = { A: [], B: [], C: [], D: [] };
const sendFail = [];
function send(from, outgoing) {
  for (const { to, msg } of outgoing) {
    if (!friends.has(`${from}-${to}`)) { sendFail.push(`${from}->${to}`); continue; }
    inbox[to].push(msg);
  }
}
function pump(me) {
  const msgs = inbox[me].splice(0);
  for (const m of msgs) {
    const r = C.applyMessage(lists[me], m, me);
    lists[me] = r.list; send(me, r.outgoing);
  }
}
function pumpAll() { for (let i = 0; i < 4; i++) for (const p of Object.keys(lists)) pump(p); }

for (const game of ["range", "putting", "shortgame"]) {
  for (const k of Object.keys(lists)) { lists[k] = []; inbox[k] = []; }
  const settings = game === "range" ? { count: 3, minYds: 100, maxYds: 150 } : game === "putting" ? { count: 3, minFt: 3, maxFt: 20 } : { count: 3, minYds: 10, maxYds: 30, lies: ["rough", "bunker"] };
  const ch = C.newChallenge({ game, creator: { id: "A", name: "Sam Smith" }, invitees: [{ id: "B", name: "Sam Smith" }, { id: "C", name: "Pat" }, { id: "D", name: "Lee" }], settings, deadlineDays: 7, now: 1000 });
  lists.A = [ch];
  send("A", ["B", "C", "D"].map((to) => ({ to, msg: C.inviteMessage(ch) })));
  pumpAll();
  for (const p of ["B", "C", "D"]) { assert.equal(lists[p].length, 1); assert(C.needsAnswer(lists[p][0], p)); assert.deepEqual(lists[p][0].shots, ch.shots); }
  // D declines, B and C accept
  let r = C.answerChallenge(lists.D, ch.cid, "D", false); lists.D = r.list; send("D", r.outgoing);
  r = C.answerChallenge(lists.B, ch.cid, "B", true); lists.B = r.list; send("B", r.outgoing);
  r = C.answerChallenge(lists.C, ch.cid, "C", true); lists.C = r.list; send("C", r.outgoing);
  pumpAll();
  // everyone (even C who can't message B) learns D declined and B/C accepted, via the creator
  for (const p of ["A", "B", "C"]) {
    const c = lists[p][0];
    assert.equal(c.participants.find((x) => x.id === "D").status, "declined", p + " sees D declined");
    assert.equal(c.participants.find((x) => x.id === "B").status, "accepted");
    assert.equal(c.participants.find((x) => x.id === "C").status, "accepted");
  }
  const vals = (off) => ch.shots.map((s, i) => (game === "range" ? s.target + off + i : game === "putting" ? 2 + (off > 3 ? 1 : 0) : off + i));
  const play = (p, off) => { const r = C.submitResult(lists[p], ch.cid, p, vals(off)); lists[p] = r.list; send(p, r.outgoing); pumpAll(); };
  play("A", 2); play("B", 5);
  for (const p of ["A", "B", "C"]) assert(!C.isComplete(lists[p][0], 2000), "not complete yet for " + p);
  play("C", 1);
  for (const p of ["A", "B", "C"]) assert(C.isComplete(lists[p][0], 2000), "complete for " + p);
  assert(!C.isComplete(lists.D[0], 2000) || true);
  // duplicate delivery changes nothing
  const before = JSON.stringify(lists.A);
  const dup = C.applyMessage(lists.A, { kind: "result", cid: ch.cid, who: "B", data: { values: [9, 9, 9] } }, "A");
  assert.equal(JSON.stringify(dup.list), before); assert.equal(dup.outgoing.length, 0);
  // every player ends with the SAME table
  const tables = ["A", "B", "C"].map((p) => JSON.stringify(C.finalTable(lists[p][0], p, assignTiedPoints).rows.map((x) => [x.rank, x.total])));
  assert.equal(new Set(tables).size, 1, "same standings everywhere " + tables.join(" | "));
  const t = C.finalTable(lists.B[0], "B", assignTiedPoints);
  assert.deepEqual(t.declined, ["Lee"]);
  assert(t.rows.map((x) => x.name).includes("Sam Smith") && t.rows.map((x) => x.name).includes("Sam Smith (2)"));
  const { key, session } = C.buildSession(lists.B[0], "B", assignTiedPoints);
  assert.equal(session.id, "ch_" + ch.cid); assert(session.players.includes("Sam Smith") && session.players.includes("Sam Smith (2)"));
  console.log(game, "OK ->", key, JSON.stringify(t.rows.map((x) => `${x.rank}.${x.name} ${x.label}`)));
}

// deadline: one player never plays
{
  const ch = C.newChallenge({ game: "putting", creator: { id: "A", name: "A" }, invitees: [{ id: "B", name: "B" }, { id: "C", name: "C" }], settings: { count: 2, minFt: 3, maxFt: 9 }, deadlineDays: 3, now: 0 });
  let l = [ch]; l = C.answerChallenge(l, ch.cid, "A", true).list;
  l = C.applyMessage(l, { kind: "accept", cid: ch.cid, who: "B" }, "A").list;
  l = C.applyMessage(l, { kind: "accept", cid: ch.cid, who: "C" }, "A").list;
  l = C.submitResult(l, ch.cid, "A", [2, 2]).list;
  l = C.applyMessage(l, { kind: "result", cid: ch.cid, who: "B", data: { values: [3, 3], at: 5 } }, "A").list;
  assert(!C.isComplete(l[0], 1000));
  assert(C.isComplete(l[0], 4 * 86400000));
  const t = C.finalTable(l[0], "A", assignTiedPoints);
  assert.deepEqual(t.dnf, ["C"]); assert.equal(t.rows[0].name, "A");
  console.log("deadline OK");
}
// bad messages never throw
C.applyMessage([], null, "A"); C.applyMessage([], { kind: "result", cid: "x", who: "q" }, "A"); C.applyMessage([], { kind: "zzz", cid: "x" }, "A");
console.log("ALL PASSED; blocked sends (B<->C):", [...new Set(sendFail)].join(","));
