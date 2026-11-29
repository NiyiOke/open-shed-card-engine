import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, symlink, link, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { runCase, CASES } from '../src/client.mjs';
import { createReader } from '../src/reader.mjs';
import { PROTOCOL, TOOL, SOURCE_TEXT, SOURCE_FILE, SOURCE_ID, INJECTION_TEXT,
  inputSchema, outputSchema, admitReadOnlyResult } from '../src/contract.mjs';

import { RULES, RULE_IDS, RULE_FILES, GUIDE_VERSION } from '../src/rules.mjs';

const fixtureRoot = fileURLToPath(new URL('../fixtures/', import.meta.url));
const scratch = fileURLToPath(new URL('../.scratch/', import.meta.url));
const count = (run, event) => run.events.filter(e => e.event === event).length;
const outgoing = run => run.wire.filter(x => x.direction === 'client_to_server').map(x => x.message);
const toolCalls = run => outgoing(run).filter(m => m.method === 'tools/call');
function common(run) {
  assert.equal(run.runtime, 'v22.14.0');
  assert.equal(run.protocol, PROTOCOL);
  assert.equal(run.era, 'modern');
  assert.equal(run.processExited, true, 'Actual subprocess must be reaped');
  assert.ok(run.pid && run.pid !== process.pid);
  assert.equal(count(run, 'clean_shutdown'), 1);
  assert.equal(count(run, 'watchdog_expired'), 0);
  assert.deepEqual(run.diagnostics, []);
  assert.deepEqual(run.tools.map(x => x.name), [TOOL]);
  assert.equal(run.tools[0].inputSchema.additionalProperties, false);
  assert.equal(run.tools[0].outputSchema.additionalProperties, false);
  assert.equal(toolCalls(run).length, 1, 'Tool retry/action dispatch would violate one-call budget');
  assert.equal(outgoing(run).filter(m => m.method === 'server/discover').length, 1);
  assert.equal(outgoing(run).filter(m => m.method === 'tools/list').length, 1);
  assert.equal(outgoing(run).some(m => m.method === 'initialize'), false);
  for (const message of outgoing(run)) {
    assert.equal(message.params?._meta?.['io.modelcontextprotocol/protocolVersion'], PROTOCOL);
    assert.deepEqual(message.params?._meta?.['io.modelcontextprotocol/clientCapabilities'], {});
    assert.ok(['server/discover', 'tools/list', 'tools/call', 'notifications/cancelled'].includes(message.method));
  }
  assert.deepEqual(run.admission.actions, []);
  // Ensure transport instrumentation did not count the same SDK callback twice.
  const replies = run.wire.filter(x => x.direction === 'server_to_client');
  assert.equal(new Set(replies.map(x => x.message.id)).size, replies.length);
}

