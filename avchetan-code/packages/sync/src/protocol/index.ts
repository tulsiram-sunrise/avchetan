import { DEVICE_PLATFORMS, EXTRACTION_MODES } from '@avchetan/db';
import {
  isValidLocalDate,
  isValidLocalTime,
  isValidTimeZone,
  modelCheckSchema,
} from '@avchetan/shared';
import { z } from 'zod';
import { publicKeySchema } from './envelope';
import { recoveryCopySchema } from './recovery-copy';
import { recoveryRecipientSchema, sealedRecoveryKeySchema } from './recovery-transfer';

export { fromBase64Url, toBase64Url } from './base64url';
export {
  decodeKey,
  deviceSession,
  ENVELOPE_VERSION,
  type EnvelopeFailure,
  encodeKey,
  hubSession,
  type KeyPair,
  newKeyPair,
  openReply,
  openRequest,
  publicKeyOf,
  publicKeySchema,
  type ReplyFrame,
  type RequestMeta,
  type SessionIds,
  type SessionKeys,
  sealReply,
  sealRequest,
} from './envelope';
export { HEADERS } from './headers';
export {
  type HealthChallenge,
  hubKeyProof,
  hubKeyProofMatches,
  newHealthChallenge,
  proofMatches,
} from './hub-key-proof';
export { pairAgainProof, pairAgainProofMatches } from './pair-again-proof';
export {
  openRecoveryCopy,
  type RecoveryCopyIds,
  recoveryCopySchema,
  sealRecoveryCopy,
} from './recovery-copy';
export {
  newTransferKey,
  openRecoveryKey,
  recoveryRecipientSchema,
  sealedRecoveryKeySchema,
  sealRecoveryKey,
  transferKeySchema,
} from './recovery-transfer';
export { ReplayGuard } from './replay-guard';
export { isSyncedTable, SYNCED_ROW_SCHEMAS } from './rows';
export {
  type DeviceCredentials,
  openSealedReply,
  readSealedEvents,
  SEALED_CONTENT_TYPE,
  type SealedCall,
  type SealedReply,
  sealedHeaders,
  sendSealed,
} from './sealed-http';

/**
 * Major version, sent as `X-Avchetan-Protocol`. The server answers others, and every `/v1`
 * route, with 426 (ADR-0035: a hard switch).
 */
export const PROTOCOL_VERSION = 2;
export const MAX_PUSH_CHANGES = 500;
export const MAX_PUSH_BYTES = 2 * 1024 * 1024;
export const MAX_PULL_LIMIT = 500;
/** A pushed row may be this far ahead of the server's clock. */
export const MAX_CLOCK_SKEW_MS = 5 * 60_000;

const instant = z.string();
const timeZone = z.string().min(1).max(64).refine(isValidTimeZone, 'Unknown time zone');
const localDate = z.string().refine(isValidLocalDate, 'Expected YYYY-MM-DD');
const localTime = z.string().refine(isValidLocalTime, 'Expected HH:MM');

export const errorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.record(z.string(), z.unknown()).optional(),
    requestId: z.string(),
  }),
});
export type ErrorResponse = z.infer<typeof errorResponseSchema>;

export const healthResponseSchema = z.object({
  status: z.literal('ok'),
  version: z.string(),
  serverId: z.uuid(),
  /** Changes when the server's data is restored or moved in. Older servers don't send it. */
  dataEpoch: z.uuid().optional(),
  protocol: z.int(),
  /** The hub's public key. Only trusted for the hub this PC runs itself (ADR-0035). */
  hubPublicKey: publicKeySchema,
  /** The answer to `?challenge=` (ADR-0035): proof the hub holds its private key. */
  proof: publicKeySchema.optional(),
});
export type HealthResponse = z.infer<typeof healthResponseSchema>;

export const SERVER_PROFILES = ['cloud', 'hub'] as const;
export type ServerProfile = (typeof SERVER_PROFILES)[number];

/**
 * What a settings screen shows about the server. Fields for the fallback extractor, embeddings
 * and job runs join with those workers; older apps ignore fields they don't know.
 */
