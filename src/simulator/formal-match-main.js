import { FormalMatchSession, FORMAL_MATCH_STATES } from "./formal-match-session.js";
import { FormalMatchRenderer } from "./formal-match-renderer.js";
import { createFormalMatchTestTeams } from "./formal-match-test-data.js";
import { createMatchSeedSource } from "./match-seed.js";
import { FORMAL_MATCH_VISUALS } from "./config/formal-match-renderer-config.js";
import { createPlayerAvatarElement } from "../display/player-avatar.js";
import { createPlayerAbilitiesElement } from "../match/lineup-ui.js";
import { CommentaryAdapter, COMMENTARY_MODES } from "./commentary-adapter.js";
import { CommentaryStore } from "./commentary-store.js";

const JOBS = Object.freeze(["S", "OH1", "OH2", "OP", "MB1", "MB2"]);
const BOUNDARY_STATES = Object.freeze([FORMAL_MATCH_STATES.RALLY_ENDED,
  FORMAL_MATCH_STATES.BETWEEN_SETS]);

export function resolveFormalTeamNames(teams) {
  return Object.freeze(Object.fromEntries(["HOME", "AWAY"].map((team) => [team,
    teams?.[team]?.name ?? teams?.[team]?.teamName ?? team])));
}

function cloneTeams(teams) {
  return Object.fromEntries(["HOME", "AWAY"].map((team) => [team, {
    ...(teams[team].name ? { name: teams[team].name } : {}),
    ...(teams[team].teamName ? { teamName: teams[team].teamName } : {}),
    players: teams[team].players.map((player) => ({ ...player, abilities: { ...player.abilities } })),
    starters: { ...teams[team].starters },
  }]));
}

