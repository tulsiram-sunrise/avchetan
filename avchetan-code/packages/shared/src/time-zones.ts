import { errorFields } from './error-fields';
import { createLogger } from './logger';

const log = createLogger('time-zone');

/**
 * Zones for the time-zone setting on the PC and the phone, always offered: Android's JavaScript
 * engine may not list zones (`Intl.supportedValuesOf` is missing on some versions), and Node and
 * Chromium list some only by old names (Asia/Calcutta, not Asia/Kolkata).
 */
const COMMON_ZONES = [
  'Africa/Cairo',
  'Africa/Johannesburg',
  'Africa/Lagos',
  'Africa/Nairobi',
  'America/Anchorage',
  'America/Argentina/Buenos_Aires',
  'America/Bogota',
  'America/Chicago',
  'America/Denver',
  'America/Halifax',
  'America/Los_Angeles',
  'America/Mexico_City',
  'America/New_York',
  'America/Phoenix',
  'America/Sao_Paulo',
  'America/Toronto',
  'Asia/Bangkok',
  'Asia/Dhaka',
  'Asia/Dubai',
  'Asia/Hong_Kong',
  'Asia/Jakarta',
  'Asia/Jerusalem',
  'Asia/Karachi',
  'Asia/Kathmandu',
  'Asia/Kolkata',
  'Asia/Manila',
  'Asia/Riyadh',
  'Asia/Seoul',
  'Asia/Shanghai',
  'Asia/Singapore',
  'Asia/Tehran',
  'Asia/Tokyo',
  'Atlantic/Reykjavik',
  'Australia/Adelaide',
  'Australia/Brisbane',
  'Australia/Melbourne',
  'Australia/Perth',
  'Australia/Sydney',
  'Europe/Amsterdam',
  'Europe/Athens',
  'Europe/Berlin',
  'Europe/Istanbul',
  'Europe/Lisbon',
  'Europe/London',
  'Europe/Madrid',
  'Europe/Moscow',
  'Europe/Paris',
  'Europe/Rome',
  'Europe/Stockholm',
  'Europe/Warsaw',
  'Pacific/Auckland',
  'Pacific/Honolulu',
  'UTC',
];

export function knownTimeZones(): readonly string[] {
  const list = (Intl as { supportedValuesOf?: (key: 'timeZone') => string[] }).supportedValuesOf;
  if (typeof list !== 'function') return COMMON_ZONES;
  try {
    // Some engines list only old names (Asia/Calcutta, not Asia/Kolkata): the short list adds them.
    return [...new Set([...list('timeZone'), ...COMMON_ZONES])].sort();
  } catch (error) {
    // Some engines have the function but not the key: the short list is enough.
    log.warn('could not list time zones', errorFields(error));
    return COMMON_ZONES;
  }
}