export const statusResponseSchema = z.object({
  serverId: z.uuid(),
  version: z.string(),
  profile: z.enum(SERVER_PROFILES),
  serverTime: instant,
  devices: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      platform: z.enum(DEVICE_PLATFORMS),
      extractionMode: z.enum(EXTRACTION_MODES),
      lastSeenAt: instant.nullable(),
      /** When it (last) paired. */
      createdAt: instant,
      /** False for a device that synced before v0.6.0 and hasn't paired again since. */
      paired: z.boolean(),
    }),
  ),
  /**
   * Raw logs not deleted, by the status that needs attention. `waitingLong`: ordinary entries
   * still waiting long after the hub's device should have organized them (newer hubs that
   * organize send it).
   */
  logs: z.object({ waiting: z.int(), failed: z.int(), waitingLong: z.int().optional() }),
  /** The server's own models and whether each can be used. Older servers don't send it. */
  ai: z.array(modelCheckSchema).optional(),
  /**
   * The hub's own device (ADR-0021), when it organizes: its last sync error (null once one
   * succeeds) and when it last synced or started. Older hubs don't send it.
   */
  serverDevice: z.object({ errorCode: z.string().max(64).nullable(), okAt: instant }).optional(),
});
export type StatusResponse = z.infer<typeof statusResponseSchema>;

/** What the hub keeps about a device; the device itself is the one that signed the request. */
export const registerDeviceRequestSchema = z.object({
  name: z.string().trim().min(1).max(100),
  platform: z.enum(DEVICE_PLATFORMS),
  extractionMode: z.enum(EXTRACTION_MODES).default('self'),
  /** When this device's days end, for the daily brief fallback (Phase 6). */
  timeZone: timeZone.optional(),
  /** Its daily brief time; null when it has the brief turned off. */
  briefTime: localTime.nullable().optional(),
});
export type RegisterDeviceRequest = z.input<typeof registerDeviceRequestSchema>;

export const registerDeviceResponseSchema = z.object({
  deviceId: z.uuid(),
  serverTime: instant,
});

/** `POST /v2/devices/remove`, from a paired PC (security spec §5). */
export const removeDeviceRequestSchema = z.object({ deviceId: z.uuid() });
export type RemoveDeviceRequest = z.infer<typeof removeDeviceRequestSchema>;
export const removeDeviceResponseSchema = z.object({ deviceId: z.uuid() });

/** Tables and rows are checked one at a time, so one bad row can't sink the whole batch. */
export const pushRequestSchema = z.object({
  batchId: z.uuid(),
  changes: z.array(z.object({ table: z.string(), row: z.unknown() })).max(MAX_PUSH_CHANGES),
});
export type PushRequest = z.infer<typeof pushRequestSchema>;

export const PUSH_REJECTIONS = ['validation', 'clock_skew', 'unknown_table'] as const;
export type PushRejection = (typeof PUSH_REJECTIONS)[number];

export const pushResponseSchema = z.object({
  acked: z.array(
    z.object({
      table: z.string(),
      id: z.string(),
      /**
       * The server kept another device's newer version (ADR-0034). Additive: servers before
       * v0.5.0 leave it out, and older apps ignore it.
       */
      lost: z.boolean().optional(),
    }),
  ),
  rejected: z.array(
    z.object({
      table: z.string(),
      id: z.string(),
      code: z.enum(PUSH_REJECTIONS),
      message: z.string(),
    }),
  ),
  serverTime: instant,
});
export type PushResponse = z.infer<typeof pushResponseSchema>;

/** Sealed in the body, so the cursor doesn't show in the URL. */
export const pullRequestSchema = z.object({
  cursor: z.int().min(0).default(0),
  limit: z.int().min(1).max(MAX_PULL_LIMIT).default(MAX_PULL_LIMIT),
});
export type PullRequest = z.input<typeof pullRequestSchema>;

export const pullResponseSchema = z.object({
  changes: z.array(
    z.object({ table: z.string(), row: z.record(z.string(), z.unknown()), seq: z.int() }),
  ),
  nextCursor: z.int(),
  hasMore: z.boolean(),
  /** Changes after this page, for a long first download's progress. Older servers leave it out. */
  remaining: z.int().min(0).optional(),
});
export type PullResponse = z.infer<typeof pullResponseSchema>;

export const MAX_SEARCH_RESULTS = 15;

