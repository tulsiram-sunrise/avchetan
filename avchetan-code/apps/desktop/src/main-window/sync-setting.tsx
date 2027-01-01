import { toAppError } from '@avchetan/shared';
import { describeSync } from '@avchetan/sync';
import { useEffect, useState } from 'react';
import { HelpLink, SetupCheckLink } from '../help-link';
import {
  useConnection,
  usePairWithCode,
  usePairWithServer,
  useRemoveConnection,
  useSaveAddresses,
  useSyncNow,
  useSyncStatus,
} from '../queries/sync';
import { AskFirst } from './buttons';
import { DevicesList } from './devices-list';
import { PairDevice } from './pair-device';
import { ActionError, fieldClass, QuietButton } from './ui';

function SyncStatusLine() {
  const status = useSyncStatus();
  if (!status.data) return null;
  const { text, helpCode } = describeSync(status.data);
  return (
    <p role="status" className={`text-sm ${helpCode ? 'text-danger' : 'text-ink-muted'}`}>
      {text}{' '}
      {helpCode ? (
        <>
          <HelpLink code={helpCode} /> · <SetupCheckLink />
        </>
      ) : null}
    </p>
  );
}

/** Pairs this PC with a code copied from a PC already paired with the hub (security spec §4). */
function PairWithCode() {
  const pair = usePairWithCode();
  const [code, setCode] = useState('');
  const otherHub = !!pair.error && toAppError(pair.error).code === 'pairing_other_hub';

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Pair with a code</h3>
      <p className="text-sm text-ink-muted">
        For a hub that runs in Avchetan on another PC: on that PC, open Settings → Hub & sync → Sync
        → Pair a phone or PC → Copy as text, and paste the code here.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Pairing code
        <textarea
          aria-label="Pairing code"
          className={fieldClass}
          rows={3}
          value={code}
          spellCheck={false}
          onChange={(event) => setCode(event.target.value)}
          placeholder="avchetan://pair?v=2&…"
        />
      </label>
      <div>
        <button
          type="button"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!code.trim() || pair.isPending}
          onClick={() => pair.mutate({ code }, { onSuccess: () => setCode('') })}
        >
          {pair.isPending ? 'Checking the hub…' : 'Pair this PC'}
        </button>
      </div>
      {otherHub ? (
        // Moving to another hub sends it everything on this PC: the person's choice, never
        // silent (Day 16 security review).
        <div className="flex flex-col gap-2 rounded-lg border border-line p-2">
          <p role="alert" className="text-sm">
            This code is for a different hub than the one this PC syncs with. Pairing with it sends
            everything on this PC to that hub. Only go on if you set up a new hub yourself; if
            someone sent you this code, cancel.
          </p>
          <div className="flex gap-2">
            <QuietButton
              disabled={pair.isPending}
              onClick={() =>
                pair.mutate({ code, otherHub: true }, { onSuccess: () => setCode('') })
              }
            >
              Pair with the other hub
            </QuietButton>
            <QuietButton focusOnShow onClick={() => pair.reset()}>
              Cancel
            </QuietButton>
          </div>
        </div>
      ) : (
        <ActionError errors={[pair.error]} />
      )}
    </div>
  );
}

/** Pairs this PC with a hub in Docker or a server in the cloud (security spec §4). */
function PairWithServer() {
  const pair = usePairWithServer();
  const [url, setUrl] = useState('');
  const [hubPublicKey, setHubPublicKey] = useState('');
  const [secret, setSecret] = useState('');
  const [trustLocalNetwork, setTrustLocalNetwork] = useState(false);
  const ready = url.trim() && hubPublicKey.trim() && secret.trim();

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-medium">Pair with a server</h3>
      <p className="text-sm text-ink-muted">
        For a hub in Docker or a server in the cloud: its address, and the server key and setup
        secret from where it was set up. For the hub on this PC, turn it on in Home Hub on this PC
        instead.
      </p>
      <label className="flex flex-col gap-1 text-sm">
        Server address
        <input
          aria-label="Server address"
          className={fieldClass}
          value={url}
          spellCheck={false}
          onChange={(event) => setUrl(event.target.value)}
          placeholder="https://avchetan.example.org"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Server key
        <input
          aria-label="Server key"
          className={fieldClass}
          value={hubPublicKey}
          spellCheck={false}
          onChange={(event) => setHubPublicKey(event.target.value)}
          placeholder="43 letters and digits from the setup guide"
        />
      </label>
      <label className="flex flex-col gap-1 text-sm">
        Setup secret
        <input
          aria-label="Setup secret"
          type="password"
          className={fieldClass}
          value={secret}
          onChange={(event) => setSecret(event.target.value)}
          placeholder="SYNC_TOKEN from where the server is set up"
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={trustLocalNetwork}
          onChange={(event) => setTrustLocalNetwork(event.target.checked)}
        />
        Trust this home network, for an http:// address on your Wi-Fi.
      </label>
      <div>
        <button
          type="button"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!ready || pair.isPending}
          onClick={() =>
            pair.mutate(
              { url, hubPublicKey, secret, trustLocalNetwork },
              { onSuccess: () => setSecret('') },
            )
          }
        >
          Pair this PC
        </button>
      </div>
      <ActionError errors={[pair.error]} />
    </div>
  );
}

