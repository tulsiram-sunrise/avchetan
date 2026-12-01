import { describeSync } from '@avchetan/sync';
import { useEffect, useState } from 'react';
import { HelpLink, SetupCheckLink } from '../help-link';
import {
  useConnection,
  usePairWithServer,
  useRemoveConnection,
  useSaveAddresses,
  useSyncNow,
  useSyncStatus,
} from '../queries/sync';
import { PairPhone } from './pair-phone';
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
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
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

/** The paired hub's addresses, tried in order. */
function Addresses({ saved }: { saved: readonly string[] }) {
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
          className="rounded-lg bg-accent px-3 py-1.5 text-sm text-white disabled:opacity-50"
          disabled={!urls.trim() || save.isPending}
          onClick={() => save.mutate({ urls: urls.split('\n'), trustLocalNetwork })}
        >
          Save addresses
        </button>
        <QuietButton disabled={syncNow.isPending} onClick={() => syncNow.mutate()}>
          Sync now
        </QuietButton>
        <QuietButton disabled={remove.isPending} onClick={() => remove.mutate()}>
          Disconnect
        </QuietButton>
      </div>
      <ActionError errors={[save.error, remove.error]} />
      <PairPhone />
    </div>
  );
}

export function SyncSetting() {
  const connection = useConnection();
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
      {connection.data ? paired ? <Addresses saved={urls} /> : <PairWithServer /> : null}
    </section>
  );
}
