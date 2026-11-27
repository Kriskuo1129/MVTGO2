import { COMMENTARY_MODES } from "./commentary-store.js";
import { COMMENTARY_ATTACK_LABELS, COMMENTARY_SERVE_LABELS, COMMENTARY_TEMPLATES,
  selectCommentaryTemplate } from "./commentary-templates.js";

const opposite = (team) => team === "HOME" ? "AWAY" : "HOME";

export class CommentaryAdapter {
  constructor({ store, seed = 0, teamNames = { HOME: "HOME", AWAY: "AWAY" } }) {
    this.store = store;
    this.seed = seed;
    this.teamNames = teamNames;
    this.processedMatchEvents = 0;
    this.rallyNumber = null;
    this.processedRallyEvents = 0;
    this.rallyState = {};
  }

  player(snapshot, playerId) {
    return [...(snapshot.roster?.homePlayers ?? []), ...(snapshot.roster?.awayPlayers ?? [])]
      .find((entry) => entry.playerId === playerId) ?? null;
  }

  playerName(snapshot, playerId) { return this.player(snapshot, playerId)?.name ?? "球員"; }
  attackLabel(type) { return COMMENTARY_ATTACK_LABELS[type] ?? "進攻"; }
  key(context, eventIndex, event) {
    return `${this.seed}:${context.rallyNumber}:${eventIndex}:${event.type}:${event.time ?? "-"}`;
  }

  appendFull(context, eventIndex, event, text, extra = {}) {
    return this.store.append(COMMENTARY_MODES.FULL, { id: `r${context.rallyNumber}:e${eventIndex}`,
      setNumber: context.currentSetNumber, rallyNumber: context.rallyNumber,
      simulationTime: event.time, eventType: event.type, team: event.team,
      playerId: event.playerId, text, ...extra });
  }

  consumeRallyEvents(snapshot) {
    if (!snapshot.rally) return;
    if (this.rallyNumber !== snapshot.rallyNumber) {
      this.rallyNumber = snapshot.rallyNumber;
      this.processedRallyEvents = 0;
      this.rallyState = { receiveKindByTeam: {}, serveTypes: {}, selectedAttacks: {} };
    }
    const events = snapshot.rally.events ?? [];
    for (let index = this.processedRallyEvents; index < events.length; index += 1) {
      const event = events[index];
      const key = this.key(snapshot, index, event);
      if (event.type === "SERVE_PREPARED") this.rallyState.serveTypes[event.playerId] = event.serveType;
      if (event.type === "RECEIVE_PHASE_STARTED") {
        this.rallyState.receiveKindByTeam[event.team] = event.incomingKind;
      }
      if (event.type === "ATTACK_SELECTED") this.rallyState.selectedAttacks[event.playerId] = event;
      if (event.type === "SERVE_CONTACT") {
        const name = this.playerName(snapshot, event.playerId);
        const serve = COMMENTARY_SERVE_LABELS[this.rallyState.serveTypes[event.playerId]] ?? "發球";
        this.appendFull(snapshot, index, event,
          selectCommentaryTemplate(COMMENTARY_TEMPLATES.serve, key, { name, serve }));
      } else if (event.type === "RECEIVE_RESULT") {
        const name = this.playerName(snapshot, event.playerId);
        const source = this.rallyState.receiveKindByTeam[event.team] === "SERVE" ? "發球" : "來球";
        const templates = event.result === "MISS" ? COMMENTARY_TEMPLATES.receiveMiss
          : event.result === "ERROR" ? COMMENTARY_TEMPLATES.receiveError
          : event.quality === "PERFECT" ? COMMENTARY_TEMPLATES.receivePerfect
            : event.quality === "BAD" ? COMMENTARY_TEMPLATES.receiveBad
              : COMMENTARY_TEMPLATES.receiveNormal;
        this.appendFull(snapshot, index, event,
          selectCommentaryTemplate(templates, key, { name, source }));
      } else if (event.type === "ATTACK_SELECTED") {
        const name = this.playerName(snapshot, event.setterPlayerId);
        const attack = this.attackLabel(event.attackType);
        this.appendFull(snapshot, index, event,
          selectCommentaryTemplate(COMMENTARY_TEMPLATES.set, key, { name, attack }),
          { playerId: event.setterPlayerId });
      } else if (event.type === "ATTACK_STARTED") {
        const selected = this.rallyState.selectedAttacks[event.playerId];
        const attack = this.attackLabel(selected?.attackType ?? event.resolution?.attackType);
        const name = this.playerName(snapshot, event.playerId);
        this.appendFull(snapshot, index, event,
          selectCommentaryTemplate(COMMENTARY_TEMPLATES.attack, key, { name, attack }));
      } else if (event.type === "BLOCK_RESULT") {
        const name = this.playerName(snapshot, event.playerId);
        const templates = event.result === "STUFF_BLOCK"
          ? COMMENTARY_TEMPLATES.blockStuff : COMMENTARY_TEMPLATES.blockTouch;
        this.appendFull(snapshot, index, event,
          selectCommentaryTemplate(templates, key, { name }));
      }
    }
    this.processedRallyEvents = events.length;
  }

