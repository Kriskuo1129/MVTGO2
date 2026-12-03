import { COMMENTARY_MODES } from "./commentary-store.js";

const TEAMS = Object.freeze(["HOME", "AWAY"]);
const freezeScore = (score) => Object.freeze({ HOME: score?.HOME ?? 0, AWAY: score?.AWAY ?? 0 });

function setSummary(snapshot, setNumber) {
  const completed = snapshot.setResults.find((entry) => entry.setNumber === setNumber);
  if (completed) return Object.freeze({ setNumber, score: freezeScore(completed.score),
    ended: true, winner: completed.winner });
  return Object.freeze({ setNumber, score: freezeScore(snapshot.setScores), ended: false, winner: null });
}

function playerIds(events) {
  return Object.freeze([...new Set(events.flatMap((event) =>
    [event.playerId, event.setterPlayerId].filter(Boolean))) ]);
}

export function createMatchRecordQuery({ snapshot, commentaryStore, teamNames }) {
  if (!snapshot || !commentaryStore) throw new TypeError("完整紀錄需要 Match Snapshot 與 Commentary Store。 ");
  const names = Object.freeze(Object.fromEntries(TEAMS.map((team) =>
    [team, teamNames?.[team] ?? team])));
  const full = commentaryStore.getAll(COMMENTARY_MODES.FULL);
  const summary = commentaryStore.getAll(COMMENTARY_MODES.SUMMARY);
  const settled = snapshot.rallyResults.map((result) => {
    const summaryRecord = summary.find((entry) => entry.eventType === "RALLY_SETTLED"
      && entry.rallyNumber === result.rallyNumber);
    const fullRecords = full.filter((entry) => entry.rallyNumber === result.rallyNumber
      && !["SUBSTITUTION", "SET_ENDED", "MATCH_ENDED"].includes(entry.eventType));
    const scoreAfter = freezeScore(result.score);
    const scoreBefore = freezeScore({ ...scoreAfter,
      [result.scoringTeam]: Math.max(0, scoreAfter[result.scoringTeam] - 1) });
    const scoreRecord = fullRecords.find((entry) => entry.eventType === "RALLY_SETTLED");
    return Object.freeze({ id: `set-${result.setNumber}-rally-${result.setRallyNumber}`,
      setNumber: result.setNumber, setRallyNumber: result.setRallyNumber,
      rallyNumber: result.rallyNumber, seed: result.seed, scoreBefore, scoreAfter,
      scoringTeam: result.scoringTeam, scoringTeamName: names[result.scoringTeam],
      reason: result.reason, summary: summaryRecord?.text ?? "得分紀錄尚未建立。",
      fullCommentary: Object.freeze(fullRecords.map((entry) => entry.text)),
      eventReference: Object.freeze({ rallyNumber: result.rallyNumber, seed: result.seed }),
      playerIds: playerIds(result.events), events: result.events,
      sequence: scoreRecord?.sequence ?? Number.MAX_SAFE_INTEGER });
  });
  const startedSets = [...new Set(settled.map((entry) => entry.setNumber)
    .concat(snapshot.currentSetNumber > 0 ? [snapshot.currentSetNumber] : []))].sort((a, b) => a - b);
  const systemEvents = full.filter((entry) => ["SUBSTITUTION", "SET_ENDED", "MATCH_ENDED"]
    .includes(entry.eventType)).map((entry) => Object.freeze({ id: entry.id,
      setNumber: entry.setNumber, rallyNumber: entry.rallyNumber, eventType: entry.eventType,
      team: entry.team, text: entry.text, sequence: entry.sequence }));
  const sets = startedSets.map((setNumber) => {
    const rallies = settled.filter((entry) => entry.setNumber === setNumber);
    const events = systemEvents.filter((entry) => entry.setNumber === setNumber);
    const timeline = [...rallies.map((entry) => Object.freeze({ kind: "RALLY", sequence: entry.sequence,
      record: entry })), ...events.map((entry) => Object.freeze({ kind: "SYSTEM", sequence: entry.sequence,
      record: entry }))].sort((a, b) => a.sequence - b.sequence);
    return Object.freeze({ ...setSummary(snapshot, setNumber), rallies: Object.freeze(rallies),
      systemEvents: Object.freeze(events), timeline: Object.freeze(timeline) });
  });
  return Object.freeze({ teamNames: names, status: snapshot.status,
    currentSetNumber: snapshot.currentSetNumber, setsWon: freezeScore(snapshot.setsWon),
    sets: Object.freeze(sets), winner: snapshot.matchResult?.winner ?? null,
    winnerName: snapshot.matchResult ? names[snapshot.matchResult.winner] : null,
    rallyCount: settled.length });
}
