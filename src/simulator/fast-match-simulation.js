import { FORMAL_MATCH_STATES } from "./formal-match-session.js";
import { FAST_SIMULATION_CONFIG } from "./config/fast-simulation-config.js";

const END_STATES = Object.freeze([FORMAL_MATCH_STATES.MATCH_ENDED, FORMAL_MATCH_STATES.ABORTED]);
const defaultYield = () => new Promise((resolve) => setTimeout(resolve, 0));

export class FastMatchSimulationController {
  constructor({ match, commentaryAdapter, config = FAST_SIMULATION_CONFIG,
    yieldControl = defaultYield }) {
    this.match = match;
    this.commentaryAdapter = commentaryAdapter;
    this.config = config;
    this.yieldControl = yieldControl;
    this.cancelled = false;
    this.running = false;
  }

  cancel() { this.cancelled = true; }

  async run({ onProgress = () => {} } = {}) {
    if (this.running) throw new Error("快速模擬已經執行中。 ");
    this.running = true;
    this.cancelled = false;
    const startedAt = globalThis.performance?.now?.() ?? Date.now();
    const initial = this.match.getSnapshot();
    const initialRallyCount = initial.rallyResults.length;
    let batches = 0;
    let maximumBatchDurationMs = 0;
    try {
      if (initial.status === FORMAL_MATCH_STATES.PAUSED) this.match.resume();
      this.commentaryAdapter.sync(this.match.getSnapshot());
      while (!END_STATES.includes(this.match.getSnapshot().status)) {
        if (this.cancelled) throw new Error("快速模擬已取消。 ");
        const batchStartedAt = globalThis.performance?.now?.() ?? Date.now();
        let advances = 0;
        let snapshot = this.match.getSnapshot();
        while (advances < this.config.advancesPerBatch && !END_STATES.includes(snapshot.status)) {
          const previousStatus = snapshot.status;
          snapshot = this.match.advance(previousStatus === FORMAL_MATCH_STATES.RALLY_RUNNING
            ? this.config.advanceSeconds : 0);
          if (previousStatus === FORMAL_MATCH_STATES.RALLY_RUNNING
            && snapshot.status !== FORMAL_MATCH_STATES.RALLY_RUNNING) {
            this.commentaryAdapter.sync(snapshot);
          }
          advances += 1;
        }
        this.commentaryAdapter.sync(snapshot);
        const batchDuration = (globalThis.performance?.now?.() ?? Date.now()) - batchStartedAt;
        maximumBatchDurationMs = Math.max(maximumBatchDurationMs, batchDuration);
        batches += 1;
        onProgress(Object.freeze({ completedRallies: snapshot.rallyResults.length - initialRallyCount,
          currentSetNumber: snapshot.currentSetNumber, batches, batchDurationMs: batchDuration }));
        if (!END_STATES.includes(snapshot.status)) await this.yieldControl();
      }
      const snapshot = this.match.getSnapshot();
      if (snapshot.status === FORMAL_MATCH_STATES.ABORTED) {
        throw new Error(`快速模擬中止：${snapshot.fault?.code ?? "UNKNOWN"} ${snapshot.fault?.message ?? ""}`.trim());
      }
      return Object.freeze({ initialSnapshot: initial, finalSnapshot: snapshot,
        completedRallies: snapshot.rallyResults.length - initialRallyCount, batches,
        elapsedMs: (globalThis.performance?.now?.() ?? Date.now()) - startedAt,
        maximumBatchDurationMs });
    } finally { this.running = false; }
  }
}

export function createFastPlaybackData({ record, initialSnapshot }) {
  const initialRallyCount = initialSnapshot.rallyResults.length;
  const setsWon = { ...initialSnapshot.setsWon };
  const rallies = [];
  for (const set of record.sets) {
    const newRallies = set.rallies.filter((entry) => entry.rallyNumber > initialRallyCount);
    for (const rally of newRallies) {
      const isSetEnd = set.ended && rally === set.rallies.at(-1);
      if (isSetEnd) setsWon[set.winner] += 1;
      const messages = [rally.summary];
      if (isSetEnd) messages.push(...set.systemEvents.filter((entry) =>
        ["SET_ENDED", "MATCH_ENDED"].includes(entry.eventType)).map((entry) => entry.text));
      rallies.push(Object.freeze({ id: rally.id, setNumber: rally.setNumber,
        rallyNumber: rally.rallyNumber, scoreBefore: rally.scoreBefore,
        scoreAfter: rally.scoreAfter, scoringTeam: rally.scoringTeam,
        summary: rally.summary, setsWonAfter: Object.freeze({ ...setsWon }),
        setEnded: isSetEnd, messages: Object.freeze(messages) }));
    }
  }
  return Object.freeze({ initial: Object.freeze({ currentSetNumber: initialSnapshot.currentSetNumber,
    setScores: Object.freeze({ ...initialSnapshot.setScores }),
    setsWon: Object.freeze({ ...initialSnapshot.setsWon }) }),
  rallies: Object.freeze(rallies), totalRemainingRallies: rallies.length,
  finalRecord: record });
}
