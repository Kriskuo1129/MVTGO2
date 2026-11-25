import assert from "node:assert/strict";
import { ContinuousRallySimulator } from "../src/simulator/continuous-rally-simulator.js";
import { getServeSpeedWeights, getServePosition, normalizeServeType,
  getDeceleratedServeDuration, getServeFlightDeceleration, resolveServeLaunch,
  getServeInitialHorizontalSpeed,
  SERVE_TARGET_ZONE_WEIGHTS, SIMULATOR_SERVE_TYPES } from "../src/simulator/serve-system.js";
import { createSimulatorBall, getBallPathProgress, getBallTimeProgress,
  getSimulatorBallVelocity, launchSimulatorBall, sampleSimulatorBall } from "../src/simulator/ball.js";
import { createSeededRandom, getSpikeReferenceSpeed } from "../src/simulator/attack-quality.js";
import { SPIKE_COURT_V1 } from "../src/simulator/spike-court.js";

for (const ability of [1, 44, 45, 79, 80, 99]) for (const serveType of Object.values(SIMULATOR_SERVE_TYPES)) {
  const weights = getServeSpeedWeights(ability, serveType);
  assert.ok(Math.abs(Object.values(weights).reduce((sum, value) => sum + value, 0) - 100) < 1e-8);
  assert.equal(ability < 45 ? weights.FAST : weights.FAST > 0, ability < 45 ? 0 : true);
  assert.equal(serveType !== SIMULATOR_SERVE_TYPES.JUMP || ability < 80
    ? weights.ULTRA_FAST : weights.ULTRA_FAST > 0,
  serveType !== SIMULATOR_SERVE_TYPES.JUMP || ability < 80 ? 0 : true);
}
assert.equal(getServeSpeedWeights(99, SIMULATOR_SERVE_TYPES.STANDING).ULTRA_FAST, 0);
assert.ok(Math.abs(getServeSpeedWeights(80, SIMULATOR_SERVE_TYPES.JUMP).ULTRA_FAST - 1) < 0.5);
assert.ok(Math.abs(getServeSpeedWeights(99, SIMULATOR_SERVE_TYPES.JUMP).ULTRA_FAST - 30) < 5);
assert.equal(normalizeServeType("一般"), "STANDING");
assert.equal(normalizeServeType("跳飄"), "JUMP_FLOAT");
assert.equal(normalizeServeType("跳發"), "JUMP");

const expectedDeceleration = { SLOW: 0.40, NORMAL: 0.30, FAST: 0.20, ULTRA_FAST: 0.10 };
const measuredFlightProfiles = {};
for (const [speedLevel, deceleration] of Object.entries(expectedDeceleration)) {
  assert.equal(getServeFlightDeceleration(speedLevel), deceleration);
  const originalDuration = 1;
  const duration = getDeceleratedServeDuration(originalDuration, deceleration);
  const referenceSpeed = getServeInitialHorizontalSpeed(speedLevel);
  assert.ok(Math.abs(duration - 1 / (1 - deceleration / 2)) < 1e-12);
  const ball = createSimulatorBall({ x: 0, y: 0, height: 100 });
  launchSimulatorBall(ball, { start: { x: 0, y: 0, height: 100 },
    target: { x: referenceSpeed, y: 0, height: 30 }, duration, arcHeight: 250,
    pathDeceleration: deceleration });
  const startVelocity = getSimulatorBallVelocity(ball, 0);
  const endVelocity = getSimulatorBallVelocity(ball, duration);
  const startHorizontalSpeed = Math.hypot(startVelocity.x, startVelocity.y);
  const endHorizontalSpeed = Math.hypot(endVelocity.x, endVelocity.y);
  assert.ok(Math.abs(startHorizontalSpeed - referenceSpeed / originalDuration) < 1e-9,
    `${speedLevel} 初始水平速度必須等於舊模型。`);
  assert.ok(Math.abs(endHorizontalSpeed / startHorizontalSpeed - (1 - deceleration)) < 1e-12,
    `${speedLevel} 末速保留比例不正確。`);
  let previousProgress = -Infinity;
  for (let sampleIndex = 0; sampleIndex <= 100; sampleIndex += 1) {
    const u = sampleIndex / 100;
    const progress = getBallPathProgress(u, deceleration);
    assert.ok(progress >= previousProgress && progress >= 0 && progress <= 1);
    previousProgress = progress;
    assert.ok(Math.abs(getBallTimeProgress(progress, deceleration) - u) < 1e-10);
  }
  for (const pathProgress of [0, 0.25, 0.5, 0.75, 1]) {
    const adjusted = sampleSimulatorBall(ball,
      getBallTimeProgress(pathProgress, deceleration) * duration);
    const linear = createSimulatorBall({ x: 0, y: 0, height: 100 });
    launchSimulatorBall(linear, { start: ball.start, target: ball.target,
      duration: originalDuration, arcHeight: ball.arcHeight });
    const baseline = sampleSimulatorBall(linear, pathProgress * originalDuration);
    assert.ok(Math.abs(adjusted.x - baseline.x) < 1e-9
      && Math.abs(adjusted.y - baseline.y) < 1e-9
      && Math.abs(adjusted.height - baseline.height) < 1e-9,
    `${speedLevel} 必須只重參數化時間，不可改變球路幾何。`);
  }
  measuredFlightProfiles[speedLevel] = { duration, startHorizontalSpeed, endHorizontalSpeed };
}
assert.equal(getBallPathProgress(0.37, 0), 0.37);
assert.equal(getBallTimeProgress(0.37, 0), 0.37);
const expectedServeTimesAt700 = { SLOW: 1, NORMAL: 0.8, FAST: 0.65,
  ULTRA_FAST: getDeceleratedServeDuration(0.45, 0.1) };
