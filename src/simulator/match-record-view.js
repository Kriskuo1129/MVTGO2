const FILTERS = Object.freeze(["ALL", "HOME", "AWAY"]);

export class MatchRecordView {
  constructor({ root, onBack }) {
    this.root = root;
    this.onBack = onBack;
    this.selectedSet = null;
    this.filter = "ALL";
    this.expanded = new Set();
    this.record = null;
    this.fields = Object.fromEntries(["teams", "status", "sets", "set-tabs", "filters", "list"]
      .map((name) => [name, root.querySelector(`[data-record-field="${name}"]`)]));
    this.root.querySelector("[data-record-action=back]").addEventListener("click", onBack);
    this.fields["set-tabs"].addEventListener("click", (event) => {
      const button = event.target.closest("button[data-set-number]");
      if (!button) return;
      this.selectedSet = Number(button.dataset.setNumber);
      this.render();
      this.fields.list.scrollTop = 0;
    });
    this.fields.filters.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-score-filter]");
      if (!button || !FILTERS.includes(button.dataset.scoreFilter)) return;
      this.filter = button.dataset.scoreFilter;
      this.renderList();
    });
    this.fields.list.addEventListener("click", (event) => {
      const button = event.target.closest("button[data-rally-id]");
      if (!button) return;
      const id = button.dataset.rallyId;
      if (this.expanded.has(id)) this.expanded.delete(id); else this.expanded.add(id);
      this.renderList();
      this.fields.list.querySelector(`[data-rally-id="${CSS.escape(id)}"]`)?.focus({ preventScroll: true });
    });
  }

  open(record) {
    this.record = record;
    const available = record.sets.map((entry) => entry.setNumber);
    this.selectedSet = available.includes(record.currentSetNumber)
      ? record.currentSetNumber : available.at(-1) ?? null;
    this.filter = "ALL";
    this.expanded.clear();
    this.root.hidden = false;
    this.render();
    this.fields.list.scrollTop = 0;
    this.root.querySelector("[data-record-action=back]").focus({ preventScroll: true });
  }

  close() { this.root.hidden = true; }

  render() {
    if (!this.record) return;
    const record = this.record;
    const statusLabels = { PAUSED: "比賽暫停", RALLY_RUNNING: "比賽進行中",
      RALLY_ENDED: "局內等待", BETWEEN_SETS: "局間等待", ABORTED: "比賽中止" };
    this.fields.teams.textContent = `${record.teamNames.HOME}　${record.setsWon.HOME}：${record.setsWon.AWAY}　${record.teamNames.AWAY}`;
    this.fields.status.textContent = record.winner
      ? `比賽結束・${record.winnerName}獲勝`
      : `${statusLabels[record.status] ?? "比賽尚未開始"}・第 ${record.currentSetNumber} 局`;
    this.fields.sets.replaceChildren(...record.sets.map((set) => {
      const line = document.createElement("p");
      line.textContent = `第 ${set.setNumber} 局　${set.score.HOME}：${set.score.AWAY}${set.ended ? `・${record.teamNames[set.winner]}勝` : "・進行中"}`;
      return line;
    }));
    this.fields["set-tabs"].replaceChildren(...record.sets.map((set) => {
      const button = document.createElement("button");
      button.type = "button"; button.dataset.setNumber = String(set.setNumber);
      button.textContent = `第 ${set.setNumber} 局`;
      button.classList.toggle("is-selected", set.setNumber === this.selectedSet);
      return button;
    }));
    this.renderList();
  }

  renderList() {
    if (!this.record) return;
    for (const button of this.fields.filters.querySelectorAll("button[data-score-filter]")) {
      button.classList.toggle("is-selected", button.dataset.scoreFilter === this.filter);
    }
    const set = this.record.sets.find((entry) => entry.setNumber === this.selectedSet);
    const timeline = (set?.timeline ?? []).filter((item) => this.filter === "ALL"
      ? true : item.kind === "RALLY" && item.record.scoringTeam === this.filter);
    if (!timeline.length) {
      const empty = document.createElement("p");
      empty.className = "formal-match-record__empty";
      empty.textContent = "沒有符合篩選條件的紀錄";
      this.fields.list.replaceChildren(empty);
      return;
    }
    this.fields.list.replaceChildren(...timeline.map((item) => item.kind === "SYSTEM"
      ? this.createSystemEntry(item.record) : this.createRallyEntry(item.record)));
  }

  createSystemEntry(record) {
    const item = document.createElement("article");
    item.className = "formal-match-record__system";
    item.textContent = record.text;
    return item;
  }

  createRallyEntry(record) {
    const item = document.createElement("article");
    item.className = "formal-match-record__rally";
    const button = document.createElement("button");
    button.type = "button"; button.dataset.rallyId = record.id;
    const expanded = this.expanded.has(record.id);
    button.setAttribute("aria-expanded", String(expanded));
    const heading = document.createElement("span");
    heading.className = "formal-match-record__rally-heading";
    heading.textContent = `${record.scoreAfter.HOME}：${record.scoreAfter.AWAY}　${record.scoringTeamName}`;
    const summary = document.createElement("span");
    summary.className = "formal-match-record__summary";
    const repeatedPrefix = `${record.scoringTeamName} 得分，`;
    summary.textContent = record.summary.startsWith(repeatedPrefix)
      ? record.summary.slice(repeatedPrefix.length) : record.summary;
    const icon = document.createElement("span");
    icon.className = "formal-match-record__toggle"; icon.textContent = expanded ? "−" : "+";
    button.append(heading, summary, icon);
    item.append(button);
    if (expanded) {
      const list = document.createElement("ol");
      list.className = "formal-match-record__full";
      list.append(...record.fullCommentary.map((text) => {
        const line = document.createElement("li"); line.textContent = text; return line;
      }));
      item.append(list);
    }
    return item;
  }
}
