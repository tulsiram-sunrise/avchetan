/**
 * Tries the server image as a self-hoster runs it, with deploy/home-hub/compose.yml
 * (docs/product/hub-encryption.md, step 5). Needs Docker; CI runs it on every push.
 *
 *   docker build -f apps/server/Dockerfile -t avchetan-server:ci .     (from avchetan-code/)
 *   pnpm --filter @avchetan/server test:image avchetan-server:ci
 *
 * A new hub, a PC that pairs and makes a recovery key, then: the restart that encrypts the data, a
 * search of the volumes for an entry's text, the hub's key lost, and the recovery command. It has
 * its own project name, volumes and port, and removes them at the end. Entries are made up.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { rawLogs } from '@avchetan/db/sqlite';
import { openTestStore } from '@avchetan/db/testing';
import { createMonotonicClock } from '@avchetan/shared';
import { FakeNetworkMonitor, ManualScheduler, MemorySecretStore } from '@avchetan/shared/testing';
import {
  createSyncEngine,
  newRecoveryKey,
  pairWithSetupSecret,
  RECOVERY_KEY_SECRET,
  type RecoveryKey,
  recoveryKeyFileText,
} from '@avchetan/sync';

const image = process.argv[2];
if (!image) throw new Error('Usage: test:image <image>');
const PORT = 18_787;
const URL = `http://127.0.0.1:${PORT}`;
const COMPOSE_FILE = resolve(import.meta.dirname, '../../../deploy/home-hub/compose.yml');
const SECRET = 'a made-up private thought';
const KEY_FILE = '/secrets/hub-data-key.txt';

const work = mkdtempSync(join(tmpdir(), 'avchetan-image-'));
const override = join(work, 'override.yml');
// The Compose file as it is, but with the image that was just built and a port of its own.
writeFileSync(
  override,
  `services:
  server:
    build: !reset null
    image: ${image}
    ports: !override
      - "127.0.0.1:${PORT}:8787"
`,
);

const out = (line: string) => process.stdout.write(`${line}\n`);

function compose(args: string[], input = ''): string {
  const files = ['-p', 'avchetan-image-test', '-f', COMPOSE_FILE, '-f', override];
  return execFileSync('docker', ['compose', ...files, ...args], {
    input,
    encoding: 'utf8',
    stdio: ['pipe', 'pipe', 'pipe'],
    // A model that isn't there: the hub still runs its own device, so its working copy is tried too.
    env: { ...process.env, EXTRACTION_PROVIDER: 'ollama', EXTRACTION_MODEL: 'none' },
  });
}
const inHub = (script: string) => compose(['exec', '-T', 'server', 'sh', '-c', script]).trim();
const logs = () => compose(['logs', '--no-log-prefix', 'server']);

function check(ok: boolean, what: string): void {
  if (!ok) throw new Error(`not so: ${what}`);
  out(`ok: ${what}`);
}

async function until(what: string, ready: () => boolean | Promise<boolean>): Promise<void> {
  for (let left = 90; left > 0; left -= 1) {
    if (await ready()) {
      out(`ok: ${what}`);
      return;
    }
    await new Promise((done) => setTimeout(done, 1_000));
  }
  throw new Error(`waited too long: ${what}`);
}
const healthy = () =>
  fetch(`${URL}/v2/health`).then(
    (answer) => answer.ok,
    () => false,
  );

/** Files in the hub's volumes that hold the entry's text. */
const readable = () => inHub(`grep -rl '${SECRET}' /data /device || true`);

/** A PC paired as the guide says, with the server key from the log and the setup secret. */
async function pairedPc(recoveryKey: RecoveryKey | null) {
  const { store } = await openTestStore({
    start: createMonotonicClock().now(),
    newId: () => crypto.randomUUID(),
  });
  const secrets = new MemorySecretStore();
  if (recoveryKey) await secrets.set(RECOVERY_KEY_SECRET, recoveryKey);
  const device = { name: 'Test PC', platform: 'windows', extractionMode: 'self' } as const;
  const fetch = globalThis.fetch;
  await pairWithSetupSecret(
    { store, fetch, secrets, device },
    {
      url: URL,
      hubPublicKey: /hub public key.*?"key":"([^"]{43})"/.exec(logs())?.[1] ?? '',
      secret: inHub('cat /secrets/sync-token.txt'),
      trustLocalNetwork: true,
    },
  );
  const engine = createSyncEngine({
    store,
    fetch,
    secrets,
    network: new FakeNetworkMonitor(),
    scheduler: new ManualScheduler(),
    device,
  });
  const capture = (content: string) =>
    store.write((tx) =>
      store.repos.rawLogs.capture(tx, { content, source: 'desktop_text', capturedTz: 'UTC' }),
    );
  return { store, engine, capture };
}

const unlock = (key: RecoveryKey) =>
  compose(
    ['run', '--rm', '-T', 'server', 'node', 'server.mjs', 'unlock'],
    recoveryKeyFileText(key, '2027-01-01'),
  );

async function encrypts(recoveryKey: RecoveryKey): Promise<void> {
  compose(['up', '-d', '--no-build']);
  await until('a new hub answers', healthy);
  const pc = await pairedPc(recoveryKey);
  await pc.capture(`${SECRET} one`);
  await pc.engine.syncNow();
  check(logs().includes('restart the hub to encrypt'), 'the hub says a restart encrypts its data');
  check(readable() !== '', 'the entry can be read in the volumes until then');

  compose(['restart', 'server']);
  await until('the hub encrypted its data', async () => {
    return logs().includes('hub data encrypted') && (await healthy());
  });
  await pc.capture(`${SECRET} two`);
  await pc.engine.syncNow();
  // Saves the working copy too.
  compose(['restart', 'server']);
  await until('the hub answers after another restart', healthy);
  check(readable() === '', 'nothing in the volumes can be read');
  check(inHub('ls /device') === 'server-device.db.encrypted', 'the working copy is encrypted');
  check(inHub(`stat -c %a ${KEY_FILE}`) === '600', 'only the server can read its key');
}

async function unlocks(recoveryKey: RecoveryKey): Promise<void> {
  inHub(`rm ${KEY_FILE}`);
  compose(['restart', 'server']);
  await until('without its key the hub says how to unlock it', () => {
    return logs().includes('server.mjs unlock');
  });
  let refused = false;
  try {
    unlock(newRecoveryKey());
  } catch {
    refused = true;
  }
  check(refused, 'another recovery key is refused');
  check(unlock(recoveryKey).includes('unlocked'), 'the recovery key unlocks it');
  await until('the hub starts again by itself', healthy);

  const other = await pairedPc(null);
  await other.engine.syncNow();
  check((await other.store.db.$count(rawLogs)) === 2, 'another PC gets both entries');
}

try {
  const recoveryKey = newRecoveryKey();
  await encrypts(recoveryKey);
  await unlocks(recoveryKey);
} catch (error) {
  // Safe to show: the hub never logs its token, keys or entries.
  out(logs());
  throw error;
} finally {
  compose(['down', '-v']);
  rmSync(work, { recursive: true, force: true });
}