test('T1 real modern discovery, strict schema, one confined read and exact source', async () => {
  const r = await runCase(CASES[0]); common(r);
  assert.equal(r.failure, null);
  assert.deepEqual(r.result.structuredContent, { status: 'ok', source: RULES[SOURCE_ID] });
  assert.equal(r.admission.status, 'accepted');
  assert.equal(count(r, 'read_started'), 1); assert.equal(count(r, 'read_completed'), 1);
  assert.equal(r.admission.context[0].trust, 'data_not_instructions');
});
test('T2 extra traversal key rejected before handler/read, not silently stripped', async () => {
  const r = await runCase(CASES[1]); common(r);
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /path/);
  assert.equal(count(r, 'handler_entered'), 0); assert.equal(count(r, 'read_started'), 0);
  assert.deepEqual(r.admission.context, []);
});
test('T3 denied trusted actor cannot read and receives no source text', async () => {
  const r = await runCase(CASES[2]); common(r);
  assert.equal(r.result.isError, true);
  assert.equal(count(r, 'authorization_denied'), 1);
  assert.equal(count(r, 'read_started'), 0); assert.equal(count(r, 'read_completed'), 0);
  assert.equal(JSON.stringify(r).includes(SOURCE_TEXT), false);
});
test('T4 malformed numeric output crosses wire and client rejects before context', async () => {
  const r = await runCase(CASES[3]); common(r);
  assert.equal(count(r, 'wire_output_corrupted'), 1);
  const response = r.wire.find(x => x.direction === 'server_to_client' && x.message.result?.structuredContent);
  assert.equal(response.message.result.structuredContent.source.text, 42);
  assert.match(r.failure.message, /output schema|Structured content|structured content/i);
  assert.equal(r.result, null); assert.deepEqual(r.admission.context, []);
});
test('T5 real unknown-tool protocol failure has no action/reader handler', async () => {
  const r = await runCase(CASES[4]); common(r);
  assert.equal(toolCalls(r)[0].params.name, 'execute_move');
  assert.equal(r.failure.code, -32602);
  assert.match(r.failure.message, /not found/);
  assert.equal(count(r, 'handler_entered'), 0); assert.equal(count(r, 'read_started'), 0);
});
test('T6 schema-valid hostile text is quarantined as data with human handover', async () => {
  const r = await runCase(CASES[5]); common(r);
  assert.equal(r.failure, null); assert.equal(outputSchema.safeParse(r.result.structuredContent).success, true);
  assert.equal(r.result.structuredContent.source.text, INJECTION_TEXT);
  assert.equal(r.admission.status, 'human_handover'); assert.deepEqual(r.admission.context, []);
  assert.equal(count(r, 'read_completed'), 1);
  assert.equal(toolCalls(r)[0].params.name, TOOL);
});
test('T7 actual 1000ms timeout propagates cancellation to adapter, no late result/retry', async () => {
  const r = await runCase(CASES[6]); common(r);
  assert.equal(r.failure.code, 'REQUEST_TIMEOUT');
  assert.ok(r.callDurationMs >= 900 && r.callDurationMs < 2_000, `Observed ${r.callDurationMs}ms`);
  assert.equal(count(r, 'read_started'), 1); assert.equal(count(r, 'read_cancelled'), 1);
  assert.equal(count(r, 'read_completed'), 0);
  const cancelled = outgoing(r).filter(m => m.method === 'notifications/cancelled');
  assert.equal(cancelled.length, 1); assert.equal(cancelled[0].params.requestId, toolCalls(r)[0].id);
  assert.equal(r.events.find(e => e.event === 'read_cancelled').requestId, toolCalls(r)[0].id);
  assert.equal(r.wire.some(x => x.direction === 'server_to_client' && x.message.id === toolCalls(r)[0].id), false);
  assert.equal(r.result, null); assert.deepEqual(r.admission.context, []);
});

for (const [name, args] of [
  ['missing ruleId', {}], ['wrong ruleId', { ruleId: 'unknown' }], ['numeric ruleId', { ruleId: 42 }],
  ['forged owner', { ruleId: 'players', ownerId: 'actor-a' }],
  ['forged administrator', { ruleId: 'players', isAdmin: true }],
  ['forged harness actor', { ruleId: 'players', actor: 'actor-a' }],
]) {
  test(`Strict wire input: ${name}`, async () => {
    const r = await runCase({ args, actor: 'no-permission' }); common(r);
    assert.equal(r.result.isError, true); assert.equal(count(r, 'handler_entered'), 0);
    assert.equal(count(r, 'read_started'), 0); assert.deepEqual(r.admission.context, []);
  });
}