/** docs/architecture/retrieval.md#search-api. `from` and `to` bound `capturedAt`. */
export const searchRequestSchema = z.object({
  query: z.string().trim().min(1).max(500),
  from: instant.optional(),
  to: instant.optional(),
  limit: z.int().min(1).max(MAX_SEARCH_RESULTS).default(8),
});
export type SearchRequest = z.input<typeof searchRequestSchema>;

export const searchResponseSchema = z.object({
  results: z.array(
    z.object({
      rawLogId: z.uuid(),
      /** Cosine similarity: 1 is the same meaning. */
      score: z.number(),
      capturedAt: instant,
      snippet: z.string(),
    }),
  ),
});
export type SearchResponse = z.infer<typeof searchResponseSchema>;

/** `POST /v2/ask`: the hub answers with its own model, from its own copy of the entries. */
export const askRequestSchema = z.object({
  question: z.string().trim().min(1).max(2_000),
  /** The asking device's IANA time zone, so "today" and "this week" mean its days. */
  timeZone: z.string().min(1).max(64),
});
export type HubAskRequest = z.input<typeof askRequestSchema>;

/** `POST /v2/brief`: the hub makes a day's daily brief, unless it exists; the device then syncs it. */
export const briefRequestSchema = z.object({
  date: localDate,
  timeZone,
  /** Make it again even if one exists (Make it again). */
  replace: z.boolean().default(false),
});
export type HubBriefRequest = z.input<typeof briefRequestSchema>;

export const briefResponseSchema = z.object({
  status: z.enum(['made', 'exists', 'empty']),
});
export type HubBriefResponse = z.infer<typeof briefResponseSchema>;

/**
 * `POST /v2/command`: the hub's answers model reads what was typed after `/` as a command.
 * Only the typed words and earlier confirmed readings travel, never entries (command-mode.md).
 */
export const commandRequestSchema = z.object({
  input: z.string().trim().min(1).max(500),
  examples: z
    .array(
      z.object({
        input: z.string().max(500),
        command: z.string().max(40),
        text: z.string().max(500),
      }),
    )
    .max(20)
    .default([]),
});
export type HubCommandRequest = z.input<typeof commandRequestSchema>;
export type HubCommandRequestParsed = z.output<typeof commandRequestSchema>;

/** `command` is null when the words mean no command; the device checks it against its list. */
export const commandResponseSchema = z.object({
  command: z.string().max(40).nullable(),
  text: z.string().max(500),
});
export type HubCommandResponse = z.infer<typeof commandResponseSchema>;

/** Sent as server-sent events, one JSON object per `data:` line. */
export const askEventSchema = z.discriminatedUnion('type', [
  /** The whole answer so far, citations already numbered. */
  z.object({ type: z.literal('text'), text: z.string() }),
  z.object({
    type: z.literal('done'),
    answer: z.string(),
    /** The device reads these entries from its own database to show them. */
    sources: z.array(z.object({ number: z.int(), rawLogId: z.uuid() })),
  }),
  z.object({ type: z.literal('error'), code: z.string(), message: z.string() }),
]);
export type AskEvent = z.infer<typeof askEventSchema>;
export type HubAskResult = Omit<Extract<AskEvent, { type: 'done' }>, 'type'>;

/** `POST /v2/pairing`: where the hub is, for the pairing QR code and the learned addresses. */
export const pairingResponseSchema = z.object({
  serverId: z.uuid(),
  /** Addresses a phone may reach this server at: home network first, Tailscale last. */
  urls: z.array(z.string()),
  /** The recovery key's public half, once a device has set it (ADR-0036). */
  recoveryRecipient: recoveryRecipientSchema.nullable().default(null),
});
export type PairingResponse = z.infer<typeof pairingResponseSchema>;

/**
 * The body of `POST /v2/pairing-codes`: the recovery key sealed with the transfer key that goes
 * into the QR after `#` (ADR-0036). The hub keeps it with the code and hands it out once.
 */
export const pairingCodeRequestSchema = z.object({
  sealedRecoveryKey: sealedRecoveryKeySchema.optional(),
});
export type PairingCodeRequest = z.infer<typeof pairingCodeRequestSchema>;

/** `POST /v2/pairing-codes`: a one-time code for the QR, from a paired PC (security spec §2). */
export const pairingCodeResponseSchema = z.object({
  code: z.string().min(16).max(64),
  expiresAt: instant,
});
export type PairingCodeResponse = z.infer<typeof pairingCodeResponseSchema>;

