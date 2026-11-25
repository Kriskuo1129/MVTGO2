import assert from "node:assert/strict";
import { createSeededRandom } from "../src/simulator/attack-quality.js";
import {
  calculateReceiveSuccess,
  createReceiveErrorTrajectory,
  RECEIVE_QUALITIES,
  RECEIVE_RESULTS,
  resolveReceiveContact,
} from "../src/simulator/receive-quality.js";
import { SixPlayerReceiveSimulator } from "../src/simulator/team-simulator.js";

const base = { positionDistance: 0, idealRange: 84, preparationTime: 0.4, morale: 30 };
let calls = 0;
assert.deepEqual(resolveReceiveContact({ contacted: false, random: () => { calls += 1; return 0; } }),
  { result: RECEIVE_RESULTS.MISS, contacted: false });
assert.equal(calls, 0, "MISS 不得消耗成功率 RNG。");

for (const speed of ["SLOW", "MEDIUM", "NORMAL", "FAST", "ULTRA_FAST"]) {
  let prior = 0;
  for (const ability of [1, 25, 50, 75, 99]) {
    const value = calculateReceiveSuccess({ ...base, receiveAbility: ability, incomingSpeedLevel: speed });
    assert.ok(value.probability >= prior - 1e-12);
    prior = value.probability;
  }
}
for (const ability of [1, 50, 99]) {
  const probabilities = ["SLOW", "MEDIUM", "FAST", "ULTRA_FAST"].map((incomingSpeedLevel) =>
    calculateReceiveSuccess({ ...base, receiveAbility: ability, incomingSpeedLevel }).probability);
  for (let index = 1; index < probabilities.length; index += 1) {
    assert.ok(probabilities[index] <= probabilities[index - 1] + 1e-12);
  }
}

const perfect = resolveReceiveContact({ contacted: true, ...base, receiveAbility: 99,
  incomingSpeedLevel: "SLOW", random: () => 0 });
const normalValues = [0, 0.5];
const normal = resolveReceiveContact({ contacted: true, ...base, receiveAbility: 50,
  incomingSpeedLevel: "NORMAL", random: () => normalValues.shift() });
const bad = resolveReceiveContact({ contacted: true, ...base, receiveAbility: 1,
  incomingSpeedLevel: "ULTRA_FAST", random: () => 0 });
assert.equal(perfect.result, RECEIVE_RESULTS.SUCCESS);
assert.equal(perfect.quality, RECEIVE_QUALITIES.PERFECT);
assert.equal(normal.quality, RECEIVE_QUALITIES.NORMAL);
assert.equal(bad.quality, RECEIVE_QUALITIES.BAD);
const error = resolveReceiveContact({ contacted: true, ...base, receiveAbility: 1,
  incomingSpeedLevel: "ULTRA_FAST", random: () => 0.999 });
assert.equal(error.result, RECEIVE_RESULTS.ERROR);
assert.equal(error.qualityResult, undefined);

const errorInput = { start: { x: 1500, y: 450, height: 80 },
  incomingVelocity: { x: 900, y: -80, height: -120 } };
const trajectoryA = createReceiveErrorTrajectory({ ...errorInput, random: createSeededRandom(1234) });
const trajectoryB = createReceiveErrorTrajectory({ ...errorInput, random: createSeededRandom(1234) });
assert.deepEqual(trajectoryA, trajectoryB);
assert.ok(trajectoryA.duration > 0 && trajectoryA.arcHeight > 0);
assert.notEqual(trajectoryA.target.x, 0);
const homeError = createReceiveErrorTrajectory({ ...errorInput, receivingTeam: "HOME",
  random: createSeededRandom(1234) });
const awayError = createReceiveErrorTrajectory({ ...errorInput, receivingTeam: "AWAY",
  random: createSeededRandom(1234) });
assert.ok(homeError.target.x < homeError.start.x, "HOME 失控球必須往左後方飛。 ");
assert.ok(awayError.target.x > awayError.start.x, "AWAY 失控球必須往右後方飛。 ");
assert.deepEqual(homeError.start, errorInput.start, "失控球必須從真實接觸點連續起飛。 ");
assert.deepEqual(awayError.start, errorInput.start, "失控球必須從真實接觸點連續起飛。 ");

function sequenceRandom(...values) {
  let index = 0;
  return () => values[index++];
}