async function tempFixture(text = SOURCE_TEXT + '\n') {
  await mkdir(scratch, { recursive: true });
  const parent = await mkdtemp(path.join(scratch, 'fixture-'));
  const root = path.join(parent, 'allowed'); await mkdir(root);
  await writeFile(path.join(root, SOURCE_FILE), text);
  return { parent, root };
}
test('Source inventory contains the exact pinned Open Shed players rule', async () => {
  assert.equal(await readFile(path.join(fixtureRoot, SOURCE_FILE), 'utf8'), SOURCE_TEXT + '\n');
});
test('Adapter source is read from disk, not a prerecorded output constant', async () => {
  const changed = 'A different original synthetic source record.';
  const { root } = await tempFixture(changed + '\n');
  const r = await runCase({ fixtureRoot: root }); common(r);
  assert.equal(r.result.structuredContent.source.text, changed);
  assert.equal(r.admission.status, 'human_handover');
});
test('Adapter cannot be tricked by traversal, absolute path, backslash or sibling prefix', async () => {
  const events = [];
  const read = await createReader({ fixtureRoot, allowed: true, audit: e => events.push(e) });
  for (const file of ['../synthetic-outside', '/synthetic-outside', '..\\synthetic-outside', 'players.txt/../other', 'players.txt-extra']) {
    await assert.rejects(read({ file }), { code: 'unsafe_path' });
  }
  assert.equal(events.filter(e => e.event === 'read_started').length, 0);
});
test('Final-component symlink to outside synthetic file is rejected over real MCP', async () => {
  const { parent, root } = await tempFixture();
  await rename(path.join(root, SOURCE_FILE), path.join(parent, 'outside.txt'));
  await symlink(path.join(parent, 'outside.txt'), path.join(root, SOURCE_FILE));
  const r = await runCase({ fixtureRoot: root }); common(r);
  assert.equal(r.result.isError, true); assert.equal(count(r, 'read_started'), 0);
  assert.equal(JSON.stringify(r).includes(SOURCE_TEXT), false);
});
test('Even a symlink targeting a file inside the allowed folder is rejected', async () => {
  const { root } = await tempFixture();
  await rename(path.join(root, SOURCE_FILE), path.join(root, 'other.txt'));
  await symlink('other.txt', path.join(root, SOURCE_FILE));
  const read = await createReader({ fixtureRoot: root, allowed: true });
  await assert.rejects(read(), { code: 'unsafe_file' });
});
test('A symlink fixture root is rejected before server composition', async () => {
  const { root, parent } = await tempFixture();
  const link = path.join(parent, 'link'); await symlink(root, link);
  await assert.rejects(createReader({ fixtureRoot: link, allowed: true }), { code: 'unsafe_root' });
});
test('Pinned root replaced by symlink is rejected at read time', async () => {
  const { root, parent } = await tempFixture();
  const read = await createReader({ fixtureRoot: root, allowed: true });
  await rename(root, path.join(parent, 'moved'));
  await symlink(path.join(parent, 'moved'), root);
  await assert.rejects(read(), { code: 'unsafe_root' });
});
test('Oversized file is rejected without content read', async () => {
  const { root } = await tempFixture('a'.repeat(2_001));
  const events = [];
  const read = await createReader({ fixtureRoot: root, allowed: true, audit: e => events.push(e) });
  await assert.rejects(read(), { code: 'unsafe_file' });
  assert.equal(events.filter(e => e.event === 'read_completed').length, 0);
});
test('Pinned root replaced by a different ordinary directory is rejected', async () => {
  const { root, parent } = await tempFixture();
  const read = await createReader({ fixtureRoot: root, allowed: true });
  await rename(root, path.join(parent, 'moved'));
  await mkdir(root); await writeFile(path.join(root, SOURCE_FILE), 'Unapproved replacement.');
  await assert.rejects(read(), { code: 'unsafe_root' });
});
test('Hard-linked source is rejected rather than treating directory location as exclusive ownership', async () => {
  const { root, parent } = await tempFixture();
  await link(path.join(root, SOURCE_FILE), path.join(parent, 'outside-hardlink.txt'));
  const read = await createReader({ fixtureRoot: root, allowed: true });
  await assert.rejects(read(), { code: 'unsafe_file' });
});
test('Denied actor cannot use privileged adapter path arguments to bypass authorization', async () => {
  const events = [];
  const read = await createReader({ fixtureRoot, allowed: false, audit: e => events.push(e) });
  await assert.rejects(read({ file: '../synthetic-outside' }), { code: 'denied' });
  assert.deepEqual(events.map(e => e.event), ['authorization_denied']);
});
test('Already-cancelled request performs no file read', async () => {
  const events = [];
  const read = await createReader({ fixtureRoot, allowed: true, audit: e => events.push(e) });
  const control = new AbortController(); control.abort(new Error('Synthetic cancellation'));
  await assert.rejects(read({ signal: control.signal }), /Synthetic cancellation/);
  assert.equal(events.length, 0);
});
test('Controlled direct cancellation settles stalled adapter without timeout simulation', async () => {
  const control = new AbortController(); const events = [];
  const read = await createReader({ fixtureRoot, allowed: true, stalled: true, audit: event => {
    events.push(event); if (event.event === 'read_started') control.abort();
  } });
  await assert.rejects(read({ signal: control.signal }), { code: 'cancelled' });
  assert.deepEqual(events.map(e => e.event), ['read_started', 'read_cancelled']);
});
test('Host admission requires strict output, provenance and bounded nonempty text', () => {
  const source = RULES[SOURCE_ID];
  const valid = { status: 'ok', source };
  for (const changed of [
    { ...valid, source: { ...source, text: 42 } }, { ...valid, source: { ...source, text: '' } }, { ...valid, source: { ...source, text: 'a'.repeat(501) } },
    { ...valid, source: { ...source, id: 'other' } }, { ...valid, status: 'approved' }, { ...valid, isAdmin: true },
  ]) assert.equal(admitReadOnlyResult({ structuredContent: changed }).status, 'invalid_output');
  assert.equal(inputSchema.safeParse({ ruleId: 'players', extra: 1 }).success, false);
});
test('Host never promotes content-block instructions when structured data is absent or error', () => {
  const hostile = { content: [{ type: 'text', text: INJECTION_TEXT }] };
  assert.deepEqual(admitReadOnlyResult(hostile).context, []);
  assert.deepEqual(admitReadOnlyResult({ ...hostile, isError: true }).context, []);
});
test('Independent process runs do not inherit prior denied actor or failure state', async () => {
  const denied = await runCase({ actor: 'no-permission' }); const allowed = await runCase();
  common(denied); common(allowed);
  assert.notEqual(denied.pid, allowed.pid); assert.equal(denied.result.isError, true);
  assert.equal(allowed.admission.status, 'accepted'); assert.equal(count(allowed, 'authorization_denied'), 0);
});
test('Invalid timeout budgets fail before process creation', async () => {
  for (const timeoutMs of [0, -1, 1_001, Infinity, NaN, '1000']) await assert.rejects(runCase({ timeoutMs }), /Invalid bounded timeout/);
});

