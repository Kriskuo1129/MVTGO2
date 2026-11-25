export const RECEIVE_QUALITY_PARAMETERS = Object.freeze({
  incomingDifficulty: Object.freeze({ ULTRA_FAST: 60, FAST: 40, MEDIUM: 20, SLOW: 0 }),
  maximumPositionBonus: 10,
  maximumPreparationBonus: 12,
  preparationSecondsForMaximum: 0.4,
  maximumMoraleBonus: 8,
  randomMinimum: -10,
  randomMaximum: 10,
  perfectThreshold: 75,
  normalThreshold: 40,
});

export const RECEIVE_SUCCESS_PARAMETERS = Object.freeze({
  scoreAnchors: Object.freeze([
    Object.freeze({ score: -35, probability: 0.20 }),
    Object.freeze({ score: 0, probability: 0.45 }),
    Object.freeze({ score: 25, probability: 0.75 }),
    Object.freeze({ score: 50, probability: 0.90 }),
    Object.freeze({ score: 75, probability: 0.97 }),
    Object.freeze({ score: 100, probability: 0.99 }),
  ]),
  errorFlight: Object.freeze({
    minimumDuration: 0.45,
    maximumDuration: 0.95,
    minimumReboundMultiplier: 0.4,
    maximumReboundMultiplier: 0.9,
    minimumOutputSpeed: 140,
    maximumOutputSpeed: 1200,
    minimumDistance: 120,
    maximumDistance: 650,
    minimumVerticalSpeedRatio: 0.2,
    maximumVerticalSpeedRatio: 0.45,
    directionSpreadRadians: Math.PI * 0.78,
  }),
});
