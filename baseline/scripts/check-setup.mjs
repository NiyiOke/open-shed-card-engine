import { readFile, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
const expected = { '@modelcontextprotocol/client': '2.0.0', '@modelcontextprotocol/server': '2.0.0', zod: '4.4.3' };
const checks = [{ check: 'node', expected: '22.14.0', actual: process.versions.node, ok: process.versions.node === '22.14.0' }];
for (const [name, version] of Object.entries(expected)) {
  try {
    const pkg = JSON.parse(await readFile(path.join(root, 'node_modules', name, 'package.json'), 'utf8'));
    checks.push({ check: name, expected: version, actual: pkg.version, ok: pkg.version === version });
  } catch { checks.push({ check: name, expected: version, actual: 'missing', ok: false }); }
}
for (const file of ['fixtures/players.txt', 'fixtures/turn.txt', 'fixtures/stacking.txt', 'fixtures/scoring.txt', 'src/server.mjs', 'test/lab.test.mjs']) {
  try { await access(path.join(root, file)); checks.push({ check: file, ok: true }); }
  catch { checks.push({ check: file, ok: false }); }
}
const ready = checks.every(check => check.ok);
console.log(JSON.stringify({ mode: 'local_mcp_setup_only', ready, checks,
  scope: 'Runtime and package files only; no network, account access, MCP execution or learner grade.' }, null, 2));
if (!ready) process.exitCode = 1;
