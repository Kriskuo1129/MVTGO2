import assert from "node:assert/strict";
import { createSeededRandom } from "../src/simulator/attack-quality.js";
import { ContinuousRallySimulator } from "../src/simulator/continuous-rally-simulator.js";
import { getRotationConfig, RALLY_ROTATIONS } from "../src/simulator/rotation-config.js";
import { getServeSpeedWeights, resolveServeLaunch, SIMULATOR_SERVE_TYPES } from
  "../src/simulator/serve-system.js";

const TEAMS = Object.freeze(["HOME", "AWAY"]);
const SERVE_CASES = Object.freeze([
  [SIMULATOR_SERVE_TYPES.STANDING, "SLOW"],
  [SIMULATOR_SERVE_TYPES.STANDING, "NORMAL"],
  [SIMULATOR_SERVE_TYPES.STANDING, "FAST"],
  [SIMULATOR_SERVE_TYPES.JUMP_FLOAT, "SLOW"],
  [SIMULATOR_SERVE_TYPES.JUMP_FLOAT, "NORMAL"],
  [SIMULATOR_SERVE_TYPES.JUMP_FLOAT, "FAST"],
  [SIMULATOR_SERVE_TYPES.JUMP, "SLOW"],
  [SIMULATOR_SERVE_TYPES.JUMP, "NORMAL"],
  [SIMULATOR_SERVE_TYPES.JUMP, "FAST"],
  [SIMULATOR_SERVE_TYPES.JUMP, "ULTRA_FAST"],
]);
const ABILITIES = Object.freeze([1, 25, 44, 45, 60, 79, 80, 99]);

function findCase(serveType, speedLevel) {
  for (const ability of ABILITIES) {
    if (!(getServeSpeedWeights(ability, serveType)[speedLevel] > 0)) continue;
    for (let seed = 1; seed <= 5000; seed += 1) {
      const launch = resolveServeLaunch({ team: "HOME",
        server: { id: "HOME-OP", serveAbility: ability, serveType },
        random: createSeededRandom(seed) });
      if (launch.speedLevel !== speedLevel) continue;
      const simulator = new ContinuousRallySimulator({ seed, servingTeam: "HOME",
        rotations: { HOME: "R4", AWAY: "R1" } });
      simulator.configureServe({ servingTeam: "HOME", ability, serveType });
      simulator.launch();
      for (let step = 0; step < 120 * 4 && simulator.status !== "ENDED"; step += 1) {
        const snapshot = simulator.updateFrame(1 / 120);
        if (snapshot.rallyPhase === "RECEIVE") return Object.freeze({ seed, ability, serveType, speedLevel });
      }
    }
  }
  throw new Error(`找不到可過網的 ${serveType} ${speedLevel} 固定 Seed。`);
}

function runMovementScenario({ team, rotation, serveCase, fps = 120 }) {
  const rotations = { HOME: "R1", AWAY: "R1", [team]: rotation };
  const simulator = new ContinuousRallySimulator({ seed: serveCase.seed,
    servingTeam: team, rotations });
  simulator.configureServe({ servingTeam: team, ability: serveCase.ability,
    serveType: serveCase.serveType });
  simulator.launch();
  let contactPosition = null, landed = false, movedAfterLanding = false;
  let defenseTarget = null;
  for (let step = 0; step < fps * 12 && simulator.status !== "ENDED"; step += 1) {
    const snapshot = simulator.updateFrame(1 / fps);
    const server = snapshot.players.find((player) => player.id === snapshot.serverPlayerId);
    assert.equal(server.job, getRotationConfig(rotation).serverJob);
    if (!contactPosition && snapshot.events.some((event) => event.type === "SERVE_CONTACT")) {
      contactPosition = { x: server.x, y: server.y };
      defenseTarget = server.currentWork?.target ? { ...server.currentWork.target } : null;
    }
    if (!server.jumpPhase || server.jumpPhase === "LANDED") landed = true;
    if (landed && contactPosition
      && Math.hypot(server.x - contactPosition.x, server.y - contactPosition.y) > 1) {
      movedAfterLanding = true;
    }
    if (movedAfterLanding && snapshot.simulationTime >= 2.5) break;
  }
  const snapshot = simulator.getSnapshot();
  const server = snapshot.players.find((player) => player.id === snapshot.serverPlayerId);
  assert.ok(contactPosition, `${team} ${rotation} ${serveCase.serveType} 必須真實發球。`);
  assert.ok(defenseTarget, "SERVE_CONTACT 後必須取得正式 DEFENSE 工作目標。 ");
  assert.equal(landed, true, "發球動作必須自然完成落地。 ");
  assert.equal(movedAfterLanding, true, "發球員落地後必須恢復正式移動。 ");
  const receiveStart = snapshot.events.find((event) => event.type === "RECEIVE_PHASE_STARTED");
  const landingTime = simulator.serveMotion?.startedAt === null || !simulator.serveMotion
    ? null : simulator.serveMotion.startedAt + simulator.serveMotion.jumpDuration;
  const crossedWhileAirborne = landingTime !== null && receiveStart
    ? receiveStart.time < landingTime - 1e-10 : false;
  return { crossedWhileAirborne, finalPosition: { x: server.x, y: server.y },
    contactPosition, defenseTarget, jumpPhase: server.jumpPhase ?? null,
    landingTime, receiveStartTime: receiveStart?.time ?? null };
}

