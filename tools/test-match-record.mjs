import assert from "node:assert/strict";
import fs from "node:fs";
import { CommentaryAdapter } from "../src/simulator/commentary-adapter.js";
import { CommentaryStore } from "../src/simulator/commentary-store.js";
import { createMatchRecordQuery } from "../src/simulator/match-record-query.js";
import { createFormalMatchTestTeams } from "../src/simulator/formal-match-test-data.js";
import { FormalMatchSession, FORMAL_MATCH_STATES } from "../src/simulator/formal-match-session.js";

const names = Object.freeze({ HOME: "虎科資工", AWAY: "虎科企管" });

function syntheticMatch(setScores) {
  const store = new CommentaryStore();
  const rallyResults = [];
  const setResults = [];
  let rallyNumber = 0;
  for (let setIndex = 0; setIndex < setScores.length; setIndex += 1) {
    const setNumber = setIndex + 1;
    const finalScore = setScores[setIndex];
    const sequence = [];
    for (let count = 0; count < finalScore.HOME; count += 1) sequence.push("HOME");
    for (let count = 0; count < finalScore.AWAY; count += 1) sequence.push("AWAY");
    const score = { HOME: 0, AWAY: 0 };
    for (let setRallyNumber = 1; setRallyNumber <= sequence.length; setRallyNumber += 1) {
      const scoringTeam = sequence[setRallyNumber - 1];
      score[scoringTeam] += 1; rallyNumber += 1;
      const result = Object.freeze({ setNumber, setRallyNumber, rallyNumber, seed: rallyNumber,
        scoringTeam, reason: "BALL_LANDED", score: Object.freeze({ ...score }), events: Object.freeze([]) });
      rallyResults.push(result);
      const entry = { id: `r${rallyNumber}:score`, setNumber, rallyNumber,
        eventType: "RALLY_SETTLED", team: scoringTeam, score: result.score,
        text: `${names[scoringTeam]} 得分，測試得分。` };
      store.append("SUMMARY", entry); store.append("FULL", entry);
    }
    const winner = finalScore.HOME > finalScore.AWAY ? "HOME" : "AWAY";
    setResults.push(Object.freeze({ setNumber, winner, score: Object.freeze({ ...finalScore }) }));
    const system = { id: `set-${setNumber}`, setNumber, rallyNumber, eventType: "SET_ENDED",
      team: winner, score: finalScore, text: `第 ${setNumber} 局結束。` };
    store.append("FULL", system); store.append("SUMMARY", system);
  }
  const setsWon = { HOME: setResults.filter((entry) => entry.winner === "HOME").length,
    AWAY: setResults.filter((entry) => entry.winner === "AWAY").length };
  const winner = setsWon.HOME > setsWon.AWAY ? "HOME" : "AWAY";
  const snapshot = Object.freeze({ status: "MATCH_ENDED", currentSetNumber: setScores.length,
    setScores: setScores.at(-1), setsWon, setResults, rallyResults,
    matchResult: Object.freeze({ winner }), events: Object.freeze([]) });
  return createMatchRecordQuery({ snapshot, commentaryStore: store, teamNames: names });
}

const twoZero = syntheticMatch([{ HOME: 25, AWAY: 20 }, { HOME: 25, AWAY: 18 }]);
assert.deepEqual(twoZero.setsWon, { HOME: 2, AWAY: 0 });
assert.deepEqual(twoZero.sets.map((set) => set.rallies.length), [45, 43]);
const twoOne = syntheticMatch([{ HOME: 25, AWAY: 20 }, { HOME: 20, AWAY: 25 },
  { HOME: 15, AWAY: 13 }]);
assert.deepEqual(twoOne.setsWon, { HOME: 2, AWAY: 1 });
assert.deepEqual(twoOne.sets.map((set) => set.rallies.length), [45, 45, 28]);
const extended = syntheticMatch([{ HOME: 27, AWAY: 25 }, { HOME: 25, AWAY: 18 }]);
assert.equal(extended.sets[0].rallies.length, 52);
assert.deepEqual(extended.sets[0].score, { HOME: 27, AWAY: 25 });

