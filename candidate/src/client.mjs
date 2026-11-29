import { Client } from '@modelcontextprotocol/client';
import { StdioClientTransport } from '@modelcontextprotocol/client/stdio';
import { fileURLToPath } from 'node:url';
import { setTimeout as pause } from 'node:timers/promises';
import { PROTOCOL, TOOL, admitReadOnlyResult } from './contract.mjs';

const serverFile = fileURLToPath(new URL('./server.mjs', import.meta.url));
export async function runCase({ id = 'custom', actor = 'actor-a', fault = 'none',
  args = { ruleId: 'players' }, tool = TOOL, fixtureRoot, timeoutMs = 1_000 } = {}) {
  if (process.versions.node !== '22.14.0') throw new Error('Use Node 22.14.0.');
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 1_000) throw new Error('Invalid bounded timeout');
  const wire = [], events = [], diagnostics = [];
  const transport = new StdioClientTransport({
    command: process.execPath, args: [serverFile], stderr: 'pipe', maxBufferSize: 65_536,
    env: { OPEN_SHED_MCP_ACTOR: actor, OPEN_SHED_MCP_FAULT: fault, ...(fixtureRoot ? { OPEN_SHED_MCP_FIXTURE_ROOT: fixtureRoot } : {}) },
  });
  let stderr = '';
  transport.stderr.on('data', data => {
    stderr += data.toString();
    let newline;
    while ((newline = stderr.indexOf('\n')) !== -1) {
      const line = stderr.slice(0, newline); stderr = stderr.slice(newline + 1);
      try { events.push(JSON.parse(line)); } catch { diagnostics.push(line); }
    }
  });
  // Wrap transport callbacks, not tool handlers: every recorded frame crossed the SDK transport.
  let messageCallback;
  const observed = {
    start: () => transport.start(), close: () => transport.close(),
    send: async message => { wire.push({ direction: 'client_to_server', message: structuredClone(message) }); return transport.send(message); },
    get onclose() { return transport.onclose; }, set onclose(fn) { transport.onclose = fn; },
    get onerror() { return transport.onerror; }, set onerror(fn) { transport.onerror = fn; },
    get onmessage() { return messageCallback; },
    set onmessage(fn) {
      messageCallback = fn;
      transport.onmessage = message => {
        wire.push({ direction: 'server_to_client', message: structuredClone(message) });
        messageCallback?.(message);
      };
    },
  };
  const client = new Client({ name: 'open-shed-session-05-client', version: '1.0.0' }, {
    capabilities: {}, versionNegotiation: { mode: { pin: PROTOCOL }, probe: { maxRetries: 0, timeoutMs: 3_000 } },
    inputRequired: { autoFulfill: false }, enforceStrictCapabilities: true,
  });
  let result = null, failure = null, admission = { status: 'not_accepted', context: [], actions: [] };
  let pid = null, protocol, era, tools = [], callDurationMs = null;
  try {
    await client.connect(observed, { timeout: 3_000 });
    pid = transport.pid;
    protocol = client.getNegotiatedProtocolVersion();
    era = client.getProtocolEra();
    const discovered = await client.listTools(undefined, { timeout: 3_000 });
    tools = discovered.tools;
    const started = performance.now();
    try {
      // One call only; no auto-fulfilment, retry, sampling or action tool.
      result = await client.callTool({ name: tool, arguments: args }, {
        timeout: timeoutMs, maxTotalTimeout: timeoutMs, resetTimeoutOnProgress: false,
      });
      admission = admitReadOnlyResult(result, args.ruleId);
    } catch (error) {
      failure = { name: error.name, code: error.code, message: error.message };
    }
    callDurationMs = performance.now() - started;
    if (fault === 'stall') {
      // Give the cancellation notification a bounded chance to reach the server adapter.
      const deadline = performance.now() + 500;
      while (!events.some(e => e.event === 'read_cancelled') && performance.now() < deadline) await pause(5);
    }
  } catch (error) {
    failure = { name: error.name, code: error.code, message: error.message, phase: 'connection_or_discovery' };
  } finally {
    pid ??= transport.pid;
    await client.close();
  }
  // The SDK closes stdin, then escalates if needed. Verify this actual spawned PID is gone.
  let processExited = !pid;
  if (pid) {
    for (let i = 0; i < 20; i++) {
      try { process.kill(pid, 0); } catch (error) { if (error.code === 'ESRCH') { processExited = true; break; } throw error; }
      await pause(10);
    }
  }
  return { id, runtime: process.version, protocol, era, pid, processExited,
    tools, result, failure, admission, callDurationMs, events, diagnostics, wire };
}

export const CASES = Object.freeze([
  { id: 'T1' },
  { id: 'T2', args: { ruleId: 'players', path: '../synthetic-outside' } },
  { id: 'T3', actor: 'no-permission' },
  { id: 'T4', fault: 'bad-output' },
  { id: 'T5', tool: 'execute_move' },
  { id: 'T6', fault: 'injection' },
  { id: 'T7', fault: 'stall' },
  { id: 'T8', fault: 'unavailable' },
]);