const resolvedCases = SERVE_CASES.map(([serveType, speedLevel]) => findCase(serveType, speedLevel));
let airborneCrossingCount = 0;
for (const team of TEAMS) for (const rotation of RALLY_ROTATIONS) for (const serveCase of resolvedCases) {
  const result = runMovementScenario({ team, rotation, serveCase });
  if (result.crossedWhileAirborne) airborneCrossingCount += 1;
}
assert.ok(airborneCrossingCount > 0, "測試矩陣必須涵蓋球過網時發球員尚未落地。 ");

const fpsCase = resolvedCases.find((entry) => entry.serveType === SIMULATOR_SERVE_TYPES.JUMP
  && entry.speedLevel === "FAST");
const fpsRuns = [30, 60, 144].map((fps) =>
  runMovementScenario({ team: "HOME", rotation: "R4", serveCase: fpsCase, fps }));
for (const run of fpsRuns) {
  assert.equal(run.crossedWhileAirborne, fpsRuns[0].crossedWhileAirborne);
  assert.equal(run.jumpPhase, "LANDED");
  assert.equal(run.landingTime, fpsRuns[0].landingTime);
  assert.equal(run.receiveStartTime, fpsRuns[0].receiveStartTime);
  assert.deepEqual(run.defenseTarget, fpsRuns[0].defenseTarget);
}

function findEnding(reason) {
  for (let seed = 1; seed <= 500; seed += 1) {
    const simulator = new ContinuousRallySimulator({ seed, servingTeam: "HOME",
      rotations: { HOME: "R4", AWAY: "R1" } });
    simulator.configureServe({ servingTeam: "HOME", ability: 60,
      serveType: SIMULATOR_SERVE_TYPES.JUMP });
    simulator.launch();
    for (let step = 0; step < 120 * 20 && simulator.status !== "ENDED"; step += 1) {
      simulator.updateFrame(1 / 120);
    }
    if (simulator.rallyResult?.reason !== reason) continue;
    assert.equal(simulator.serveMotion.jumpPhase, "LANDED",
      `${reason} 收尾期間必須繼續更新發球落地動作。`);
    simulator.reset();
    assert.equal(simulator.serveMotion, null, "下一個 Rally 不得殘留上一球 serveMotion。 ");
    return seed;
  }
  throw new Error(`找不到 ${reason} 發球收尾 Seed。`);
}

const endingSeeds = Object.fromEntries(["SERVE_NET", "SERVE_OUT", "BALL_LANDED"]
  .map((reason) => [reason, findEnding(reason)]));
console.log(JSON.stringify({ cases: resolvedCases, airborneCrossingCount, endingSeeds }));
console.log("PASS: HOME/AWAY R1-R6 standing/jump-float/jump serve motion lands and resumes movement for every legal speed level; deterministic 30/60/144 FPS.");
