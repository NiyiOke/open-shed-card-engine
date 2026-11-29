// Public, concise teaching paraphrases copied from coach-lab/src/fixtures.mjs.
// The game engine remains authoritative. No live player state is accepted.
export const UPSTREAM_COMMIT = 'f20a5c15bfb2b1aa943f61f8b17bcbd27f185c40';
export const RULES_VERSION = 'merciless-baseline-v1';
export const GUIDE_VERSION = 'open-shed-rules-guide-v1';
export const RULES = Object.freeze(Object.fromEntries(Object.entries({
  players: { text: 'Open Shed supports two to six players.', upstream: 'lib/game/rules-guide.ts: facts' },
  turn: { text: 'A recommendation must use the playable card identifiers supplied by the deterministic game engine.', upstream: 'lib/game/projection.ts: legalActionsFor' },
  stacking: { text: 'A stacked Draw card must meet or exceed the last Draw card value, not the accumulated penalty total.', upstream: 'lib/game/rules-guide.ts: stacking' },
  scoring: { text: 'Round wins are enabled; the optional 1,000-point scoring method is disabled in the pinned guide.', upstream: 'lib/game/rules-guide.ts: scoringModes' },
}).map(([id, rule]) => [id, Object.freeze({ id, guideVersion: GUIDE_VERSION,
  rulesVersion: RULES_VERSION, ...rule, upstreamCommit: UPSTREAM_COMMIT })])));
export const RULE_IDS = Object.freeze(Object.keys(RULES));
export const RULE_FILES = Object.freeze(Object.fromEntries(RULE_IDS.map(id => [id, `${id}.txt`])));
