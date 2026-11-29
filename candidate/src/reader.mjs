import { constants } from 'node:fs';
import { lstat, realpath, open } from 'node:fs/promises';
import path from 'node:path';
import { RULE_FILES } from './rules.mjs';
import { SOURCE_FILE } from './contract.mjs';

const statOptions = { bigint: true };
const readFlags = constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0);

export class ReadBoundaryError extends Error {
  constructor(code) { super(code); this.name = 'ReadBoundaryError'; this.code = code; }
}

async function windowsFixtureVolume(pinnedRoot, initialRoot) {
  const directory = await open(pinnedRoot, readFlags);
  try {
    const opened = await directory.stat(statOptions);
    if (!opened.isDirectory() || opened.ino === 0n || opened.ino !== initialRoot.ino || opened.dev === 0n || (initialRoot.dev !== 0n && opened.dev !== initialRoot.dev)) {
      throw new ReadBoundaryError('unsafe_root');
    }
    return opened.dev;
  } finally {
    await directory.close();
  }
}

// This composition function is privileged test/server setup, never an MCP tool.
// Only the four reviewed rule files are readable. No caller-supplied path is accepted by MCP.
export async function createReader({ fixtureRoot, allowed, stalled = false, audit = () => {} }) {
  const root = path.resolve(fixtureRoot);
  const initialRoot = await lstat(root, statOptions);
  if (!initialRoot.isDirectory() || initialRoot.isSymbolicLink()) throw new ReadBoundaryError('unsafe_root');
  const pinnedRoot = await realpath(root);
  const windows = process.platform === 'win32';
  // Node 22.14 can report dev=0 from a Windows path stat. The open handle's
  // volume is authoritative, so pin it through the already checked fixture root.
  const rootVolume = windows ? await windowsFixtureVolume(pinnedRoot, initialRoot) : initialRoot.dev;

  async function assertPinnedRoot() {
    const current = await lstat(root, statOptions);
    if (current.isSymbolicLink() || !current.isDirectory() || current.dev !== initialRoot.dev || current.ino !== initialRoot.ino || await realpath(root) !== pinnedRoot) {
      throw new ReadBoundaryError('unsafe_root');
    }
  }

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
    await assertPinnedRoot();
    const sourcePath = path.join(pinnedRoot, file);
    const before = await lstat(sourcePath, statOptions);
    if (before.isSymbolicLink() || !before.isFile() || before.nlink !== 1n || (windows && before.ino === 0n)) {
      throw new ReadBoundaryError('unsafe_file');
    }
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
    const handle = await open(sourcePath, readFlags);
    try {
      const opened = await handle.stat(statOptions);
      const expectedDevice = windows && before.dev === 0n ? rootVolume : before.dev;
      if (!opened.isFile() || opened.nlink !== 1n || opened.dev !== expectedDevice || opened.ino !== before.ino || opened.size > 2_000n) {
        throw new ReadBoundaryError('unsafe_file');
      }
      if (windows) {
        // Windows lacks O_NOFOLLOW. Recheck the public path and its containing
        // directory while still holding the same handle that will be read.
        await assertPinnedRoot();
        const current = await lstat(sourcePath, statOptions);
        if (current.isSymbolicLink() || !current.isFile() || current.nlink !== 1n || current.dev !== before.dev || current.ino !== before.ino || path.dirname(await realpath(sourcePath)) !== pinnedRoot) {
          throw new ReadBoundaryError('unsafe_file');
        }
      }
      signal?.throwIfAborted();
      const text = await handle.readFile({ encoding: 'utf8', signal });
      signal?.throwIfAborted();
      audit({ event: 'read_completed', requestId });
      if (text.endsWith('\r\n')) return text.slice(0, -2);
      return text.endsWith('\n') ? text.slice(0, -1) : text;
    } finally {
      await handle.close();
    }
  };
}