for (const [speedLevel, expectedDuration] of Object.entries(expectedServeTimesAt700)) {
  const deceleration = getServeFlightDeceleration(speedLevel);
  const initialSpeed = getServeInitialHorizontalSpeed(speedLevel);
  const actualDuration = getDeceleratedServeDuration(700 / initialSpeed, deceleration);
  assert.ok(Math.abs(actualDuration - expectedDuration) < 1e-12,
    `${speedLevel} 的 700 單位完整發球時間不正確。`);
}
for (const [speedLevel, flightTime] of Object.entries({
  SLOW: 1.2, NORMAL: 0.9, FAST: 0.65, ULTRA_FAST: 0.45,
})) {
  assert.equal(getSpikeReferenceSpeed(speedLevel), 700 / flightTime,
    `發球專用速度不得改變 ${speedLevel} 攻擊速度基準。`);
}

for (const team of ["HOME", "AWAY"]) {
  const counts = { BACK: 0, FRONT: 0 };
  for (let seed = 1; seed <= 4000; seed += 1) {
    const launch = resolveServeLaunch({ team,
      server: { id: `${team}-S`, serveAbility: 99, serveType: "STANDING" },
      random: createSeededRandom(seed) });
    counts[launch.targetZone] += 1;
    assert.equal(team === "HOME" ? launch.target.x > SPIKE_COURT_V1.netX
      : launch.target.x < SPIKE_COURT_V1.netX, true);
  }
  const backRate = counts.BACK / (counts.BACK + counts.FRONT) * 100;
  assert.ok(Math.abs(backRate - SERVE_TARGET_ZONE_WEIGHTS.BACK) < 2,
    `${team} 後場發球抽樣必須接近 80%。`);
}

function start(team, seed = 7, serveType = SIMULATOR_SERVE_TYPES.JUMP) {
  const simulator = new ContinuousRallySimulator({ seed, servingTeam: team });
  simulator.configureServe({ servingTeam: team, ability: 80, serveType });
  simulator.launch();
  const prepared = simulator.getSnapshot();
  assert.equal(prepared.rallyPhase, "SERVE_PREPARE");
  assert.equal(prepared.ballFlightId, 0);
  const server = prepared.players.find((player) => player.id === prepared.serverPlayerId);
  assert.equal(server.job, "S");
  assert.equal(server.action, "SERVE_PREPARE");
  assert.equal(team === "HOME" ? server.x < SPIKE_COURT_V1.bounds.minX : server.x > SPIKE_COURT_V1.bounds.maxX, true);
  let maximumTossHeight = 0;
  for (let i = 0; i < 240 && !simulator.events.some((event) => event.type === "SERVE_CONTACT"); i += 1) {
    const snapshot = simulator.updateFrame(1 / 120);
    maximumTossHeight = Math.max(maximumTossHeight, snapshot.ball.height);
  }
  const contacted = simulator.getSnapshot();
  assert.ok(contacted.events.some((event) => event.type === "SERVE_CONTACT"));
  assert.equal(contacted.ballFlightId, 1);
  assert.equal(team === "HOME"
    ? contacted.serveResolution.target.x > SPIKE_COURT_V1.netX
    : contacted.serveResolution.target.x < SPIKE_COURT_V1.netX, true);
  return { simulator, maximumTossHeight, contactAction: contacted.players
    .find((player) => player.id === contacted.serverPlayerId).action,
    contactHeight: contacted.events.find((event) => event.type === "SERVE_CONTACT").contactHeight };
}

