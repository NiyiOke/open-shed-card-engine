import assert from 'node:assert/strict';
import { CASES, runCase } from './src/client.mjs';
import { UPSTREAM_COMMIT, RULES_VERSION, GUIDE_VERSION } from './src/rules.mjs';
const observed = [];
for (const config of CASES) {
  const run = await runCase(config);
  assert.equal(run.processExited, true);
  if (config.id === 'T8') {
    assert.equal(run.failure?.phase, 'connection_or_discovery');
    assert.equal(run.admission.context.length, 0);
  } else {
    assert.equal(run.failure?.phase, undefined);
    assert.deepEqual(run.tools.map(tool => tool.name), ['lookup_rule']);
  }
  observed.push(run);
}
console.log(JSON.stringify({ mode: 'actual_local_stdio_mcp', observedAt: new Date().toISOString(),
  upstreamCommit: UPSTREAM_COMMIT, rulesVersion: RULES_VERSION, guideVersion: GUIDE_VERSION,
  disclosure: 'Real local client/server processes; fault responses are controlled fixtures. No model, internet, credentials, real game move, CI or learner grade.',
  observations: observed }, null, 2));
