import { type ClientStore, defineSetting, setSyncState } from '@avchetan/db/sqlite';
import { createLogger, type SecretName, type SecretStore, ValidationError } from '@avchetan/shared';
import { z } from 'zod';
import { recoveryRecipientSchema } from '../protocol';
import {
  parseRecoveryKey,
  type RecoveryKey,
  recoveryKeyFromBytes,
  recoveryRecipientOf,
} from './recovery-key';

const log = createLogger('recovery-key');

/** This person's recovery key on this device (ADR-0036). The webview may read it to show it again. */
export const RECOVERY_KEY_SECRET: SecretName = 'recovery:key';
/**
 * Keys this device held before it took another one (a Standalone device that paired with a hub
 * that already had a key): kept so its older backups still open. One per line.
 */
export const OLDER_RECOVERY_KEYS_SECRET: SecretName = 'recovery:older';

/**
 * Whether the person said *I've saved it* for the key on this device. False only on the device
 * that made the key, until they do; a key that came by pairing or was typed in was saved already.
 */
const RECOVERY_KEY_SAVED = defineSetting('recovery.saved', z.boolean(), false);

/**
 * The public half of a new key this PC is giving its hub (ADR-0037), until it keeps the key. If the
 * hub's answer is lost, the PC later takes its own copy of that key: nobody has seen it yet, so it
 * is shown once rather than taken as saved (found in the v0.7.0 review, 2026-12-18).
 */
const RECOVERY_KEY_MAKING = defineSetting('recovery.making', z.string(), '');

/** Before the hub hears of a new key made on this PC. */
export async function noteRecoveryKeyMaking({ store }: RecoveryDeps, recipient: string) {
  await store.write((tx) => RECOVERY_KEY_MAKING.save(tx, recipient, store.clock.now()));
}

export type RecoveryDeps = { store: ClientStore; secrets: SecretStore };

/**
 * What this device should do about its recovery key:
 * - `none`: it has no key and doesn't make one (a device waiting to pair with a hub that has one);
 * - `show_once`: it made the key and the person hasn't said they saved it yet (the full screen);
 * - `enter_key`: its hub has a key this device doesn't hold (typed in, checked against the hub);
 * - `ready`.
 */
export type RecoveryState = 'none' | 'show_once' | 'enter_key' | 'ready';

export async function loadRecoveryKey(
  secrets: Pick<SecretStore, 'get'>,
): Promise<RecoveryKey | null> {
  const stored = await secrets.get(RECOVERY_KEY_SECRET);
  if (!stored) return null;
  try {
    return parseRecoveryKey(stored);
  } catch (error) {
    // Not the key itself: only that the stored one can't be read.
    log.warn('stored recovery key unreadable', { error: String((error as Error).name) });
    return null;
  }
}

/** Every key this device has held, newest first, to open backups made with any of them. */
export async function loadAllRecoveryKeys(
  secrets: Pick<SecretStore, 'get'>,
): Promise<RecoveryKey[]> {
  const current = await loadRecoveryKey(secrets);
  const older = ((await secrets.get(OLDER_RECOVERY_KEYS_SECRET)) ?? '')
    .split('\n')
    .filter(Boolean)
    .flatMap((line) => {
      try {
        return [parseRecoveryKey(line)];
      } catch {
        // One unreadable line doesn't hide the others.
        return [];
      }
    });
  return [...(current ? [current] : []), ...older.filter((key) => key !== current)];
}

/** The hub's public half, as this device last heard it; `null` when the hub has none or no hub. */
async function hubRecipient(store: ClientStore): Promise<string | null> {
  const value = await store.sync.getState('recovery_recipient');
  return value ? value : null;
}

async function saveHubRecipient(store: ClientStore, recipient: string | null): Promise<void> {
  await store.write((tx) => setSyncState(tx, 'recovery_recipient', recipient ?? ''));
}

/** Keeps `key` as this device's key; a different one it held moves to the older keys. */
async function keepRecoveryKey(deps: RecoveryDeps, key: RecoveryKey, saved: boolean) {
  const { store, secrets } = deps;
  const current = await loadRecoveryKey(secrets);
  if (current && current !== key) {
    const older = (await loadAllRecoveryKeys(secrets)).filter((held) => held !== key);
    await secrets.set(OLDER_RECOVERY_KEYS_SECRET, older.join('\n'));
  }
  await secrets.set(RECOVERY_KEY_SECRET, key);
  await store.write((tx) => RECOVERY_KEY_SAVED.save(tx, saved, store.clock.now()));
}

export async function loadRecoveryState({ store, secrets }: RecoveryDeps): Promise<RecoveryState> {
  const key = await loadRecoveryKey(secrets);
  const recipient = await hubRecipient(store);
  if (recipient && (!key || recoveryRecipientOf(key) !== recipient)) return 'enter_key';
  if (!key) return 'none';
  return (await RECOVERY_KEY_SAVED.load(store.db)) ? 'ready' : 'show_once';
}

/**
 * The first device's key: made once, kept in the keychain, and shown once (`show_once`). A device
 * that already has one keeps it.
 */
export async function ensureRecoveryKey(deps: RecoveryDeps, make: () => RecoveryKey) {
  const existing = await loadRecoveryKey(deps.secrets);
  if (existing) return existing;
  const key = make();
  await keepRecoveryKey(deps, key, false);
  log.info('recovery key made');
  return key;
}

