import { SIMULATOR_FIXED_STEP, SIMULATOR_MAX_FRAME_DELTA } from "../simulator-core.js";

export const FAST_SIMULATION_CONFIG = Object.freeze({
  fixedStepSeconds: SIMULATOR_FIXED_STEP,
  advanceSeconds: SIMULATOR_MAX_FRAME_DELTA,
  advancesPerBatch: 8,
  rallyPlaybackIntervalMs: 200,
  setEndExtraHoldMs: 800,
});