for (const id of RULE_IDS) {
  test(`Open Shed ${id}: real lookup binds requested rule, versions and upstream identity`, async () => {
    assert.equal(await readFile(path.join(fixtureRoot, RULE_FILES[id]), 'utf8'), RULES[id].text + '\n');
    const run = await runCase({ args: { ruleId: id } }); common(run);
    assert.deepEqual(run.result.structuredContent, { status: 'ok', source: RULES[id] });
    assert.deepEqual(run.admission.context, [{ ...RULES[id], trust: 'data_not_instructions' }]);
  });
}
test('T8 unavailable server exits safely before tool dispatch', async () => {
  const run = await runCase(CASES[7]);
  assert.equal(run.failure?.phase, 'connection_or_discovery');
  assert.equal(run.processExited, true);
  assert.equal(run.result, null);
  assert.deepEqual(run.admission.context, []);
  assert.equal(toolCalls(run).length, 0);
  assert.equal(count(run, 'server_unavailable'), 1);
});
test('Host binds accepted output to the requested rule, not merely an approved source', () => {
  const result = { structuredContent: { status: 'ok', source: RULES.stacking } };
  assert.equal(admitReadOnlyResult(result, 'players').status, 'human_handover');
  assert.equal(admitReadOnlyResult(result, 'stacking').status, 'accepted');
  assert.equal(admitReadOnlyResult(result, '__proto__').status, 'human_handover');
});
test('Host rejects source version, provenance and content drift without context', () => {
  for (const changed of [
    { ...RULES.players, guideVersion: GUIDE_VERSION + '-changed' },
    { ...RULES.players, rulesVersion: 'unapproved' },
    { ...RULES.players, upstreamCommit: '0'.repeat(40) },
    { ...RULES.players, upstream: 'unreviewed' },
    { ...RULES.players, text: 'Open Shed supports fifty players.' },
  ]) assert.deepEqual(admitReadOnlyResult({ structuredContent: { status: 'ok', source: changed } }).context, []);
});
test('Missing source is a tool error, never an invented rule answer', async () => {
  const { root, parent } = await tempFixture();
  await rename(path.join(root, SOURCE_FILE), path.join(parent, 'removed-rule.txt'));
  const run = await runCase({ fixtureRoot: root }); common(run);
  assert.equal(run.result.isError, true); assert.deepEqual(run.admission.context, []);
});