/** *I've saved it*: the full screen isn't shown again. */
export async function markRecoveryKeySaved({ store }: RecoveryDeps): Promise<void> {
  await store.write((tx) => RECOVERY_KEY_SAVED.save(tx, true, store.clock.now()));
}

/**
 * A key the person typed or pasted, for a device whose hub already has one. It must be the
 * hub's key: a different key would leave this device's backups unreadable to the others.
 */
export async function enterRecoveryKey(deps: RecoveryDeps, text: string): Promise<void> {
  const key = parseRecoveryKey(text);
  const recipient = await hubRecipient(deps.store);
  if (recipient && recoveryRecipientOf(key) !== recipient) {
    throw new ValidationError(
      'recovery_key_wrong',
      "That's a recovery key, but not the one your other devices use. Copy it from Settings → Your data on one of them",
    );
  }
  await keepRecoveryKey(deps, key, true);
}

/** What the hub said about the recovery key, and the hub API to tell it ours. */
export type HubRecovery = {
  recipient: string | null;
  /** The key carried by pairing, already opened with the transfer key. */
  received?: Uint8Array | null;
  /** Sets the hub's public half; answers the hub's value, which wins if another device was first. */
  setRecipient(recipient: string): Promise<string>;
  /**
   * This device's copy of a new key a PC made (ADR-0037), already opened with this device's own
   * key; null when the hub has none for it. Hubs before v0.7.0 have none.
   */
  takeCopy?(recipient: string): Promise<Uint8Array | null>;
  /** Tells the hub this device kept the key, so its copy goes. */
  copyTaken?(recipient: string): Promise<void>;
};

/**
 * A PC made a new key (ADR-0037): this device takes its sealed copy, if the hub has one, and keeps
 * it, the old key moving to the older keys. Never throws: without a copy the person is asked for
 * the key, as before v0.7.0.
 */
async function takeRecoveryCopy(deps: RecoveryDeps, hub: HubRecovery, recipient: string) {
  if (!hub.takeCopy) return;
  const held = await loadRecoveryKey(deps.secrets);
  if (held && recoveryRecipientOf(held) === recipient) return;
  let opened: Uint8Array | null;
  try {
    opened = await hub.takeCopy(recipient);
  } catch (error) {
    log.warn('recovery key copy not fetched', { code: (error as { code?: string }).code });
    return;
  }
  if (!opened) return;
  const key = recoveryKeyFromBytes(opened);
  if (recoveryRecipientOf(key) !== recipient) {
    log.warn('recovery key copy is not the hub key');
    return;
  }
  // A key this PC made itself and never kept (the hub's answer was lost) hasn't been shown yet.
  const madeHere = (await RECOVERY_KEY_MAKING.load(deps.store.db)) === recipient;
  await keepRecoveryKey(deps, key, !madeHere);
  if (madeHere) await noteRecoveryKeyMaking(deps, '');
  log.info('new recovery key taken from its copy', { madeHere });
  try {
    await hub.copyTaken?.(recipient);
  } catch (error) {
    // The copy stays on the hub, sealed to this device, until the next key or a removal.
    log.warn('recovery key copy not confirmed', { code: (error as { code?: string }).code });
  }
}

/**
 * After pairing, and at start on a paired device: makes this device's key agree with its hub's.
 * - The hub has a key and pairing carried it: this device keeps it (its own moves to the older).
 * - The hub has a key this device holds: nothing to do.
 * - The hub has a key this device doesn't hold: it takes the copy a PC left for it with a new
 *   key (ADR-0037); without one, `enter_key`, the person types it.
 * - The hub has none: this device's key (made now if it has none, then shown once) becomes the
 *   hub's, unless another device got there first.
 */
export async function settleRecoveryKey(
  deps: RecoveryDeps,
  hub: HubRecovery,
  make: () => RecoveryKey,
): Promise<RecoveryState> {
  let recipient = hub.recipient ? recoveryRecipientSchema.parse(hub.recipient) : null;
  if (recipient && hub.received) {
    const carried = recoveryKeyFromBytes(hub.received);
    if (recoveryRecipientOf(carried) === recipient) {
      await keepRecoveryKey(deps, carried, true);
    } else {
      log.warn('carried recovery key is not the hub key');
    }
  }
  if (recipient) {
    await takeRecoveryCopy(deps, hub, recipient);
  } else {
    const key = await ensureRecoveryKey(deps, make);
    recipient = recoveryRecipientSchema.parse(await hub.setRecipient(recoveryRecipientOf(key)));
  }
  await saveHubRecipient(deps.store, recipient);
  return loadRecoveryState(deps);
}

/**
 * The new key this PC just made (ADR-0037), after its hub took it (`recipient`), or with no hub
 * (`null`): kept as this device's key, the old one moving to the older keys, and shown once.
 */
export async function keepNewRecoveryKey(
  deps: RecoveryDeps,
  key: RecoveryKey,
  recipient: string | null,
): Promise<void> {
  await keepRecoveryKey(deps, key, false);
  if (recipient) await saveHubRecipient(deps.store, recipient);
  await noteRecoveryKeyMaking(deps, '');
  log.info('new recovery key made');
}

/** A device that stops syncing keeps its key but no longer follows a hub's. */
export async function forgetHubRecipient(store: ClientStore): Promise<void> {
  await saveHubRecipient(store, null);
}
