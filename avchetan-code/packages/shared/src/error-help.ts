/**
 * Every error code a user can see → what to tell them → where the fix is
 * (docs/user-guide/troubleshooting.md; `pnpm errors:check` keeps both sides complete).
 *
 * - `section`: the guide heading to link, or `null` when the message is the whole fix
 *   (an empty name, a duplicate). Several codes may share one section.
 * - `message`: plain text shown instead of the thrown one, or `null` when the thrown message
 *   is already written for the user (it may carry a detail, like the provider's HTTP status).
 *
 * No imports: tooling/scripts/check-error-codes.ts loads this file directly.
 */
export type ErrorHelp = { section: string | null; message: string | null };

const own = (message: string | null = null): ErrorHelp => ({ section: null, message });
const at = (section: string, message: string | null = null): ErrorHelp => ({ section, message });

const BUG =
  'Something inside Avchetan went wrong. Restart it; if it happens again, please report it';

export const ERROR_HELP = {
  // Input the user can correct on the spot.
  category_required: own(),
  duplicate_name: own(),
  empty_capture: own(),
  invalid_date: own('That date is not valid'),
  invalid_merge: own(),
  invalid_name: own(),
  invalid_port: own(),
  invalid_progress: own('Partly done takes a percentage from 1 to 99'),
  // A starter key this version doesn't know: only a stale window can send one.
  invalid_starter: at('other_errors', 'The app needs a restart'),
  // Totals the app's own screen-time code made wrong: a bug, never something typed.
  invalid_screen_time: at('other_errors', BUG),
  invalid_plan: own(
    'Something in the plan isn’t valid. Check its times and lengths, then save again',
  ),
  invalid_recipe: own('Something in it isn’t valid. Check each step or value, then save again'),
  invalid_recipe_name: own(
    'Use one word of 2 to 24 letters, digits or dashes, with at least one letter',
  ),
  recipe_name_taken: at(
    'recipe_name_taken',
    'That name is already used. Choose another, or edit the one you have',
  ),
  invalid_repeat: own('That repeat isn’t valid. Check its days, start and end'),
  invalid_tag: own(),
  invalid_title: own(),
  invalid_time: own('Write times as HH:MM, from 00:00 to 23:59, with both a start and an end'),
  invalid_time_zone: own('Unknown time zone. Choose one from the list'),
  not_found: own('That item no longer exists. It may have been deleted on another device'),
  hotkey_invalid: own('That shortcut isn’t valid. Choose another'),

  // This device's database.
  database_unavailable: at('database_unavailable', 'Avchetan couldn’t open its database'),
  db_not_open: at('database_unavailable', 'Avchetan couldn’t open its database'),
  db_locked: at('database_unavailable', 'The database is busy. Try again in a moment'),
  migration_failed: at('database_unavailable', 'Avchetan couldn’t update its database'),
  // The PC's database encrypted (security spec §13).
  database_needs_recovery_key: at(
    'database_needs_recovery_key',
    'This PC’s data is locked: enter your recovery key',
  ),
  database_key_lost: at('database_key_lost', 'The key to this PC’s data is gone'),
  database_encrypt_failed: at('database_encrypt_failed', 'Couldn’t encrypt this PC’s database'),
  database_waits_for_recovery_key: at(
    'database_waits_for_recovery_key',
    'This PC’s database isn’t encrypted yet',
  ),
  db_newer_than_app: at(
    'db_newer_than_app',
    'Your data was saved by a newer Avchetan. Install the latest version',
  ),
  db_query_failed: at('db_query_failed', 'Couldn’t save this change'),
  rollback_failed: at('db_query_failed', 'Couldn’t save this change'),
  db_invalid_param: at('other_errors', BUG),

  // Backups and exports.
  backup_failed: at('backup_failed', 'Couldn’t back up the database'),
  backup_invalid: at('backup_invalid', 'Invalid backup name'),
  backup_needs_recovery_key: at('backup_needs_recovery_key', 'Backups wait for your recovery key'),
  backup_check_failed: at(
    'backup_check_failed',
    'A new backup didn’t open correctly, so the earlier ones were kept',
  ),
  backup_folder_missing: at('backup_folder_missing', 'That folder can’t be found'),
  backup_folder_failed: at('backup_folder_failed', 'The last copy couldn’t be saved there'),
  backup_key_wrong: at('backup_key_wrong', 'None of your recovery keys opens this backup'),
  backup_unreadable: at('backup_unreadable', 'The backup file is damaged'),
  export_failed: at('export_failed', 'Couldn’t save the export'),
  folder_picker_failed: at('folder_picker_failed', 'Android’s folder picker didn’t open'),
  export_invalid: at('export_invalid', 'Invalid export file name'),
  export_needs_recovery_key: at(
    'export_needs_recovery_key',
    'Encrypted exports need your recovery key',
  ),
  open_failed: at('open_failed', 'Couldn’t open the folder'),
  restore_target_not_empty: at('restore_target_not_empty'),

  // The recovery key (ADR-0036).
  recovery_key_invalid: own(),
  recovery_key_wrong: own(),
  copy_failed: own('Couldn’t copy. Save it as a file instead, or try again'),
  save_failed: own('Couldn’t save the file there. Choose another folder'),

  // Desktop plumbing.
  dock_unavailable: at('dock_unavailable'),
  hotkey_unavailable: at('hotkey_unavailable', 'The shortcut is used by another app'),
  secret_store_failed: at(
    'secret_store_failed',
    'Couldn’t reach this device’s password store, where Avchetan keeps keys and tokens',
  ),
  secret_invalid_name: at('other_errors', BUG),

  // App lock (docs/product/app-lock.md).
  app_locked: own('Unlock Avchetan first'),
  app_lock_unavailable: at(
    'app_lock_unavailable',
    'This device has no screen lock Avchetan can use. Set one up first',
  ),
  ipc_failed: at('other_errors', BUG),
  // A request through Rust that failed (commands/http.rs); fetch turns it into a network error
  // first, so neither is normally shown.
  http_failed: at('server_unreachable', 'Can’t reach your hub or server'),
  http_cancelled: at('other_errors', BUG),

  // Voice capture (docs/product/voice-capture.md).
  mic_unavailable: at(
    'mic_unavailable',
    'No microphone found. Plug one in, or pick one in Settings → Voice',
  ),
  mic_permission_denied: at('mic_permission_denied', 'The microphone is blocked for Avchetan'),
  speech_model_missing: at(
    'speech_model_missing',
    'Voice needs a speech model. Download one in Settings → Voice',
  ),
  speech_model_download_failed: at(
    'speech_model_download_failed',
    'The speech model didn’t download. Check your connection and try again',
  ),
  speech_model_delete_failed: at(
    'speech_model_download_failed',
    'Couldn’t delete the speech model. Restart Avchetan and try again',
  ),
  speech_offline_unavailable: at(
    'speech_offline_unavailable',
    'This phone can’t recognise speech offline in that language yet',
  ),
  speech_unsupported_cpu: at(
    'speech_unsupported_cpu',
    'This PC’s processor is too old for voice. Typing still works',
  ),
  transcription_failed: at('transcription_failed', 'Couldn’t turn that into text. Try again'),
  voice_unavailable: at('other_errors', BUG),
  cancelled: own('Cancelled'),
  invalid_input: at('other_errors', BUG),
  ipc_invalid_result: at('other_errors', BUG),
  unknown_action: at('other_errors', 'The app needs a restart'),
  invalid_view: at('other_errors', BUG),
  window_failed: at('other_errors', BUG),
  tray_failed: at('other_errors', BUG),
  notification_failed: at('other_errors', BUG),
  internal: at('other_errors', BUG),

  // The Home Hub inside the desktop app.
  hub_port_in_use: at('hub_port_in_use'),
  hub_crashed: at('hub_crashed', 'Couldn’t start the hub'),
  hub_not_organizing: at('hub_not_organizing'),
  hub_start_failed: at('hub_crashed', 'Couldn’t start the hub'),
  hub_program_missing: at(
    'hub_program_missing',
    'The hub program isn’t installed with this copy of Avchetan',
  ),
  hub_token_missing: at('hub_token_missing'),
  hub_config_failed: at('hub_config_failed', 'Couldn’t save the hub’s settings'),
  hub_invalid_config: at('other_errors', BUG),
  hub_running: at('hub_running', 'Turn the hub off before using other hub data'),
  hub_import_failed: at('hub_import_failed', 'Couldn’t copy the hub data'),
  hub_import_not_hub_data: at('hub_import_not_hub_data', 'That folder doesn’t hold hub data'),
  hub_import_target_not_empty: at(
    'hub_import_target_not_empty',
    'The built-in hub already has data',
  ),
  hub_restore_failed: at(
    'hub_restore_failed',
    'The backup couldn’t be restored; the hub kept its data',
  ),
  hub_backup_failed: at('hub_backup_failed', 'Couldn’t read the hub’s backups'),
  hub_backup_invalid: at('hub_backup_invalid', 'Not a hub backup, or that backup is gone'),

  // The hub's data encrypted (docs/product/hub-encryption.md).
  hub_encrypt_failed: at(
    'hub_encrypt_failed',
    'The hub’s data couldn’t be encrypted yet; the hub runs on it as before',
  ),
  hub_encrypt_no_space: at('hub_encrypt_no_space'),
  hub_data_needs_recovery_key: at(
    'hub_data_needs_recovery_key',
    'The hub’s data is locked: enter your recovery key',
  ),
  server_settings_invalid: at(
    'server_settings_invalid',
    'A setting of the hub or server isn’t valid',
  ),
  hub_data_key_invalid: at('hub_data_key_invalid', 'The key to the hub’s data is damaged'),

  hub_old_data_delete_failed: at('hub_old_data_delete_failed', 'Couldn’t delete that folder'),

  // What a hub needs on this PC (the hub checklist and the Setup check).
  ollama_not_running: at('ollama_not_running'),
  model_missing: at('model_missing'),
  network_public: at('network_public'),
  network_check_failed: at('network_check_failed', 'Couldn’t check this PC’s network'),
  network_check_unsupported: at('network_check_failed', 'Couldn’t check this PC’s network'),
  firewall_declined: at('firewall_declined', 'Windows wasn’t allowed to add the firewall rule'),
  firewall_failed: at('firewall_failed', 'Adding the firewall rule failed'),
  tailscale: at('tailscale'),
  bluetooth_off: at('bluetooth_failed', 'Bluetooth is off on this PC. Turn it on, then try again'),
  bluetooth_unavailable: at('bluetooth_failed', 'This PC’s Bluetooth can’t show it to phones'),
  bluetooth_failed: at('bluetooth_failed', 'Windows couldn’t show this PC over Bluetooth'),
  // Find my PC nearby, on the phone.
  phone_bluetooth_off: at(
    'nearby_search_failed',
    'Bluetooth is off on this phone. Turn it on, then try again',
  ),
  nearby_not_allowed: at(
    'nearby_search_failed',
    'Android doesn’t let Avchetan look for nearby devices. Allow Nearby devices in the phone’s settings',
  ),
  nearby_search_failed: at(
    'nearby_search_failed',
    'The Bluetooth search failed. Wait half a minute, then try again',
  ),
  nearby_nothing_found: at('nearby_nothing_found'),
  nearby_unreachable: at('nearby_unreachable'),
  no_local_address: at(
    'no_local_address',
    'This PC isn’t on a local network, so there is no address to show',
  ),

  // Sync, as this device sees it.
  server_unreachable: at('server_unreachable', 'Can’t reach your hub or server'),
  unauthorized: at('unauthorized', 'Your hub doesn’t know this device. Pair it again'),
  unknown_device: at('unauthorized', 'Your hub doesn’t know this device. Pair it again'),
  device_removed: at(
    'device_removed',
    'This device was removed from your hub. Pair it again to sync',
  ),
  device_remove_not_allowed: at(
    'device_remove_not_allowed',
    'Only a PC paired with this hub can remove a device',
  ),
  device_not_removable: at('device_not_removable', 'This device can’t be removed here'),
  recovery_key_not_allowed: at(
    'recovery_key_not_allowed',
    'Only a PC paired with this hub can make a new recovery key',
  ),
  recovery_key_not_held: at(
    'recovery_key_not_held',
    'This PC doesn’t hold your recovery key yet. Enter it under Settings → Your data first',
  ),
  recovery_key_devices_changed: at(
    'recovery_key_devices_changed',
    'A device was paired or removed while the new recovery key was being made. Try again',
  ),
  pair_again: at(
    'pair_again',
    'Avchetan now gives each device its own key. Pair this device again',
  ),
  address_not_allowed: at(
    'address_not_allowed',
    'This PC only connects to the hub and AI services you set up',
  ),
  forbidden: at('other_errors', BUG),
  clock_skew: at('clock_skew'),
  sync_issue: at('sync_issue'),
  sync_set_aside: at('sync_set_aside'),
  not_configured: at('not_configured', 'Set up Sync on this device first'),
  untrusted_local_network: at('untrusted_local_network'),
  insecure_server_url: at('insecure_server_url'),
  insecure_model_url: at('insecure_model_url'),
  model_url_required: own(),
  invalid_pairing_code: at('invalid_pairing_code'),
  pairing_code_outdated: at('invalid_pairing_code'),
  invalid_hub_key: at('setup_secret_refused', 'That isn’t a server key. Copy it again'),
  wrong_server: at('wrong_server'),
  device_limit: at('device_limit', 'Your hub or server has as many devices as it takes'),
  // Pairing with a device key (protocol 2, ADR-0035).
  pairing_code_refused: at(
    'pairing_code_refused',
    'This pairing code has expired or was already used. Make a new one on a paired PC',
  ),
  pairing_code_not_allowed: at(
    'pairing_code_not_allowed',
    'Only a PC paired with this hub can pair a new device',
  ),
  device_already_paired: at(
    'device_already_paired',
    'This device is already paired with your hub. Remove it on a paired PC, then pair it again',
  ),
  pairing_other_hub: at(
    'pairing_other_hub',
    'This code is for a different hub. Pairing sends everything on this device to it',
  ),
  setup_secret_refused: at('setup_secret_refused', 'The server’s setup secret doesn’t match'),
  device_key_invalid: at('other_errors', BUG),
  hub_key_invalid: at('hub_key_invalid'),
  no_pairing_address: at('no_pairing_address'),
  protocol_unsupported: at(
    'protocol_unsupported',
    'This app and your hub or server are different versions. Update the older one',
  ),
  rate_limited: at('rate_limited', 'Your hub got too many requests from this device'),
  busy: at('rate_limited', 'Your hub is busy. Avchetan tries again in a minute'),
  bad_response: at('server_error', 'Your hub or server sent something unexpected'),
  server_error: at('server_error', 'Your hub or server answered with an error'),
  validation: at('server_error', 'Your hub or server didn’t accept the request'),
  payload_too_large: at('server_error', 'Your hub or server didn’t accept the request'),
  unavailable: at('server_error', 'Your hub or server can’t reach its database'),
  ask_unavailable: at('ask_unavailable', 'Your hub can’t answer questions right now'),
  brief_unavailable: at('brief_unavailable', 'Your hub can’t make the brief right now'),
  command_unavailable: at('command_unavailable', 'Your hub can’t read commands right now'),
  hub_outdated: at('hub_outdated', 'Your hub needs an update to do this'),

  // Command mode in the capture box (docs/product/command-mode.md).
  command_unknown: at('command_unknown', 'Couldn’t read this as a command'),
  command_no_match: at('command_no_match'),
  recipe_needs_update: at('recipe_needs_update'),
  recipe_failed: at('recipe_failed'),
  teach_not_possible: at('teach_not_possible'),
  teach_needs_model: at('teach_needs_model'),
  plan_needs_model: at('plan_needs_model'),
  plan_nothing_found: at('plan_nothing_found'),
  search_unavailable: at('search_unavailable', 'Your hub can’t search by meaning right now'),

  // AI models: the thrown messages already say what happened, with the provider's detail.
  llm_auth: at('llm_auth'),
  llm_rate_limit: at('llm_rate_limit'),
  llm_unavailable: at('llm_unavailable'),
  llm_invalid_output: at('llm_invalid_output'),
  llm_refused: at('llm_refused'),
  llm_context_overflow: at('llm_context_overflow'),
  llm_no_credit: at('llm_no_credit'),

  // Written to the cloud server's log at startup (apps/server/src/db/startup-hint.ts).
  database_url_invalid: at('database_url_invalid'),
  database_ipv6_unreachable: at('database_ipv6_unreachable'),
  database_certificate_missing: at('database_certificate_missing'),
  database_password_wrong: at('database_password_wrong'),
} satisfies Record<string, ErrorHelp>;