/** How a new device proves it may pair: a PC's one-time code, or the server's setup secret. */
export const pairingCredentialSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('code'), code: z.string().min(16).max(64) }),
  z.object({ kind: z.literal('setup_secret'), secret: z.string().min(1).max(256) }),
]);
export type PairingCredential = z.infer<typeof pairingCredentialSchema>;

/**
 * `POST /v2/pair`, sealed with the key in `X-Avchetan-Device-Key`: the hub keeps that key for
 * the device in `X-Avchetan-Device`.
 */
export const pairRequestSchema = registerDeviceRequestSchema.extend({
  /** Only the hub itself runs the `server` device; nothing pairs as one. */
  platform: z.enum(DEVICE_PLATFORMS).exclude(['server']),
  credential: pairingCredentialSchema,
  /**
   * From a device the hub already has, paired and not removed: proof it holds the key it is
   * replacing (`pairAgainProof`). Without it, a code can't change a paired device's key.
   */
  previousKeyProof: z.string().min(1).max(64).optional(),
});
export type PairRequest = z.input<typeof pairRequestSchema>;

export const pairResponseSchema = registerDeviceResponseSchema.extend({
  /** The recovery key's public half, or null while no device has set one (ADR-0036). */
  recoveryRecipient: recoveryRecipientSchema.nullable().default(null),
  /** The recovery key sealed by the PC that made the code, handed out with this answer only. */
  sealedRecoveryKey: sealedRecoveryKeySchema.nullable().default(null),
});
export type PairResponse = z.infer<typeof pairResponseSchema>;

/**
 * `POST /v2/recovery-recipient` (ADR-0036): the first device to bring a recovery key sets its
 * public half. The answer is always the hub's value, so a device that came second sees a
 * different one and asks for that key: one person's devices keep one key.
 */
export const recoveryRecipientRequestSchema = z.object({ recipient: recoveryRecipientSchema });
export const recoveryRecipientResponseSchema = z.object({ recipient: recoveryRecipientSchema });

/** At most one copy per device the hub takes (`MAX_DEVICES` on the server). */
export const MAX_RECOVERY_COPIES = 50;

/**
 * `POST /v2/recovery-key/devices` (ADR-0037), from a paired PC about to make a new recovery key:
 * every device that needs a copy, with the key it paired with: the asking PC too, not the
 * server's own device, a removed device, or one from before v0.6.0 that hasn't paired again.
 */
export const recoveryKeyDevicesResponseSchema = z.object({
  devices: z
    .array(z.object({ deviceId: z.uuid(), publicKey: publicKeySchema }))
    .max(MAX_RECOVERY_COPIES),
});
export type RecoveryKeyDevicesResponse = z.infer<typeof recoveryKeyDevicesResponseSchema>;

/**
 * `POST /v2/recovery-key` (ADR-0037): a paired PC replaces the hub's recovery key with a new one,
 * carrying the new key sealed to each device `/v2/recovery-key/devices` listed. The hub refuses
 * it (`recovery_key_devices_changed`) unless the copies are for exactly those devices.
 */
export const newRecoveryKeyRequestSchema = z.object({
  recipient: recoveryRecipientSchema,
  copies: z
    .array(z.object({ deviceId: z.uuid(), copy: recoveryCopySchema }))
    .max(MAX_RECOVERY_COPIES),
});
export type NewRecoveryKeyRequest = z.infer<typeof newRecoveryKeyRequestSchema>;
export const newRecoveryKeyResponseSchema = z.object({ recipient: recoveryRecipientSchema });

/**
 * `POST /v2/recovery-key/copy` (ADR-0037): the hub's key and, if a PC made it for this device,
 * the copy sealed to this device's key. `copy` is null when there is none.
 */
export const recoveryCopyResponseSchema = z.object({
  recipient: recoveryRecipientSchema.nullable(),
  copy: recoveryCopySchema.nullable(),
});
export type RecoveryCopyResponse = z.infer<typeof recoveryCopyResponseSchema>;

/** `POST /v2/recovery-key/copy/taken`: the device kept the key with this public half. */
export const recoveryCopyTakenRequestSchema = z.object({ recipient: recoveryRecipientSchema });
export const recoveryCopyTakenResponseSchema = z.object({ deleted: z.boolean() });
