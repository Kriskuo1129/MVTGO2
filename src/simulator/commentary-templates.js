import { ATTACK_TYPE_LABELS } from "./attack-positions.js";

export const COMMENTARY_ATTACK_LABELS = ATTACK_TYPE_LABELS;
export const COMMENTARY_SERVE_LABELS = Object.freeze({
  STANDING: "一般發球", JUMP_FLOAT: "跳飄球", JUMP: "跳發",
});

export const COMMENTARY_TEMPLATES = Object.freeze({
  serve: Object.freeze([
    ({ name, serve }) => `${name}發出一記${serve}。`,
    ({ name, serve }) => `${name}以${serve}展開這一球。`,
  ]),
  receivePerfect: Object.freeze([
    ({ name, source }) => `${name}漂亮地接起${source}，一傳相當到位！`,
    ({ name, source }) => `${name}穩穩處理${source}，送出漂亮的一傳！`,
  ]),
  receiveNormal: Object.freeze([
    ({ name, source }) => `${name}穩定接起${source}。`,
    ({ name, source }) => `${name}成功處理${source}。`,
  ]),
  receiveBad: Object.freeze([
    ({ name, source }) => `${name}勉強接起${source}，一傳不太到位。`,
    ({ name, source }) => `${name}救起${source}，但一傳有所偏離。`,
  ]),
  receiveError: Object.freeze([
    ({ name }) => `${name}接球失誤，球噴了出去。`,
    ({ name }) => `${name}碰到球，但未能控制住來球。`,
  ]),
  receiveMiss: Object.freeze([
    ({ name, source }) => `${name}未能接到${source}。`,
    ({ name, source }) => `${name}來不及處理${source}。`,
  ]),
  set: Object.freeze([
    ({ name, attack }) => `${name}將球舉向${attack}。`,
    ({ name, attack }) => `${name}組織進攻，選擇${attack}。`,
  ]),
  attack: Object.freeze([
    ({ name, attack }) => `${name}從${attack}發動攻擊！`,
    ({ name, attack }) => `${name}${attack}出手！`,
  ]),
  blockStuff: Object.freeze([
    ({ name }) => `${name}完成漂亮的攔網，球被直接攔回！`,
    ({ name }) => `${name}攔網得手！`,
  ]),
  blockTouch: Object.freeze([
    ({ name }) => `${name}攔網碰到球，成功削弱攻勢。`,
    ({ name }) => `${name}觸球攔網，後排準備防守。`,
  ]),
});

export function selectCommentaryTemplate(templates, key, values) {
  if (!templates?.length) return "";
  let hash = 2166136261;
  for (const character of String(key)) {
    hash ^= character.charCodeAt(0);
    hash = Math.imul(hash, 16777619);
  }
  return templates[(hash >>> 0) % templates.length](values);
}