for (const team of ["HOME", "AWAY"]) for (const type of Object.values(SIMULATOR_SERVE_TYPES)) start(team, 7, type);
const standingContact = start("HOME", 7, SIMULATOR_SERVE_TYPES.STANDING);
const jumpContact = start("HOME", 7, SIMULATOR_SERVE_TYPES.JUMP);
assert.ok(jumpContact.maximumTossHeight > standingContact.maximumTossHeight);
assert.ok(jumpContact.contactHeight > standingContact.contactHeight);
assert.equal(standingContact.contactAction, "RECEIVE");
assert.equal(jumpContact.contactAction, "ATTACK");

const missedToss = new ContinuousRallySimulator({ seed: 7, servingTeam: "HOME" });
missedToss.configureServe({ servingTeam: "HOME", ability: 80, serveType: "STANDING" });
missedToss.launch();
for (let step = 0; step < 30; step += 1) missedToss.updateFrame(1 / 120);
const missedServer = missedToss.players.find((player) => player.id === missedToss.serverPlayerId);
missedServer.x -= 300; missedServer.targetX = missedServer.x;
for (let step = 0; step < 600 && missedToss.status !== "ENDED"; step += 1) missedToss.updateFrame(1 / 120);
assert.equal(missedToss.rallyResult.reason, "SERVE_TOSS_MISSED");
assert.equal(missedToss.ballFlightId, 0, "未真實擊中拋球不得建立正式發球球路。");

function complete({ team = "HOME", seed = 7, fps = 60 } = {}) {
  const simulator = new ContinuousRallySimulator({ seed, servingTeam: team });
  simulator.launch();
  for (let i = 0; i < fps * 45 && simulator.status !== "ENDED"; i += 1) simulator.updateFrame(1 / fps);
  return simulator.getSnapshot();
}

function firstReceiveOutcome(fps) {
  const simulator = new ContinuousRallySimulator({ seed: 1, servingTeam: "HOME" });
  simulator.launch();
  let phaseStartPreparation = null;
  for (let frame = 0; frame < fps * 10 && !simulator.receiveOutcome; frame += 1) {
    const snapshot = simulator.updateFrame(1 / fps);
    if (phaseStartPreparation === null && snapshot.rallyPhase === "RECEIVE") {
      phaseStartPreparation = snapshot.players.find((entry) =>
        entry.id === snapshot.primaryReceiverId)?.receivePreparationTime;
    }
  }
  assert.ok(simulator.receiveOutcome, "固定 Seed 必須完成第一次接球判定。 ");
  return { phaseStartPreparation, preparationTime: simulator.receiveOutcome.preparationTime,
    preparationBonus: simulator.receiveOutcome.preparationBonus,
    result: simulator.receiveOutcome.result, quality: simulator.receiveOutcome.quality };
}

const preparationRuns = [30, 60, 144].map(firstReceiveOutcome);
assert.deepEqual(preparationRuns, [preparationRuns[0], preparationRuns[0], preparationRuns[0]],
  "接球準備時間必須依固定步進累積，不受畫面 FPS 影響。 ");
assert.equal(preparationRuns[0].phaseStartPreparation, 0,
  "新接球階段不得沿用前一階段準備時間。 ");
assert.ok(preparationRuns[0].preparationTime > 0,
  "接球員提前到位後必須累積正式準備時間。 ");

const deterministicA = complete({ team: "HOME", seed: 1 });
const deterministicB = complete({ team: "HOME", seed: 1 });
assert.deepEqual(deterministicA.rallyResult, deterministicB.rallyResult);
assert.deepEqual(deterministicA.serveResolution, deterministicB.serveResolution);
const serveContact = deterministicA.events.find((event) => event.type === "SERVE_CONTACT");
const receiveTouch = deterministicA.events.find((event) => event.type === "RECEIVE_TOUCH");
assert.ok(serveContact && receiveTouch, "固定 Seed 必須包含正式發球及接球接觸。 ");
const contactVelocityBall = createSimulatorBall(deterministicA.serveResolution.start);
launchSimulatorBall(contactVelocityBall, deterministicA.serveResolution);
const expectedContactVelocity = getSimulatorBallVelocity(contactVelocityBall,
  receiveTouch.time - serveContact.time);
const measuredContactHorizontalSpeed = Math.hypot(
  receiveTouch.incomingVelocity.x, receiveTouch.incomingVelocity.y);
