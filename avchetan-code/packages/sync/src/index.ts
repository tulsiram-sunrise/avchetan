export { type ApiClient, createApiClient, fetchHealth, requestPairing } from './api-client';
export {
  assertSafeServerUrl,
  type Connection,
  DEVICE_KEY_SECRET,
  isPaired,
  loadCredentials,
  loadServerUrls,
  removeConnection,
  saveConnection,
  saveServerUrls,
} from './config';
export {
  createSyncEngine,
  type PullProgress,
  type SyncDevice,
  type SyncEngine,
  type SyncEngineDeps,
} from './engine';
export { askHub, askServer, type HubAnswer } from './hub-ask';
export { requestHubBrief } from './hub-brief';
export { createHubClient } from './hub-client';
export { requestHubCommand } from './hub-command';
export {
  buildPairingLink,
  loadPairingLink,
  loadServerStatus,
  type PairingDeps,
  type PairingLink,
  pairWithLink,
  pairWithOwnHub,
  pairWithSetupSecret,
  parsePairingLink,
  removeHubDevice,
} from './pairing';
export { type SearchDeps, SIMILAR_SHOWN, searchServer, similarEntries } from './search';
export {
  CLOCK_WARNING_MS,
  type ConnectionCheck,
  type ConnectionCheckDeps,
  checkConnection,
  connectionRows,
  hubModelRows,
  hubOrganizingRows,
  isConnectionError,
} from './setup-check';
export {
  describeSync,
  type HubDot,
  hubDot,
  loadSyncStatus,
  type SyncState,
  type SyncStatus,
  type SyncSummary,
} from './status';
export {
  loadSyncWarning,
  SYNC_WARNING_AFTER_MS,
  SYNC_WARNING_FIX,
  type SyncWarning,
  syncWarning,
  syncWarningText,
} from './sync-warning';
