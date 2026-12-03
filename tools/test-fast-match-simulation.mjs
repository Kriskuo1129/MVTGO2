import assert from "node:assert/strict";
import fs from "node:fs";
import { CommentaryAdapter } from "../src/simulator/commentary-adapter.js";
import { CommentaryStore } from "../src/simulator/commentary-store.js";
import { FastMatchSimulationController, createFastPlaybackData } from
  "../src/simulator/fast-match-simulation.js";
import { FAST_SIMULATION_CONFIG } from "../src/simulator/config/fast-simulation-config.js";
import { FormalMatchSession, FORMAL_MATCH_STATES } from "../src/simulator/formal-match-session.js";
import { FORMAL_RALLY_JOBS } from "../src/simulator/formal-rally-player-input.js";
import { createMatchRecordQuery } from "../src/simulator/match-record-query.js";

function makeTeams(ability = 78) {
  const positions = { S: "S", OH1: "OH", OH2: "OH", MB1: "MB", MB2: "MB", OP: "OP" };
  return Object.fromEntries(["HOME", "AWAY"].map((team) => [team, {
    name: team === "HOME" ? "虎科資工" : "虎科企管",
    players: FORMAL_RALLY_JOBS.map((job) => ({ playerId: `${team}-${job}`, name: `${team} ${job}`,
      position: positions[job], abilities: { attack: ability, block: ability, set: ability,
        receive: ability, serve: ability }, mood: 3, serveType: "一般", avatar: null }))
      .concat(team === "HOME" ? FORMAL_RALLY_JOBS.map((job) => ({
        playerId: `${team}-${job}-BENCH`, name: `${team} ${job} 替補`, position: positions[job],
        abilities: { attack: ability, block: ability, set: ability, receive: ability, serve: ability },
        mood: 3, serveType: "一般", avatar: null })) : []),
    starters: Object.fromEntries(FORMAL_RALLY_JOBS.map((job) => [job, `${team}-${job}`])),
  }]));
}

function controlledFactory(scorers) {
  let index = 0;
  return () => {
    let status = "READY", result = null;
    return { start() { status = "RUNNING"; return this.getSnapshot(); },
      advance() { if (status !== "ENDED") { result = Object.freeze({ reason: "CONTROLLED_TEST",
        scoringTeam: scorers[index++], time: 0.1 }); status = "ENDED"; } return this.getSnapshot(); },
      getSnapshot() { return Object.freeze({ status, simulationTime: status === "ENDED" ? 0.1 : 0,
        events: result ? [Object.freeze({ type: "RALLY_ENDED", ...result })] : [] }); },
      getResult() { return result; },
      getEvents() { return this.getSnapshot().events; } };
  };
}

function setup({ scorers, seed = 2026, real = false }) {
  const match = new FormalMatchSession({ teams: makeTeams(), seed,
    ...(real ? {} : { rallyAdapterFactory: controlledFactory(scorers) }) });
  const store = new CommentaryStore();
  const adapter = new CommentaryAdapter({ store, seed,
    teamNames: { HOME: "虎科資工", AWAY: "虎科企管" } });
  match.start(); adapter.sync(match.getSnapshot());
  return { match, store, adapter };
}

function advanceToBoundary(context, rallyCount, delta = 0.25) {
  while (context.match.getSnapshot().rallyResults.length < rallyCount) {
    context.match.advance(delta); context.adapter.sync(context.match.getSnapshot());
  }
  assert.ok([FORMAL_MATCH_STATES.RALLY_ENDED, FORMAL_MATCH_STATES.BETWEEN_SETS,
    FORMAL_MATCH_STATES.MATCH_ENDED].includes(context.match.getSnapshot().status));
}

function finishNormal(context, delta = 0.25) {
  if (context.match.getSnapshot().status === FORMAL_MATCH_STATES.PAUSED) context.match.resume();
  context.adapter.sync(context.match.getSnapshot());
  while (!context.match.isEnded()) {
    context.match.advance(delta); context.adapter.sync(context.match.getSnapshot());
  }
  return context;
}

async function finishFast(context) {
  const controller = new FastMatchSimulationController({ match: context.match,
    commentaryAdapter: context.adapter, yieldControl: async () => {},
    config: { ...FAST_SIMULATION_CONFIG, advancesPerBatch: 8 } });
  const result = await controller.run();
  return { ...context, result };
}

function comparable(context) {
  return { result: context.match.getMatchResult(), events: context.match.getEvents(),
    rallies: context.match.getRallyResults(), roster: context.match.getRosterSnapshot(),
    full: context.store.getAll("FULL"), summary: context.store.getAll("SUMMARY") };
}

const twoOne = [...Array(25).fill("HOME"), ...Array(25).fill("AWAY"), ...Array(15).fill("HOME")];
for (const checkpoint of [1, 10, 25, 35, 49, 64]) {
  const normal = setup({ scorers: twoOne });
  const fast = setup({ scorers: twoOne });
  advanceToBoundary(normal, checkpoint, 1 / 60);
  advanceToBoundary(fast, checkpoint, 1 / 60);
  if (!normal.match.isEnded()) { normal.match.pause("HOME"); fast.match.pause("HOME"); }
  finishNormal(normal, 1 / 60);
  await finishFast(fast);
  assert.deepEqual(comparable(fast), comparable(normal), `Checkpoint ${checkpoint} 快速模擬必須完全一致。`);
}