export type KnownErrorCode = keyof typeof ERROR_HELP;

/** Unknown codes land here: what to try, and how to report it. */
export const OTHER_ERRORS_SECTION = 'other_errors';

function helpFor(code: string): ErrorHelp | undefined {
  return Object.hasOwn(ERROR_HELP, code) ? ERROR_HELP[code as KnownErrorCode] : undefined;
}

/** The guide section for a code, or null when the message needs no help page. */
export function helpSection(code: string): string | null {
  const help = helpFor(code);
  return help ? help.section : OTHER_ERRORS_SECTION;
}

/** What to show for an error: its plain message (no final full stop) and its guide section. */
export function describeError(error: { code: string; message: string }): {
  message: string;
  section: string | null;
} {
  const help = helpFor(error.code);
  return {
    message: help?.message ?? error.message,
    section: help ? help.section : OTHER_ERRORS_SECTION,
  };
}

/** Splits a raw log's `code: message`, as stored by the pending processor. */
export function parseLastError(lastError: string): { code: string; message: string } {
  const [code = '', ...message] = lastError.split(': ');
  return { code, message: message.join(': ') };
}

/** The plain message for a known code, for text that names a problem before any error exists. */
export function errorMessage(code: KnownErrorCode): string {
  const help: ErrorHelp = ERROR_HELP[code];
  return help.message ?? code;
}