function runMatch({ inspect = false } = {}) {
  const match = new FormalMatchSession({ teams: createFormalMatchTestTeams({ seed: 4401 }), seed: 3152026 });
  const store = new CommentaryStore();
  const adapter = new CommentaryAdapter({ store, seed: 3152026, teamNames: names });
  match.start(); adapter.sync(match.getSnapshot());
  let previousCount = 0;
  for (let frame = 0; frame < 60 * 1200 && !match.isEnded(); frame += 1) {
    match.advance(1 / 60); adapter.sync(match.getSnapshot());
    if (inspect && match.getSnapshot().rallyResults.length !== previousCount) {
      createMatchRecordQuery({ snapshot: match.getSnapshot(), commentaryStore: store, teamNames: names });
      previousCount = match.getSnapshot().rallyResults.length;
    }
  }
  assert.equal(match.getSnapshot().status, FORMAL_MATCH_STATES.MATCH_ENDED);
  const snapshot = match.getSnapshot();
  const record = createMatchRecordQuery({ snapshot, commentaryStore: store, teamNames: names });
  assert.equal(record.rallyCount, snapshot.rallyResults.length);
  for (const set of record.sets) {
    assert.equal(set.rallies.length, set.score.HOME + set.score.AWAY);
    assert.deepEqual(set.rallies.map((entry) => entry.setRallyNumber),
      Array.from({ length: set.rallies.length }, (_, index) => index + 1));
  }
  for (const rally of record.sets.flatMap((set) => set.rallies)) {
    assert.equal(rally.fullCommentary.at(-1), rally.summary);
    assert.ok(rally.events === snapshot.rallyResults.find((entry) =>
      entry.rallyNumber === rally.rallyNumber).events, "原始事件必須以參照沿用，不重複生成。 ");
  }
  return { result: match.getMatchResult(), events: match.getEvents(),
    full: store.getAll("FULL"), summary: store.getAll("SUMMARY"), record };
}

const normal = runMatch();
const inspected = runMatch({ inspect: true });
assert.deepEqual(inspected.result, normal.result);
assert.deepEqual(inspected.events, normal.events);
assert.deepEqual(inspected.full, normal.full);
assert.deepEqual(inspected.summary, normal.summary);

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../src/styles/main.css", import.meta.url), "utf8");
const main = fs.readFileSync(new URL("../src/simulator/formal-match-main.js", import.meta.url), "utf8");
for (const id of ["formal-match-open-record", "formal-match-pause-record",
  "formal-match-result-record", "formal-match-record-view"]) assert.match(html, new RegExp(`id="${id}"`));
assert.match(html, /data-score-filter="ALL"[\s\S]*data-score-filter="HOME"[\s\S]*data-score-filter="AWAY"/);
assert.match(css, /\.formal-match-record\s*\{[\s\S]*position:\s*fixed/);
assert.match(css, /\.formal-match-record__list\s*\{[\s\S]*overflow-y:\s*auto/);
assert.match(main, /recordRequested[\s\S]*requestPause\(\)/);
assert.match(main, /closeMatchRecord[\s\S]*setPauseMenu\(true\)/);

const sample = normal.record.sets[0].rallies[0];
console.log(JSON.stringify({ sets: normal.record.sets.map((set) => set.score),
  rallyRecords: normal.record.sets.map((set) => set.rallies.length),
  fullCount: normal.full.length, summaryCount: normal.summary.length,
  expandedExample: { score: sample.scoreAfter, team: sample.scoringTeamName,
    summary: sample.summary, full: sample.fullCommentary } }));
console.log("PASS: match record integrity, 2:0/2:1/extended sets, read-only query determinism, and record UI wiring.");