const fromStartNormal = finishNormal(setup({ scorers: twoOne, seed: 2027 }), 1 / 60);
const fromStartFast = setup({ scorers: twoOne, seed: 2027 });
await finishFast(fromStartFast);
assert.deepEqual(comparable(fromStartFast), comparable(fromStartNormal),
  "第一個 Rally 前啟動快速模擬必須一致。 ");

let fastFpsReference = null;
for (const fps of [30, 60, 144]) {
  const context = setup({ scorers: twoOne, seed: 9090 });
  advanceToBoundary(context, 10, 1 / fps);
  context.match.pause("HOME");
  await finishFast(context);
  if (!fastFpsReference) fastFpsReference = comparable(context);
  else assert.deepEqual(comparable(context), fastFpsReference,
    `${fps} FPS 切換快速模擬結果必須一致。 `);
}

const twoZeroFast = setup({ scorers: Array(50).fill("HOME"), seed: 111 });
advanceToBoundary(twoZeroFast, 5); twoZeroFast.match.pause("HOME"); await finishFast(twoZeroFast);
assert.deepEqual(twoZeroFast.match.getSnapshot().setsWon, { HOME: 2, AWAY: 0 });
const deuceScorers = [];
for (let index = 0; index < 24; index += 1) deuceScorers.push("HOME", "AWAY");
deuceScorers.push("HOME", "HOME", ...Array(25).fill("HOME"));
const deuceFast = setup({ scorers: deuceScorers, seed: 112 });
advanceToBoundary(deuceFast, 47); deuceFast.match.pause("HOME"); await finishFast(deuceFast);
assert.deepEqual(deuceFast.match.getSnapshot().setResults[0].score, { HOME: 26, AWAY: 24 });

const substitutedNormal = setup({ scorers: twoOne, seed: 3030 });
const substitutedFast = setup({ scorers: twoOne, seed: 3030 });
advanceToBoundary(substitutedNormal, 3); advanceToBoundary(substitutedFast, 3);
substitutedNormal.match.pause("HOME"); substitutedFast.match.pause("HOME");
for (const context of [substitutedNormal, substitutedFast]) {
  const eligible = context.match.getRosterSnapshot().eligibleSubstitutes.S[0];
  assert.ok(eligible); context.match.substitute({ team: "HOME", job: "S", playerInId: eligible });
  context.adapter.sync(context.match.getSnapshot());
}
finishNormal(substitutedNormal); await finishFast(substitutedFast);
assert.deepEqual(comparable(substitutedFast), comparable(substitutedNormal));

const realNormal = setup({ real: true, seed: 3152026 });
const realFast = setup({ real: true, seed: 3152026 });
advanceToBoundary(realNormal, 5); advanceToBoundary(realFast, 5);
realNormal.match.pause("HOME"); realFast.match.pause("HOME");
finishNormal(realNormal);
const measured = await finishFast(realFast);
assert.deepEqual(comparable(realFast), comparable(realNormal),
  "真實 Continuous Rally 的正常播放與快速模擬必須完全一致。 ");

const record = createMatchRecordQuery({ snapshot: realFast.match.getSnapshot(),
  commentaryStore: realFast.store, teamNames: { HOME: "虎科資工", AWAY: "虎科企管" } });
const playback = createFastPlaybackData({ record, initialSnapshot: measured.result.initialSnapshot });
assert.equal(playback.totalRemainingRallies, realFast.match.getRallyResults().length - 5);
assert.equal(playback.rallies.at(-1).setsWonAfter.HOME + playback.rallies.at(-1).setsWonAfter.AWAY, 2);
assert.ok(playback.rallies.every((entry) => entry.messages[0] === entry.summary));
assert.equal(FAST_SIMULATION_CONFIG.rallyPlaybackIntervalMs, 200);
assert.equal(FAST_SIMULATION_CONFIG.setEndExtraHoldMs, 800);

const emptyPlayback = createFastPlaybackData({ record,
  initialSnapshot: realFast.match.getSnapshot() });
assert.equal(emptyPlayback.totalRemainingRallies, 0);

const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../src/styles/main.css", import.meta.url), "utf8");
const main = fs.readFileSync(new URL("../src/simulator/formal-match-main.js", import.meta.url), "utf8");
for (const id of ["formal-match-open-fast-simulation", "formal-match-fast-confirm",
  "formal-match-fast-view", "formal-match-fast-progress", "formal-match-fast-skip"]) {
  assert.match(html, new RegExp(`id="${id}"`));
}
assert.match(css, /\.formal-match-fast\s*\{[\s\S]*position:\s*fixed/);
assert.match(main, /FastMatchSimulationController/);
assert.match(main, /createFastPlaybackData/);
assert.match(main, /played\s*\/\s*total/);

console.log(JSON.stringify({ seed: 3152026,
  startedFastAt: { setNumber: measured.result.initialSnapshot.currentSetNumber,
    score: measured.result.initialSnapshot.setScores },
  remainingRallies: measured.result.completedRallies,
  calculationMs: measured.result.elapsedMs,
  maximumBatchMs: measured.result.maximumBatchDurationMs,
  batches: measured.result.batches,
  scheduledPlaybackMs: playback.rallies.length * FAST_SIMULATION_CONFIG.rallyPlaybackIntervalMs
    + playback.rallies.filter((entry) => entry.setEnded).length * FAST_SIMULATION_CONFIG.setEndExtraHoldMs,
  sets: realFast.match.getMatchResult().sets.map((set) => set.score),
  winner: realFast.match.getMatchResult().winner }));
console.log("PASS: fast simulation consistency, checkpoints, substitution, playback, progress, and real engine integration.");