/** The paired hub's addresses, tried in order. `removed`: a paired PC removed this one. */
function Addresses({ saved, removed }: { saved: readonly string[]; removed: boolean }) {
  const save = useSaveAddresses();
  const remove = useRemoveConnection();
  const syncNow = useSyncNow();
  const [urls, setUrls] = useState(saved.join('\n'));
  const [trustLocalNetwork, setTrustLocalNetwork] = useState(false);
  useEffect(() => setUrls(saved.join('\n')), [saved]);

  return (
    <div className="flex flex-col gap-2">
      <label className="flex flex-col gap-1 text-sm">
        Server addresses, one per line, tried in order
        <textarea
          aria-label="Server addresses"
          className={fieldClass}
          rows={2}
          value={urls}
          spellCheck={false}
          onChange={(event) => setUrls(event.target.value)}
        />
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={trustLocalNetwork}
          onChange={(event) => setTrustLocalNetwork(event.target.checked)}
        />
        Trust this home network, for an http:// address on your Wi-Fi.
      </label>
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-on-accent disabled:opacity-50"
          disabled={!urls.trim() || save.isPending}
          onClick={() => save.mutate({ urls: urls.split('\n'), trustLocalNetwork })}
        >
          Save addresses
        </button>
        <QuietButton disabled={syncNow.isPending} onClick={() => syncNow.mutate()}>
          Sync now
        </QuietButton>
        <AskFirst
          button="Disconnect…"
          question="Stop syncing this PC? Its entries stay here, and it has to pair again to sync."
          action="Disconnect"
          disabled={remove.isPending}
          onConfirm={() => remove.mutate()}
        />
      </div>
      <ActionError errors={[save.error, remove.error]} />
      {removed ? null : (
        <>
          <PairDevice />
          <DevicesList enabled />
        </>
      )}
    </div>
  );
}

/**
 * The ways a PC pairs. `pairAgain`: it synced before v0.6.0 and has addresses but no key
 * (security spec §3); `removed`: a paired PC removed it (§5). Its entries wait on this PC until
 * it pairs.
 */
function NotPaired({ pairAgain, removed }: { pairAgain: boolean; removed?: boolean }) {
  return (
    <div className="flex flex-col gap-4">
      {removed ? (
        <p className="text-sm">
          Another PC removed this one from your hub. Nothing here is lost: entries made on this PC
          wait here and sync after it pairs again. <HelpLink code="device_removed" />
        </p>
      ) : pairAgain ? (
        <p className="text-sm">
          Avchetan now gives each device its own key, so this PC pairs with your hub once more.
          Nothing is lost: entries made here wait on this PC and sync after it pairs.{' '}
          <HelpLink code="pair_again" />
        </p>
      ) : null}
      <PairWithCode />
      <PairWithServer />
    </div>
  );
}

export function SyncSetting() {
  const connection = useConnection();
  const status = useSyncStatus();
  const removed = status.data?.errorCode === 'device_removed';
  const urls = connection.data?.urls ?? [];
  const paired = connection.data?.paired ?? false;

  return (
    <section className="flex flex-col gap-2">
      <h2 className="font-medium">Sync</h2>
      <p className="text-sm text-ink-muted">
        Connect to your Avchetan server to keep your devices in step. Without one, everything stays
        on this PC.
      </p>
      <SyncStatusLine />
      {connection.data ? (
        paired ? (
          <>
            <Addresses saved={urls} removed={removed} />
            {removed ? <NotPaired pairAgain={false} removed /> : null}
          </>
        ) : (
          <NotPaired pairAgain={urls.length > 0} />
        )
      ) : null}
    </section>
  );
}
