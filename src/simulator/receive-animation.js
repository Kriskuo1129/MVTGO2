export const RECEIVE_SPEED_LEVELS = Object.freeze({
  ULTRA_FAST: "ULTRA_FAST",
  FAST: "FAST",
  MEDIUM: "MEDIUM",
  SLOW: "SLOW",
});

export const RECEIVE_MINIMUM_SCALE = 0.78;
export const ULTRA_FAST_RECEIVE_SCALE = 1;

export const RECEIVE_ROLL_ANIMATION = Object.freeze({
  durationMs: 900,
  distanceInAvatarDiameters: 1,
  rotationDegrees: 360,
  impactBySpeedLevel: Object.freeze({
    SLOW: 0,
    MEDIUM: 30,
    NORMAL: 30,
    FAST: 80,
    ULTRA_FAST: 120,
  }),
});

export const RECEIVE_SPEED_OPTIONS = Object.freeze([
  Object.freeze({ level: RECEIVE_SPEED_LEVELS.ULTRA_FAST, label: "超快", flightDuration: 0.8, arcHeight: 120, minimumScale: ULTRA_FAST_RECEIVE_SCALE, animationDurationMs: 900 }),
  Object.freeze({ level: RECEIVE_SPEED_LEVELS.FAST, label: "快", flightDuration: 1.0, arcHeight: 190, minimumScale: RECEIVE_MINIMUM_SCALE, animationDurationMs: 420 }),
  Object.freeze({ level: RECEIVE_SPEED_LEVELS.MEDIUM, label: "中", flightDuration: 1.3, arcHeight: 270, minimumScale: RECEIVE_MINIMUM_SCALE, animationDurationMs: 350 }),
  Object.freeze({ level: RECEIVE_SPEED_LEVELS.SLOW, label: "慢", flightDuration: 1.5, arcHeight: 360, minimumScale: RECEIVE_MINIMUM_SCALE, animationDurationMs: 300 }),
]);

export const RECEIVE_ANIMATION_CLASS_NAMES = Object.freeze([
  "receive-speed-ultra-fast",
  "receive-speed-fast",
  "receive-speed-medium",
  "receive-speed-slow",
]);

const RECEIVE_ANIMATION_PROFILES = Object.freeze({
  [RECEIVE_SPEED_LEVELS.ULTRA_FAST]: Object.freeze({
    ...RECEIVE_SPEED_OPTIONS[0],
    className: "receive-speed-ultra-fast",
  }),
  [RECEIVE_SPEED_LEVELS.FAST]: Object.freeze({
    ...RECEIVE_SPEED_OPTIONS[1],
    className: "receive-speed-fast",
  }),
  [RECEIVE_SPEED_LEVELS.MEDIUM]: Object.freeze({
    ...RECEIVE_SPEED_OPTIONS[2],
    className: "receive-speed-medium",
  }),
  [RECEIVE_SPEED_LEVELS.SLOW]: Object.freeze({
    ...RECEIVE_SPEED_OPTIONS[3],
    className: "receive-speed-slow",
  }),
});

export function getReceiveSpeedLevel(flightDuration) {
  if (!Number.isFinite(flightDuration) || flightDuration <= 0) {
    throw new TypeError("接球動畫需要有效的球飛行時間。");
  }
  if (flightDuration <= 0.9) return RECEIVE_SPEED_LEVELS.ULTRA_FAST;
  if (flightDuration <= 1.15) return RECEIVE_SPEED_LEVELS.FAST;
  if (flightDuration <= 1.4) return RECEIVE_SPEED_LEVELS.MEDIUM;
  return RECEIVE_SPEED_LEVELS.SLOW;
}

export function getReceiveAnimationProfile(flightDuration) {
  return RECEIVE_ANIMATION_PROFILES[getReceiveSpeedLevel(flightDuration)];
}

export const getReceiveSpeedProfile = getReceiveAnimationProfile;

export function normalizeReceiveAnimationSpeedLevel(speedLevel) {
  if (speedLevel === "NORMAL") return RECEIVE_SPEED_LEVELS.MEDIUM;
  if (Object.values(RECEIVE_SPEED_LEVELS).includes(speedLevel)) return speedLevel;
  return RECEIVE_SPEED_LEVELS.SLOW;
}

export function getReceiveAnimationProfileBySpeedLevel(speedLevel, { ultraFastFallback = false } = {}) {
  const normalized = normalizeReceiveAnimationSpeedLevel(speedLevel);
  return RECEIVE_ANIMATION_PROFILES[ultraFastFallback && normalized === RECEIVE_SPEED_LEVELS.ULTRA_FAST
    ? RECEIVE_SPEED_LEVELS.FAST : normalized];
}

export function calculateReceiveRollProbability({ speedLevel, effectiveReceiveAbility }) {
  const impactValue = RECEIVE_ROLL_ANIMATION.impactBySpeedLevel[speedLevel]
    ?? RECEIVE_ROLL_ANIMATION.impactBySpeedLevel[normalizeReceiveAnimationSpeedLevel(speedLevel)] ?? 0;
  const ability = Number.isFinite(effectiveReceiveAbility) ? effectiveReceiveAbility : 1;
  return Math.max(0, Math.min(1, (impactValue - ability) / 100));
}

export function resolveReceiveAnimation({ result, quality = null, speedLevel,
  effectiveReceiveAbility, randomValue = 0 }) {
  if (result === "MISS") return Object.freeze({ type: "NONE", rollProbability: 0 });
  const rollProbability = result === "ERROR" ? 1
    : calculateReceiveRollProbability({ speedLevel, effectiveReceiveAbility });
  if (result === "ERROR" || randomValue < rollProbability) {
    return Object.freeze({ type: "ROLL", rollProbability, quality,
      durationMs: RECEIVE_ROLL_ANIMATION.durationMs,
      distanceInAvatarDiameters: RECEIVE_ROLL_ANIMATION.distanceInAvatarDiameters,
      rotationDegrees: RECEIVE_ROLL_ANIMATION.rotationDegrees });
  }
  const profile = getReceiveAnimationProfileBySpeedLevel(speedLevel, { ultraFastFallback: true });
  return Object.freeze({ type: "SCALE", rollProbability, quality,
    speedLevel: profile.level, minimumScale: profile.minimumScale,
    durationMs: profile.animationDurationMs });
}

export function createReceiveVisualRandom({ seed, playerId, eventTime, eventIndex = 0 }) {
  const input = `${seed ?? 0}|${playerId ?? ""}|${eventTime ?? 0}|${eventIndex}`;
  let hash = 2166136261;
  for (let index = 0; index < input.length; index += 1) {
    hash ^= input.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) / 0x100000000;
}

export function getReceivePushDirection(receiveDirection) {
  if (receiveDirection === "FROM_LEFT") return 1;
  if (receiveDirection === "FROM_RIGHT") return -1;
  throw new RangeError(`未知的來球方向：${receiveDirection}`);
}
