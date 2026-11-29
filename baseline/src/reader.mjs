import { constants } from 'node:fs';
import { lstat, realpath, open } from 'node:fs/promises';
import path from 'node:path';
import { RULE_FILES } from './rules.mjs';
import { SOURCE_FILE } from './contract.mjs';

export class ReadBoundaryError extends Error {
  constructor(code) { super(code); this.name = 'ReadBoundaryError'; this.code = code; }
}

// This composition function is privileged test/server setup, never an MCP tool.
// Only the four reviewed rule files are readable. No caller-supplied path is accepted by MCP.
export async function createReader({ fixtureRoot, allowed, stalled = false, audit = () => {} }) {
  const root = path.resolve(fixtureRoot);
  const initialRoot = await lstat(root);
  if (!initialRoot.isDirectory() || initialRoot.isSymbolicLink()) throw new ReadBoundaryError('unsafe_root');
  const pinnedRoot = await realpath(root);

  return async function readApprovedFile({ file = SOURCE_FILE, signal, requestId = null } = {}) {
    if (!allowed) {
      audit({ event: 'authorization_denied', requestId });
      throw new ReadBoundaryError('denied');
    }
    // Strict lexical allowlist precedes any per-call filesystem operation.
    if (!Object.values(RULE_FILES).includes(file) || path.basename(file) !== file) {
      audit({ event: 'path_denied', requestId });
      throw new ReadBoundaryError('unsafe_path');
    }
    signal?.throwIfAborted();
    const rootNow = await lstat(root);
    if (rootNow.isSymbolicLink() || !rootNow.isDirectory() || rootNow.dev !== initialRoot.dev || rootNow.ino !== initialRoot.ino || await realpath(root) !== pinnedRoot) {
      throw new ReadBoundaryError('unsafe_root');
    }
    const sourcePath = path.join(pinnedRoot, file);
    const before = await lstat(sourcePath);
    if (before.isSymbolicLink() || !before.isFile() || before.nlink !== 1) throw new ReadBoundaryError('unsafe_file');
    if (path.dirname(await realpath(sourcePath)) !== pinnedRoot) throw new ReadBoundaryError('unsafe_path');
    audit({ event: 'read_started', requestId });
    if (stalled) {
      // Deliberate cancellable fault. Do not resolve merely because the caller stopped waiting.
      await new Promise((resolve, reject) => {
        const abort = () => {
          audit({ event: 'read_cancelled', requestId });
          reject(new ReadBoundaryError('cancelled'));
        };
        if (signal?.aborted) return abort();
        signal?.addEventListener('abort', abort, { once: true });
      });
    }
    signal?.throwIfAborted();
    const handle = await open(sourcePath, constants.O_RDONLY | constants.O_NOFOLLOW);
    try {
      const opened = await handle.stat();
      if (!opened.isFile() || opened.nlink !== 1 || opened.dev !== before.dev || opened.ino !== before.ino || opened.size > 2_000) {
        throw new ReadBoundaryError('unsafe_file');
      }
      signal?.throwIfAborted();
      const text = await handle.readFile({ encoding: 'utf8', signal });
      signal?.throwIfAborted();
      audit({ event: 'read_completed', requestId });
      return text.endsWith('\n') ? text.slice(0, -1) : text;
    } finally {
      await handle.close();
    }
  };
}