  createRallySummary(snapshot, matchEvent) {
    const record = snapshot.rallyResults.find((entry) => entry.rallyNumber === matchEvent.rallyNumber);
    const events = record?.events ?? [];
    const last = (type, predicate = () => true) => [...events].reverse()
      .find((event) => event.type === type && predicate(event));
    const scoring = matchEvent.scoringTeam;
    const reason = matchEvent.reason;
    const serve = last("SERVE_CONTACT") ?? last("SERVE_PREPARED");
    const receive = last("RECEIVE_RESULT");
    const attack = last("ATTACK_STARTED");
    const selected = attack && [...events].reverse().find((event) => event.type === "ATTACK_SELECTED"
      && event.playerId === attack.playerId && event.time <= attack.time);
    const block = last("BLOCK_RESULT", (event) => event.result === "STUFF_BLOCK");
    let text;
    if (reason === "SERVE_NET") text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, serve?.playerId)}發球掛網。`;
    else if (reason === "SERVE_OUT" || reason === "SERVE_TOSS_MISSED") {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, serve?.playerId)}發球失誤。`;
    } else if (reason === "ATTACK_NET") {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, attack?.playerId)}攻擊掛網。`;
    } else if (reason === "BALL_OUT" && attack) {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, attack.playerId)}攻擊出界。`;
    } else if (receive?.result === "MISS") {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, receive.playerId)}未能接到來球。`;
    } else if (reason === "RECEIVE_ERROR_LANDED" || receive?.result === "ERROR") {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, receive?.playerId)}接球失誤。`;
    } else if (block && block.team === scoring) {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, block.playerId)}攔網成功。`;
    } else if (reason === "BALL_LANDED" && attack?.team === scoring) {
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, attack.playerId)}${this.attackLabel(selected?.attackType ?? attack.resolution?.attackType)}成功。`;
    } else if (reason === "SET_MISSED") {
      const miss = last("SET_MISSED");
      text = `${this.teamNames[scoring]} 得分，${this.playerName(snapshot, miss?.playerId)}未能完成舉球。`;
    } else text = `${this.teamNames[scoring]} 得分，對方未能完成這次攻防。`;
    return { record, text };
  }

  consumeMatchEvents(snapshot) {
    const events = snapshot.events ?? [];
    for (let index = this.processedMatchEvents; index < events.length; index += 1) {
      const event = events[index];
      if (event.type === "RALLY_SETTLED") {
        const { text } = this.createRallySummary(snapshot, event);
        const base = { id: `r${event.rallyNumber}:score`, setNumber: event.setNumber,
          rallyNumber: event.rallyNumber, eventType: event.type, team: event.scoringTeam,
          score: event.score, text };
        this.store.append(COMMENTARY_MODES.SUMMARY, base);
        this.store.append(COMMENTARY_MODES.FULL, base);
      } else if (event.type === "SUBSTITUTION") {
        const outName = this.playerName(snapshot, event.playerOutId);
        const inName = this.playerName(snapshot, event.playerInId);
        const entry = { id: `m${index}:sub`, setNumber: event.setNumber,
          rallyNumber: event.rallyNumber, eventType: event.type, team: event.team,
          playerId: event.playerInId, text: `${this.teamNames[event.team]}換人：${inName}上場，換下${outName}。` };
        this.store.append(COMMENTARY_MODES.FULL, entry);
        this.store.append(COMMENTARY_MODES.SUMMARY, entry);
      } else if (event.type === "SET_ENDED") {
        const entry = { id: `m${index}:set`, setNumber: event.setNumber,
          rallyNumber: snapshot.rallyNumber, eventType: event.type, team: event.winner,
          score: event.score, text: `第 ${event.setNumber} 局結束，${this.teamNames[event.winner]}以 ${event.score.HOME}：${event.score.AWAY} 拿下此局。` };
        this.store.append(COMMENTARY_MODES.FULL, entry);
        this.store.append(COMMENTARY_MODES.SUMMARY, entry);
      } else if (event.type === "MATCH_ENDED") {
        const entry = { id: `m${index}:match`, setNumber: snapshot.currentSetNumber,
          rallyNumber: event.rallyCount, eventType: event.type, team: event.winner,
          text: `比賽結束，${this.teamNames[event.winner]}以 ${event.setsWon.HOME}：${event.setsWon.AWAY} 獲勝。` };
        this.store.append(COMMENTARY_MODES.FULL, entry);
        this.store.append(COMMENTARY_MODES.SUMMARY, entry);
      }
    }
    this.processedMatchEvents = events.length;
  }

  sync(snapshot) { this.consumeRallyEvents(snapshot); this.consumeMatchEvents(snapshot); }
}

export { COMMENTARY_MODES };