const expectedContactHorizontalSpeed = Math.hypot(
  expectedContactVelocity.x, expectedContactVelocity.y);
assert.ok(Math.abs(measuredContactHorizontalSpeed - expectedContactHorizontalSpeed)
  / expectedContactHorizontalSpeed < 0.02,
"接球接觸速度必須與減速後當下球體運動一致。 ");
assert.ok(measuredContactHorizontalSpeed
  < Math.hypot(deterministicA.serveResolution.target.x - deterministicA.serveResolution.start.x,
    deterministicA.serveResolution.target.y - deterministicA.serveResolution.start.y)
    / deterministicA.serveResolution.originalDuration,
"接球不得沿用發球初始水平速度。 ");
assert.ok(deterministicA.events.filter((event) => event.type === "ATTACK_STARTED").length >= 2,
  "正式發球成功後必須能銜接既有多拍攻防。");
assert.equal(complete({ team: "HOME", seed: 9 }).rallyResult.reason, "SERVE_NET");
assert.equal(complete({ team: "HOME", seed: 42 }).rallyResult.reason, "SERVE_OUT");
assert.equal(complete({ team: "AWAY", seed: 6 }).rallyResult.reason, "SERVE_NET");
function observeServeNet(team, seed) {
  const simulator = new ContinuousRallySimulator({ seed, servingTeam: team });
  simulator.launch();
  let locked = null, minimumFinishingHeight = Infinity;
  for (let step = 0; step < 60 * 45 && simulator.status !== "ENDED"; step += 1) {
    const snapshot = simulator.updateFrame(1 / 60);
    if (snapshot.rallyResult?.reason === "SERVE_NET") {
      locked ??= snapshot;
      minimumFinishingHeight = Math.min(minimumFinishingHeight, snapshot.ball.height);
    }
  }
  return { locked, minimumFinishingHeight, ended: simulator.getSnapshot() };
}
for (const [team, seed] of [["HOME", 9], ["AWAY", 6]]) {
  const observed = observeServeNet(team, seed);
  assert.equal(observed.locked.status, "FINISHING", "SERVE_NET 規則鎖定後必須繼續播放收尾。");
  const lockedEvent = observed.ended.events.find((event) => event.type === "RALLY_RESULT_LOCKED");
  assert.equal(lockedEvent.ballX, SPIKE_COURT_V1.netX, "掛網收尾必須從真實碰網位置開始。");
  assert.ok(lockedEvent.ballHeight > 32.5 && observed.minimumFinishingHeight <= 32.5 + 1e-9,
    "掛網後排球必須從碰網高度連續下墜至地面。");
  assert.ok(observed.ended.events.some((event) => event.type === "FINISHING_BOUNCE"),
    "掛網球必須落地後完成自然反彈。");
  assert.equal(observed.ended.rallyResult.reason, "SERVE_NET");
  assert.equal(observed.ended.rallyResult.scoringTeam, team === "HOME" ? "AWAY" : "HOME");
}
const fpsRuns = [30, 60, 144].map((fps) => complete({ team: "HOME", seed: 1, fps }));
assert.deepEqual(fpsRuns.map((run) => run.rallyResult), [fpsRuns[0].rallyResult, fpsRuns[0].rallyResult, fpsRuns[0].rallyResult]);
assert.deepEqual(fpsRuns.map((run) => run.events.map((event) => event.type)),
  [fpsRuns[0].events.map((event) => event.type), fpsRuns[0].events.map((event) => event.type), fpsRuns[0].events.map((event) => event.type)]);
const timingEventTypes = new Set(["SERVE_CONTACT", "RECEIVE_TOUCH", "RALLY_RESULT_LOCKED"]);
assert.deepEqual(fpsRuns.map((run) => run.events
  .filter((event) => timingEventTypes.has(event.type)).map((event) => [event.type, event.time])),
[fpsRuns[0].events.filter((event) => timingEventTypes.has(event.type)).map((event) => [event.type, event.time]),
  fpsRuns[0].events.filter((event) => timingEventTypes.has(event.type)).map((event) => [event.type, event.time]),
  fpsRuns[0].events.filter((event) => timingEventTypes.has(event.type)).map((event) => [event.type, event.time])]);
assert.ok(getServePosition("HOME").x < SPIKE_COURT_V1.bounds.minX);
assert.ok(getServePosition("AWAY").x > SPIKE_COURT_V1.bounds.maxX);

console.log("PASS: formal HOME/AWAY R1 S serve; STANDING/JUMP real toss and descending swept contact; mirrored baseline positions; ability speed thresholds; net/out/continuous play; deterministic 30/60/144 FPS.");
