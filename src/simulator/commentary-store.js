export const COMMENTARY_MODES = Object.freeze({ FULL: "FULL", SUMMARY: "SUMMARY" });

export class CommentaryStore {
  constructor() {
    this.records = { FULL: [], SUMMARY: [] };
    this.ids = new Set();
    this.sequence = 0;
  }

  append(mode, entry) {
    if (!Object.hasOwn(this.records, mode)) throw new RangeError(`未知轉播模式：${mode}`);
    if (!entry?.id || typeof entry.text !== "string") throw new TypeError("轉播紀錄需要 id 與 text。 ");
    const id = `${mode}:${entry.id}`;
    if (this.ids.has(id)) return null;
    this.ids.add(id);
    const record = Object.freeze({ id, sequence: ++this.sequence, mode,
      setNumber: entry.setNumber ?? null, rallyNumber: entry.rallyNumber ?? null,
      simulationTime: entry.simulationTime ?? null, eventType: entry.eventType ?? null,
      team: entry.team ?? null, playerId: entry.playerId ?? null,
      score: entry.score ? Object.freeze({ ...entry.score }) : null, text: entry.text });
    this.records[mode].push(record);
    return record;
  }

  getAll(mode) { return Object.freeze([...this.records[mode]]); }
  getLatest(mode, count = 3) { return Object.freeze(this.records[mode].slice(-count)); }
  clear() { this.records = { FULL: [], SUMMARY: [] }; this.ids.clear(); this.sequence = 0; }
}
