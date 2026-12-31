import type { ClientStore, SyncStateKey } from '@avchetan/db/sqlite';
import type { HealthResponse, PairingResponse } from './protocol';

const EXPECTED_SERVER = 'expected_server_id';
const DATA_EPOCH = 'data_epoch';

type Followed = Pick<HealthResponse, 'serverId' | 'dataEpoch'>;

/**
 * A different server, or the same one with its data restored or moved in (a new `dataEpoch`),
 * doesn't hold everything this device sent: pull from the beginning, push every row again (last
 * write wins, so rows it has from other devices settle as usual), and register again.
 *
 * Anyone on the network can change a health answer, so a new epoch is first asked for again in a
 * sealed request: otherwise it could be made to send everything over and over.
 */
export async function followServer(
  store: ClientStore,
  { serverId, dataEpoch: claimed }: Followed,
  askSealed: () => Promise<Pick<PairingResponse, 'dataEpoch'>>,
): Promise<void> {
  const previous = await store.sync.getState('server_id');
  const previousEpoch = await store.sync.getState(DATA_EPOCH);
  const sameServer = previous === serverId;
  // A device that hasn't seen an epoch yet, or a server too old to send one, carries on.
  const isNew = (epoch: string | undefined) =>
    sameServer && !!epoch && !!previousEpoch && previousEpoch !== epoch;
  // A hub from before v0.11.1 has no sealed epoch: only health's.
  const dataEpoch = isNew(claimed) ? ((await askSealed()).dataEpoch ?? claimed) : claimed;
  if (sameServer && !isNew(dataEpoch)) {
    const changed: Partial<Record<SyncStateKey, string>> = {};
    if (dataEpoch && dataEpoch !== previousEpoch) changed[DATA_EPOCH] = dataEpoch;
    // The first server to answer at newly typed addresses becomes the expected one.
    if ((await store.sync.getState(EXPECTED_SERVER)) !== serverId) {
      changed[EXPECTED_SERVER] = serverId;
    }
    if (Object.keys(changed).length > 0) await store.sync.setStates(changed);
    return;
  }
  // All in one transaction: an app closed half-way could otherwise keep the new server ID
  // with the old cursor, and skip rows for good.
  await store.sync.setStates(
    {
      server_id: serverId,
      [EXPECTED_SERVER]: serverId,
      [DATA_EPOCH]: dataEpoch ?? '',
      pull_cursor: '0',
      // A pull of everything under way was from the old server or epoch: start it again.
      refill_cursor: '',
      // Counted in the old server's sequence (ADR-0043).
      screen_purged_through: '',
      registration: '',
    },
    { requeue: !!previous },
  );
}
