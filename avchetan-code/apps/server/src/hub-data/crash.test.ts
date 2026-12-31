import { execFile } from 'node:child_process';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { SWITCH_STEPS, type SwitchStep } from './encrypt-folder';
import { hubFolderState } from './folder';
import { readableHubs, SECRET } from './test-hub';

const { newHub } = readableHubs();

/** Switches the hub over in another process, which is killed at `stop`; returns what it said. */
function crashAt(dir: string, stop: SwitchStep): Promise<string> {
  const script = join(import.meta.dirname, 'crash-child.ts');
  return new Promise((resolve) => {
    execFile(process.execPath, ['--import', 'tsx', script, dir, stop], (error, stdout) =>
      resolve(error ? 'killed' : stdout),
    );
  });
}

describe('a hub being switched to encrypted files', () => {
  it.each(SWITCH_STEPS)(
    'has every row when the program is killed at "%s"',
    async (stop) => {
      const { dir, options, openAndCheck, filesWith } = newHub();
      expect(await crashAt(dir, stop)).toBe('killed');
      const switched = stop === 'switched';
      expect(hubFolderState(options.dataDir)).toBe(switched ? 'encrypted' : 'readable');
      expect(filesWith(SECRET).length).toBeGreaterThan(0);
      // As if it had also died while deleting the readable files.
      if (switched) rmSync(join(options.dataDir, 'global'), { recursive: true });
      await openAndCheck(true);
      expect(filesWith(SECRET)).toEqual([]);
    },
    120_000,
  );
});