export function createFormalMatchApp({ root, onExit, teams = createFormalMatchTestTeams(),
  seed = null, seedFactory } = {}) {
  if (!root || typeof onExit !== "function") throw new TypeError("正式比賽頁需要 root 與 onExit。 ");
  const renderer = new FormalMatchRenderer({ root });
  let teamNames = resolveFormalTeamNames(teams);
  const controls = {
    pause: root.querySelector("#formal-match-pause"),
    resume: root.querySelector("#formal-match-resume"),
    openSubstitution: root.querySelector("#formal-match-open-substitution"),
    substitutionBack: root.querySelector("#formal-match-sub-back"),
    substitute: root.querySelector("#formal-match-substitute"),
    exit: root.querySelector("#formal-match-exit"),
    exitConfirm: root.querySelector("#formal-match-exit-confirm-button"),
    exitCancel: root.querySelector("#formal-match-exit-cancel"),
    commentaryModes: root.querySelector("#formal-match-commentary-modes"),
  };
  const fields = Object.fromEntries(["team-home", "team-away", "sets-score", "score-home", "score-away",
    "message", "sub-remaining", "result", "sub-jobs", "current-player", "sub-list",
    "substitution-notice", "commentary-list"]
    .map((name) => [name, root.querySelector(`#formal-match-${name}`)]));
  const pauseOverlay = root.querySelector("#formal-match-pause-overlay");
  const pauseMenu = root.querySelector("#formal-match-pause-menu");
  const substitutionMenu = root.querySelector("#formal-match-substitution-menu");
  const exitConfirmMenu = root.querySelector("#formal-match-exit-confirm");
  let match = null;
  let frameId = null;
  let autoTimer = null;
  let lastTimestamp = null;
  let visible = false;
  let pauseRequested = false;
  let pauseMenuOpen = false;
  let selectedSubstitutionJob = "S";
  let selectedSubstituteId = null;
  let configuredTeams = cloneTeams(teams);
  let commentaryMode = COMMENTARY_MODES.SUMMARY;
  let commentaryStore = null;
  let commentaryAdapter = null;
  const seedSource = createMatchSeedSource({ fixedSeed: seed,
    ...(seedFactory ? { randomSeed: seedFactory } : {}) });
  const listeners = new AbortController();

  function stopFrame() {
    if (frameId !== null) cancelAnimationFrame(frameId);
    frameId = null;
    lastTimestamp = null;
  }

  function stopAutoTimer() {
    if (autoTimer !== null) clearTimeout(autoTimer);
    autoTimer = null;
  }

  function setPauseMenu(open, view = "MAIN") {
    pauseMenuOpen = open;
    pauseOverlay.hidden = !open;
    pauseMenu.hidden = !open || view !== "MAIN";
    substitutionMenu.hidden = !open || view !== "SUBSTITUTION";
    exitConfirmMenu.hidden = !open || view !== "EXIT_CONFIRM";
    root.classList.toggle("is-paused", open);
    if (open) ({ MAIN: controls.resume, SUBSTITUTION: fields["sub-jobs"]
      .querySelector("button"), EXIT_CONFIRM: controls.exitCancel })[view]?.focus({ preventScroll: true });
  }

  function createSubstitutionPlayerCard(player, { selectable = false, selected = false } = {}) {
    const element = document.createElement(selectable ? "button" : "article");
    if (selectable) element.type = "button";
    element.className = "formal-match-sub-player-card";
    if (selected) element.classList.add("is-selected");
    if (selectable) element.dataset.playerId = player.playerId;
    const identity = document.createElement("span");
    identity.className = "player-option__identity";
    identity.append(createPlayerAvatarElement(player, "player-avatar"));
    const text = document.createElement("span");
    const name = document.createElement("strong");
    name.textContent = player.name;
    const position = document.createElement("small");
    position.textContent = `原始位置 ${player.position}`;
    text.append(name, position);
    identity.append(text);
    element.append(identity, createPlayerAbilitiesElement(player));
    return element;
  }

  function renderSubstitution(snapshot) {
    const roster = snapshot.roster;
    if (!JOBS.includes(selectedSubstitutionJob)) selectedSubstitutionJob = "S";
    fields["sub-jobs"].replaceChildren(...JOBS.map((job) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "formal-match-sub-job";
      if (job === selectedSubstitutionJob) button.classList.add("is-selected");
      button.dataset.job = job;
      button.textContent = job;
      return button;
    }));
    const currentPlayer = roster.homePlayers.find((player) =>
      player.playerId === roster.active.HOME[selectedSubstitutionJob]);
    fields["current-player"].replaceChildren(createSubstitutionPlayerCard(currentPlayer));
    const eligibleIds = new Set(roster.eligibleSubstitutes[selectedSubstitutionJob] ?? []);
    if (!eligibleIds.has(selectedSubstituteId)) selectedSubstituteId = null;
    const eligiblePlayers = roster.homePlayers.filter((player) => eligibleIds.has(player.playerId));
    if (eligiblePlayers.length) {
      fields["sub-list"].replaceChildren(...eligiblePlayers.map((player) =>
        createSubstitutionPlayerCard(player, { selectable: true,
          selected: player.playerId === selectedSubstituteId })));
    } else {
      const empty = document.createElement("p");
      empty.className = "formal-match-sub-empty";
      empty.textContent = "目前沒有符合既有換人規則的可替換球員。";
      fields["sub-list"].replaceChildren(empty);
    }
    controls.substitute.disabled = !snapshot.operations.canSubstitute || !selectedSubstituteId
      || !eligibleIds.has(selectedSubstituteId);
    const used = snapshot.roster.substitutionCount.HOME;
    fields["sub-remaining"].textContent = String(Math.max(0, 6 - used));
  }

  function renderCommentary() {
    if (!commentaryStore) return;
    const records = commentaryStore.getLatest(commentaryMode, 3);
    const visibleRecords = records.length ? records : [{ text: commentaryMode === COMMENTARY_MODES.SUMMARY
      ? "等待本球結束後更新得分摘要。" : "等待比賽事件。", score: null }];
    fields["commentary-list"].replaceChildren(...visibleRecords.map((record, index) => {
      const item = document.createElement("li");
      if (index === visibleRecords.length - 1) item.classList.add("is-latest");
      const score = document.createElement("span");
      score.className = "formal-match-commentary__score";
      score.textContent = record.score ? `${record.score.HOME}:${record.score.AWAY}` : "—";
      const text = document.createElement("span");
      text.textContent = record.text;
      item.append(score, text);
      return item;
    }));
    for (const button of controls.commentaryModes.querySelectorAll("button[data-commentary-mode]")) {
      button.classList.toggle("is-selected", button.dataset.commentaryMode === commentaryMode);
      button.setAttribute("aria-pressed", String(button.dataset.commentaryMode === commentaryMode));
    }
  }

  function renderMatch() {
    if (!match) return;
    const snapshot = match.getSnapshot();
    fields["team-home"].textContent = teamNames.HOME;
    fields["team-away"].textContent = teamNames.AWAY;
    fields["sets-score"].textContent = `${snapshot.setsWon.HOME}:${snapshot.setsWon.AWAY}`;
    fields["score-home"].textContent = String(snapshot.setScores.HOME);
    fields["score-away"].textContent = String(snapshot.setScores.AWAY);
    commentaryAdapter?.sync(snapshot);
    renderCommentary();
    if (snapshot.rally) renderer.render(snapshot.rally, snapshot.rallyNumber);
    const ended = [FORMAL_MATCH_STATES.MATCH_ENDED, FORMAL_MATCH_STATES.ABORTED].includes(snapshot.status);
    controls.pause.disabled = ended || snapshot.status === FORMAL_MATCH_STATES.NOT_STARTED
      || pauseRequested || snapshot.status === FORMAL_MATCH_STATES.PAUSED;
    controls.pause.textContent = pauseRequested ? "等待暫停…" : "暫停";
    renderSubstitution(snapshot);
    if (snapshot.matchResult) {
      fields.result.hidden = false;
      fields.result.textContent = `勝方 ${teamNames[snapshot.matchResult.winner] ?? snapshot.matchResult.winner}｜局數 ${snapshot.matchResult.setsWon.HOME}：${snapshot.matchResult.setsWon.AWAY}｜${snapshot.matchResult.sets.map((set) => `${set.score.HOME}:${set.score.AWAY}`).join("、")}｜共 ${snapshot.matchResult.rallyCount} 球`;
    } else if (snapshot.fault) {
      fields.result.hidden = false;
      fields.result.textContent = `比賽中止：${snapshot.fault.code}｜${snapshot.fault.message}`;
    } else fields.result.hidden = true;
  }

  function enterPauseAtBoundary() {
    if (!match || pauseMenuOpen) return;
    const snapshot = match.getSnapshot();
    if (!BOUNDARY_STATES.includes(snapshot.status)) return;
    stopAutoTimer();
    match.pause("HOME");
    pauseRequested = false;
    fields["substitution-notice"].textContent = "";
    setPauseMenu(true);
    renderMatch();
  }

  function scheduleAuto() {
    stopAutoTimer();
    if (!match || pauseRequested || pauseMenuOpen) return;
    const status = match.getSnapshot().status;
    if (!BOUNDARY_STATES.includes(status)) return;
    autoTimer = setTimeout(() => {
      autoTimer = null;
      if (!pauseRequested && !pauseMenuOpen) startNextRally();
    }, FORMAL_MATCH_VISUALS.rallyResultHoldMs);
  }

  function tick(timestamp) {
    frameId = null;
    if (!visible || !match || match.getSnapshot().status !== FORMAL_MATCH_STATES.RALLY_RUNNING) return;
    if (lastTimestamp === null) lastTimestamp = timestamp;
    const delta = Math.min(0.1, Math.max(0, (timestamp - lastTimestamp) / 1000));
    lastTimestamp = timestamp;
    match.advance(delta);
    renderMatch();
    const status = match.getSnapshot().status;
    if (status === FORMAL_MATCH_STATES.RALLY_RUNNING) frameId = requestAnimationFrame(tick);
    else if (status === FORMAL_MATCH_STATES.MATCH_ENDED || status === FORMAL_MATCH_STATES.ABORTED) {
      pauseRequested = false;
      setPauseMenu(false);
      renderMatch();
    } else if (pauseRequested) enterPauseAtBoundary();
    else scheduleAuto();
  }

  function runCurrentRally() {
    stopFrame();
    lastTimestamp = null;
    frameId = requestAnimationFrame(tick);
  }

  function startMatch() {
    stopFrame(); stopAutoTimer();
    pauseRequested = false;
    setPauseMenu(false);
    match = createSession();
    match.start();
    commentaryMode = COMMENTARY_MODES.SUMMARY;
    commentaryStore = new CommentaryStore();
    commentaryAdapter = new CommentaryAdapter({ store: commentaryStore,
      seed: match.getSnapshot().seed, teamNames });
    renderer.resetRally(match.getSnapshot().rallyNumber);
    renderMatch();
    runCurrentRally();
  }

  function createSession() {
    const matchSeed = seedSource.next();
    console.info(`[FormalMatch] seed=${matchSeed}`);
    return new FormalMatchSession({ teams: cloneTeams(configuredTeams), seed: matchSeed });
  }

  function startNextRally() {
    if (!match || pauseRequested || pauseMenuOpen) return;
    const status = match.getSnapshot().status;
    if (!BOUNDARY_STATES.includes(status)) return;
    match.advance(0);
    renderer.resetRally(match.getSnapshot().rallyNumber);
    renderMatch();
    runCurrentRally();
  }

  function reportError(error) {
    fields["substitution-notice"].textContent = error instanceof Error ? error.message : String(error);
    renderMatch();
  }

  function requestPause() {
    if (!match || pauseRequested || pauseMenuOpen) return;
    const status = match.getSnapshot().status;
    if (status === FORMAL_MATCH_STATES.RALLY_RUNNING) {
      pauseRequested = true;
      controls.pause.disabled = true;
      controls.pause.textContent = "等待暫停…";
      return;
    }
    if (BOUNDARY_STATES.includes(status)) {
      pauseRequested = true;
      stopAutoTimer();
      enterPauseAtBoundary();
    }
  }

  controls.pause.addEventListener("click", requestPause, { signal: listeners.signal });
  controls.commentaryModes.addEventListener("click", (event) => {
    const button = event.target.closest("button[data-commentary-mode]");
    if (!button || !Object.hasOwn(COMMENTARY_MODES, button.dataset.commentaryMode)) return;
    commentaryMode = button.dataset.commentaryMode;
    renderCommentary();
  }, { signal: listeners.signal });
  controls.resume.addEventListener("click", () => {
    if (!match || match.getSnapshot().status !== FORMAL_MATCH_STATES.PAUSED) return;
    match.resume();
    pauseRequested = false;
    setPauseMenu(false);
    renderMatch();
    scheduleAuto();
  }, { signal: listeners.signal });
  controls.openSubstitution.addEventListener("click", () => {
    fields["substitution-notice"].textContent = "";
    selectedSubstituteId = null;
    renderSubstitution(match.getSnapshot());
    setPauseMenu(true, "SUBSTITUTION");
  }, { signal: listeners.signal });
  controls.substitutionBack.addEventListener("click", () => setPauseMenu(true),
    { signal: listeners.signal });
  fields["sub-jobs"].addEventListener("click", (event) => {
    const button = event.target.closest("button[data-job]");
    if (!button || !JOBS.includes(button.dataset.job)) return;
    selectedSubstitutionJob = button.dataset.job;
    selectedSubstituteId = null;
    fields["substitution-notice"].textContent = "";
    renderSubstitution(match.getSnapshot());
  }, { signal: listeners.signal });
  fields["sub-list"].addEventListener("click", (event) => {
    const button = event.target.closest("button[data-player-id]");
    if (!button) return;
    selectedSubstituteId = button.dataset.playerId;
    fields["substitution-notice"].textContent = "";
    renderSubstitution(match.getSnapshot());
  }, { signal: listeners.signal });
  controls.substitute.addEventListener("click", () => {
    try {
      match.substitute({ team: "HOME", job: selectedSubstitutionJob,
        playerInId: selectedSubstituteId });
      selectedSubstituteId = null;
      fields["substitution-notice"].textContent = "換人完成；比賽仍維持暫停。";
      renderMatch();
    } catch (error) { reportError(error); }
  }, { signal: listeners.signal });
  controls.exit.addEventListener("click", () => setPauseMenu(true, "EXIT_CONFIRM"),
    { signal: listeners.signal });
  controls.exitCancel.addEventListener("click", () => setPauseMenu(true),
    { signal: listeners.signal });
  controls.exitConfirm.addEventListener("click", () => { hide(); onExit(); },
    { signal: listeners.signal });

  function show() {
    visible = true;
    root.hidden = false;
    startMatch();
    controls.pause.focus({ preventScroll: true });
  }

  function hide() {
    visible = false;
    pauseRequested = false;
    stopFrame(); stopAutoTimer();
    setPauseMenu(false);
    root.hidden = true;
  }

  function destroy() { hide(); listeners.abort(); renderer.destroy(); }
  function configureTeams(nextTeams) {
    configuredTeams = cloneTeams(nextTeams);
    teamNames = resolveFormalTeamNames(configuredTeams);
    match = null;
    renderer.clear();
  }
  return Object.freeze({ show, hide, destroy, restart: startMatch, configureTeams, requestPause,
    setCommentaryMode: (mode) => {
      if (!Object.hasOwn(COMMENTARY_MODES, mode)) throw new RangeError(`未知轉播模式：${mode}`);
      commentaryMode = mode; renderCommentary();
    },
    getCommentaryMode: () => commentaryMode,
    getCommentaryStore: () => commentaryStore,
    getConfiguredTeams: () => cloneTeams(configuredTeams), getSession: () => match });
}
