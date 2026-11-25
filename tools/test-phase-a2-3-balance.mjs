import assert from "node:assert/strict";
import { FormalMatchSession } from "../src/simulator/formal-match-session.js";
import { createFormalMatchTestTeams } from "../src/simulator/formal-match-test-data.js";
import { createSeededRandom } from "../src/simulator/attack-quality.js";
import { calculateReceiveSuccess, resolveReceiveContact } from
  "../src/simulator/receive-quality.js";

const ABILITIES = Object.freeze([10, 25, 40, 50, 60, 75, 90, 99]);
const SPEEDS = Object.freeze(["SLOW", "NORMAL", "FAST", "ULTRA_FAST"]);
const CONDITIONS = Object.freeze({
  NONE: Object.freeze({ positionDistance: 84, preparationTime: 0 }),
  PARTIAL: Object.freeze({ positionDistance: 42, preparationTime: 0.2 }),
  FULL: Object.freeze({ positionDistance: 0, preparationTime: 0.4 }),
});

function createReceiveBalanceReport() {
  const theory = {};
  for (const [condition, values] of Object.entries(CONDITIONS)) {
    theory[condition] = {};
    for (const ability of ABILITIES) {
      theory[condition][ability] = Object.fromEntries(SPEEDS.map((incomingSpeedLevel) => {
        const outcome = calculateReceiveSuccess({ receiveAbility: ability, incomingSpeedLevel,
          idealRange: 84, morale: 30, moraleAlreadyApplied: true, ...values });
        return [incomingSpeedLevel, 1 - outcome.probability];
      }));
    }
  }
  const samples = {};
  for (const [condition, values] of Object.entries(CONDITIONS)) {
    samples[condition] = {};
    for (const [speedIndex, incomingSpeedLevel] of SPEEDS.entries()) {
      const random = createSeededRandom(820000 + speedIndex
        + Object.keys(CONDITIONS).indexOf(condition) * 100);
      const counts = { SUCCESS: 0, ERROR: 0, PERFECT: 0, NORMAL: 0, BAD: 0 };
      const sampleCount = 10_000;
      for (let sample = 0; sample < sampleCount; sample += 1) {
        const result = resolveReceiveContact({ contacted: true, receiveAbility: 50,
          incomingSpeedLevel, idealRange: 84, morale: 30, moraleAlreadyApplied: true,
          random, ...values });
        counts[result.result] += 1;
        if (result.quality) counts[result.quality] += 1;
      }
      const theoreticalError = theory[condition][50][incomingSpeedLevel];
      assert.ok(Math.abs(counts.ERROR / sampleCount - theoreticalError) < 0.015,
        `${condition} ${incomingSpeedLevel} 抽樣接噴率必須符合插值曲線。`);
      samples[condition][incomingSpeedLevel] = counts;
    }
  }
  return { theory, samples };
}

function normalizeLevel(level) { return level === "MEDIUM" ? "NORMAL" : level ?? "UNKNOWN"; }

function collectMatchStatistics({ matchCount = 30, firstSeed = 730000 } = {}) {
  const stats = { matches: 0, aborted: [], seeds: [], rallies: 0, attacks: 0, levels: {} };
  const bucket = (level) => (stats.levels[level] ??= {
    incoming: 0, miss: 0, touch: 0, error: 0, success: 0,
    PERFECT: 0, NORMAL: 0, BAD: 0, serve: 0, attack: 0,
    sources: {
      SERVE: { incoming: 0, miss: 0, touch: 0, error: 0, success: 0 },
      ATTACK: { incoming: 0, miss: 0, touch: 0, error: 0, success: 0 },
    },
  });
  for (let index = 0; index < matchCount; index += 1) {
    const match = new FormalMatchSession({
      teams: createFormalMatchTestTeams({ seed: 20261119 }), seed: firstSeed + index,
    });
    match.start();
    for (let step = 0; step < 100_000 && !match.isEnded() && match.status !== "ABORTED"; step += 1) {
      match.advance(1 / 30);
    }
    if (!match.isEnded()) {
      stats.aborted.push({ seed: firstSeed + index, status: match.status,
        fault: match.getSnapshot().fault });
      continue;
    }
    stats.matches += 1;
    stats.seeds.push(firstSeed + index);
    stats.rallies += match.rallyResults.length;
    for (const record of match.rallyResults) {
      const events = record.events;
      stats.attacks += events.filter((event) => event.type === "ATTACK_STARTED").length;
      for (let eventIndex = 0; eventIndex < events.length; eventIndex += 1) {
        if (events[eventIndex].type !== "RECEIVE_PHASE_STARTED") continue;
        let touch = null, result = null;
        for (let next = eventIndex + 1;
          next < events.length && events[next].type !== "RECEIVE_PHASE_STARTED"; next += 1) {
          if (events[next].type === "RECEIVE_TOUCH" && !touch) touch = events[next];
          if (events[next].type === "RECEIVE_RESULT" && !result) result = events[next];
          if (events[next].type === "RALLY_RESULT_LOCKED") break;
        }
        let flightSpeedLevel = null;
        for (let previous = eventIndex - 1; previous >= 0 && !flightSpeedLevel; previous -= 1) {
          flightSpeedLevel = events[previous].speedLevel
            ?? events[previous].resolution?.speedLevel ?? null;
          if (events[previous].type === "RECEIVE_PHASE_STARTED") break;
        }
        const entry = bucket(normalizeLevel(touch?.speedLevel ?? flightSpeedLevel));
        const source = events[eventIndex].incomingKind === "ATTACK" ? "ATTACK" : "SERVE";
        const sourceEntry = entry.sources[source];
        entry.incoming += 1;
        entry[source === "ATTACK" ? "attack" : "serve"] += 1;
        sourceEntry.incoming += 1;
        if (!touch) { entry.miss += 1; sourceEntry.miss += 1; }
        else {
          entry.touch += 1;
          sourceEntry.touch += 1;
          if (result?.result === "ERROR") { entry.error += 1; sourceEntry.error += 1; }
          else if (result?.result === "SUCCESS") {
            entry.success += 1;
            sourceEntry.success += 1;
            entry[result.quality] += 1;
          }
        }
      }
    }
  }
  stats.averageAttacksPerRally = stats.rallies > 0 ? stats.attacks / stats.rallies : 0;
  return stats;
}

const statistics = collectMatchStatistics({
  matchCount: Number.parseInt(process.env.MATCH_COUNT ?? "30", 10),
  firstSeed: Number.parseInt(process.env.FIRST_SEED ?? "730000", 10),
});
const receiveBalance = process.env.MATCH_STATS_ONLY === "1" ? null : createReceiveBalanceReport();
console.log(JSON.stringify({ receiveBalance, statistics }));