const comparableRandom = () => sequenceRandom(0.5, 0.5, 0.5, 0.5);
const speedCases = [300, 800, 1400].map((speed) => createReceiveErrorTrajectory({
  start: errorInput.start, incomingVelocity: { x: speed, y: 0, height: 0 },
  receivingTeam: "AWAY", random: comparableRandom(),
}));
assert.ok(speedCases[0].initialSpeed < speedCases[1].initialSpeed
  && speedCases[1].initialSpeed < speedCases[2].initialSpeed,
"慢速、中速、快速來球的失誤反彈速度必須依序增加。 ");
for (const trajectory of speedCases) {
  const horizontalSpeed = trajectory.distance / trajectory.duration;
  const verticalSpeed = (-trajectory.start.height + 4 * trajectory.arcHeight)
    / trajectory.duration;
  assert.ok(Math.abs(Math.hypot(horizontalSpeed, verticalSpeed) - trajectory.initialSpeed) < 1e-9,
    "HIGH_ARC 的距離、時間與弧高必須還原指定初始速度。 ");
  assert.ok(trajectory.reboundMultiplier >= 0.4 && trajectory.reboundMultiplier <= 0.9);
}
assert.ok(speedCases[0].initialSpeed <= 300 * 0.9,
  "慢速來球不得產生超過反彈倍率上限的高速噴球。 ");
const nearStationary = createReceiveErrorTrajectory({ start: errorInput.start,
  incomingVelocity: { x: 0, y: 0, height: 0 }, receivingTeam: "HOME",
  random: comparableRandom() });
assert.equal(nearStationary.initialSpeed, 140, "極低速接觸必須使用集中設定的最小失誤球速。 ");
const outOfBounds = createReceiveErrorTrajectory({ start: { x: 100, y: 450, height: 80 },
  incomingVelocity: { x: 1400, y: 0, height: 0 }, receivingTeam: "HOME",
  random: sequenceRandom(0.5, 0.99, 0.5, 0.5) });
assert.ok(outOfBounds.target.x < 0, "失誤反彈仍必須可能飛出場外。 ");
const sideLeft = createReceiveErrorTrajectory({ ...errorInput, receivingTeam: "AWAY",
  random: sequenceRandom(0, 0.5, 0.5, 0.5) });
const sideRight = createReceiveErrorTrajectory({ ...errorInput, receivingTeam: "AWAY",
  random: sequenceRandom(0.999, 0.5, 0.5, 0.5) });
assert.ok(sideLeft.target.y < errorInput.start.y && sideRight.target.y > errorInput.start.y,
  "失誤球必須保留左右側邊偏移。 ");
let randomCalls = 0;
createReceiveErrorTrajectory({ ...errorInput, receivingTeam: "HOME", random: () => {
  randomCalls += 1;
  return 0.5;
} });
assert.equal(randomCalls, 4, "失誤球路須維持既有 RNG 呼叫數量。 ");

function runError(fps) {
  const simulator = new SixPlayerReceiveSimulator({ random: () => 0.999 });
  simulator.launch({ x: 1800, y: 450 });
  for (let frame = 0; frame < fps * 5 && simulator.status !== "RECEIVE_ERROR_COMPLETE"
    && simulator.status !== "MISSED"; frame += 1) simulator.updateFrame(1 / fps);
  return simulator.getSnapshot();
}
const error30 = runError(30), error60 = runError(60), error144 = runError(144);
for (const snapshot of [error30, error60, error144]) {
  assert.equal(snapshot.receiveOutcome.result, RECEIVE_RESULTS.ERROR);
  assert.equal(snapshot.status, "RECEIVE_ERROR_COMPLETE");
  assert.equal(snapshot.receiveQuality, null);
  assert.ok(snapshot.events.some((event) => event.type === "RECEIVE_ERROR_STARTED"));
  assert.ok(snapshot.events.some((event) => event.type === "RECEIVE_ERROR_LANDED"));
  assert.equal(snapshot.events.some((event) => event.type === "SECOND_PASS_STARTED"), false);
}
assert.deepEqual(error30.receiveErrorTrajectory, error60.receiveErrorTrajectory);
assert.deepEqual(error30.receiveErrorTrajectory, error144.receiveErrorTrajectory);
assert.deepEqual(error30.ball, error60.ball);
assert.deepEqual(error30.ball, error144.ball);

console.log("PASS: MISS no RNG; receive success monotonic by ability/speed; SUCCESS qualities; reproducible ERROR flight; identical 30/60/144 FPS.");
