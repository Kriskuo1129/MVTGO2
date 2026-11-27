import assert from "node:assert/strict";
import { CommentaryAdapter, COMMENTARY_MODES } from "../src/simulator/commentary-adapter.js";
import { CommentaryStore } from "../src/simulator/commentary-store.js";
import { createFormalMatchTestTeams } from "../src/simulator/formal-match-test-data.js";
import { FormalMatchSession, FORMAL_MATCH_STATES } from "../src/simulator/formal-match-session.js";

const players = [
  { playerId: "H-S", name: "陳冠宇" }, { playerId: "H-OH", name: "王柏翰" },
  { playerId: "A-S", name: "林子翔" }, { playerId: "A-MB", name: "李佳穎" },
];
const roster = { homePlayers: players.filter((entry) => entry.playerId.startsWith("H")),
  awayPlayers: players.filter((entry) => entry.playerId.startsWith("A")) };
const rallyEvents = [
  { type: "SERVE_PREPARED", time: 0, team: "HOME", playerId: "H-S", serveType: "JUMP_FLOAT" },
  { type: "SERVE_CONTACT", time: 0.5, team: "HOME", playerId: "H-S" },
  { type: "RECEIVE_PHASE_STARTED", time: 0.8, team: "AWAY", incomingKind: "SERVE" },
  { type: "RECEIVE_RESULT", time: 1, team: "AWAY", playerId: "A-S",
    result: "SUCCESS", quality: "BAD" },
  { type: "ATTACK_SELECTED", time: 1.5, team: "AWAY", playerId: "A-MB",
    setterPlayerId: "A-S", attackType: "MIDDLE_QUICK" },
  { type: "ATTACK_STARTED", time: 2, team: "AWAY", playerId: "A-MB",
    resolution: { attackType: "MIDDLE_QUICK" } },
  { type: "BLOCK_RESULT", time: 2.1, team: "HOME", playerId: "H-OH",
    attackType: "MIDDLE_QUICK", result: "STUFF_BLOCK" },
];

const baseSnapshot = { seed: 77, currentSetNumber: 1, rallyNumber: 1,
  roster, rally: { events: rallyEvents }, events: [], rallyResults: [] };
const store = new CommentaryStore();
const adapter = new CommentaryAdapter({ store, seed: 77,
  teamNames: { HOME: "虎科資工", AWAY: "虎科企管" } });
adapter.sync(baseSnapshot);
assert.equal(store.getAll(COMMENTARY_MODES.SUMMARY).length, 0,
  "Rally 尚未正式結算時不得提前產生 SUMMARY。 ");
const fullBeforeScore = store.getAll(COMMENTARY_MODES.FULL);
assert.equal(fullBeforeScore.length, 5, "觸球與結果相關事件必須適當合併。 ");
assert.ok(fullBeforeScore.some((entry) => entry.text.includes("跳飄球")));
assert.ok(fullBeforeScore.some((entry) => /一傳不太到位|有所偏離/.test(entry.text)));
assert.ok(fullBeforeScore.some((entry) => entry.text.includes("三號位快攻")));
assert.ok(fullBeforeScore.some((entry) => entry.text.includes("攔網")));

const settled = { ...baseSnapshot, rallyResults: [{ setNumber: 1, rallyNumber: 1,
  scoringTeam: "HOME", reason: "BALL_LANDED", score: { HOME: 1, AWAY: 0 }, events: rallyEvents }],
events: [{ type: "RALLY_SETTLED", setNumber: 1, rallyNumber: 1, scoringTeam: "HOME",
  reason: "BALL_LANDED", score: { HOME: 1, AWAY: 0 } }] };
adapter.sync(settled);
assert.equal(store.getAll(COMMENTARY_MODES.SUMMARY).length, 1);
assert.deepEqual(store.getAll(COMMENTARY_MODES.SUMMARY)[0].score, { HOME: 1, AWAY: 0 });
assert.match(store.getAll(COMMENTARY_MODES.SUMMARY)[0].text, /虎科資工\s*得分.*王柏翰攔網成功/);
adapter.sync(settled);
assert.equal(store.getAll(COMMENTARY_MODES.SUMMARY).length, 1, "重繪不得重複產生摘要。 ");
assert.equal(store.getLatest(COMMENTARY_MODES.FULL, 3).length, 3);

function summaryFor({ reason, scoringTeam, events }) {
  const reasonStore = new CommentaryStore();
  const reasonAdapter = new CommentaryAdapter({ store: reasonStore, seed: 81,
    teamNames: { HOME: "HOME", AWAY: "AWAY" } });
  reasonAdapter.sync({ ...baseSnapshot, rally: { events },
    rallyResults: [{ setNumber: 1, rallyNumber: 1, scoringTeam, reason,
      score: { HOME: scoringTeam === "HOME" ? 1 : 0, AWAY: scoringTeam === "AWAY" ? 1 : 0 }, events }],
    events: [{ type: "RALLY_SETTLED", setNumber: 1, rallyNumber: 1, scoringTeam, reason,
      score: { HOME: scoringTeam === "HOME" ? 1 : 0, AWAY: scoringTeam === "AWAY" ? 1 : 0 } }] });
  return reasonStore.getAll("SUMMARY")[0].text;
}
assert.match(summaryFor({ reason: "SERVE_NET", scoringTeam: "AWAY", events: [
  { type: "SERVE_CONTACT", time: 1, team: "HOME", playerId: "H-S" }] }), /AWAY 得分.*陳冠宇發球掛網/);
assert.match(summaryFor({ reason: "SERVE_OUT", scoringTeam: "AWAY", events: [
  { type: "SERVE_CONTACT", time: 1, team: "HOME", playerId: "H-S" }] }), /AWAY 得分.*發球失誤/);
assert.match(summaryFor({ reason: "ATTACK_NET", scoringTeam: "HOME", events: [
  { type: "ATTACK_STARTED", time: 2, team: "AWAY", playerId: "A-MB" }] }), /HOME 得分.*李佳穎攻擊掛網/);
assert.match(summaryFor({ reason: "BALL_OUT", scoringTeam: "HOME", events: [
  { type: "ATTACK_STARTED", time: 2, team: "AWAY", playerId: "A-MB" }] }), /HOME 得分.*李佳穎攻擊出界/);
assert.match(summaryFor({ reason: "RECEIVE_ERROR_LANDED", scoringTeam: "HOME", events: [
  { type: "RECEIVE_RESULT", time: 2, team: "AWAY", playerId: "A-S", result: "ERROR" }] }), /HOME 得分.*林子翔接球失誤/);
assert.match(summaryFor({ reason: "BALL_LANDED", scoringTeam: "HOME", events: [
  { type: "RECEIVE_RESULT", time: 2, team: "AWAY", playerId: "A-S", result: "MISS" }] }), /HOME 得分.*林子翔未能接到/);

for (const [quality, expected] of [["PERFECT", /漂亮|相當到位/], ["NORMAL", /穩定|成功/],
  ["BAD", /勉強|偏離/]]) {
  const qualityStore = new CommentaryStore();
  const qualityAdapter = new CommentaryAdapter({ store: qualityStore, seed: 9 });
  qualityAdapter.sync({ ...baseSnapshot, rally: { events: [
    { type: "RECEIVE_PHASE_STARTED", time: 0, team: "AWAY", incomingKind: "SERVE" },
    { type: "RECEIVE_RESULT", time: 1, team: "AWAY", playerId: "A-S",
      result: "SUCCESS", quality },
  ] } });
  assert.match(qualityStore.getAll("FULL")[0].text, expected);
}
for (const [result, expected] of [["ERROR", /失誤|未能控制/], ["MISS", /未能接到|來不及/]]) {
  const resultStore = new CommentaryStore();
  const resultAdapter = new CommentaryAdapter({ store: resultStore, seed: 10 });
  resultAdapter.sync({ ...baseSnapshot, rally: { events: [
    { type: "RECEIVE_PHASE_STARTED", time: 0, team: "AWAY", incomingKind: "ATTACK" },
    { type: "RECEIVE_RESULT", time: 1, team: "AWAY", playerId: "A-S", result, quality: null },
  ] } });
  assert.match(resultStore.getAll("FULL")[0].text, expected);
}

const systemSnapshot = { ...settled, events: [...settled.events,
  { type: "SUBSTITUTION", setNumber: 1, rallyNumber: 1, team: "HOME",
    playerOutId: "H-S", playerInId: "H-OH" },
  { type: "SET_ENDED", setNumber: 1, winner: "HOME", score: { HOME: 25, AWAY: 20 } },
  { type: "MATCH_ENDED", winner: "HOME", setsWon: { HOME: 2, AWAY: 0 }, rallyCount: 70 } ] };
adapter.sync(systemSnapshot);
assert.ok(store.getAll("SUMMARY").some((entry) => entry.eventType === "SUBSTITUTION"));
assert.ok(store.getAll("SUMMARY").some((entry) => entry.eventType === "SET_ENDED"));
assert.ok(store.getAll("SUMMARY").some((entry) => entry.eventType === "MATCH_ENDED"));
assert.equal(store.getAll("FULL").some((entry) => /翻滾/.test(entry.text)), false);

function runMatch(fps) {
  const match = new FormalMatchSession({ teams: createFormalMatchTestTeams({ seed: 4401 }), seed: 3152026 });
  const matchStore = new CommentaryStore();
  const matchAdapter = new CommentaryAdapter({ store: matchStore, seed: 3152026 });
  match.start();
  matchAdapter.sync(match.getSnapshot());
  for (let frame = 0; frame < fps * 1200 && !match.isEnded(); frame += 1) {
    match.advance(1 / fps);
    matchAdapter.sync(match.getSnapshot());
  }
  assert.equal(match.getSnapshot().status, FORMAL_MATCH_STATES.MATCH_ENDED);
  assert.equal(matchStore.getAll("SUMMARY").filter((entry) => entry.eventType === "RALLY_SETTLED").length,
    match.getSnapshot().rallyResults.length, "每個 Rally 必須恰好一則 SUMMARY。 ");
  return { result: match.getMatchResult(),
    full: matchStore.getAll("FULL").map((entry) => entry.text),
    summary: matchStore.getAll("SUMMARY").map((entry) => entry.text) };
}

const fps30 = runMatch(30);
assert.deepEqual(runMatch(60), fps30);
assert.deepEqual(runMatch(144), fps30);
console.log(JSON.stringify({ sampleFull: fullBeforeScore.map((entry) => entry.text),
  sampleSummary: store.getAll("SUMMARY")[0].text, matchResult: fps30.result }));
console.log("PASS: deterministic FULL/SUMMARY commentary, no early score, one summary per Rally, 30/60/144 FPS.");
