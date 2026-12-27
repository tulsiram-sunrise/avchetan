import { requireOptionalNativeModule } from 'expo';

/** Android's Bluetooth scanner (android/…/HubNearbyModule.kt); absent in tests and on the web. */
const native = requireOptionalNativeModule<{
  isAvailable(): boolean;
  isOn(): boolean;
  allow(): Promise<{ granted: boolean }>;
  listen(company: number, prefixes: number[][], timeoutMs: number): Promise<number[][]>;
}>('HubNearby');

/** Android 12 or newer, with Bluetooth Low Energy. */
export const canListenNearby = (): boolean => native?.isAvailable() ?? false;

export const isBluetoothOn = (): boolean => native?.isOn() ?? false;

/** Asks for *Nearby devices* when it isn't allowed yet. */
export const allowNearby = async (): Promise<boolean> => (await native?.allow())?.granted ?? false;

/** Listens once for broadcasts that start with one of `prefixes`, for at most `timeoutMs`. */
export async function listenNearby(
  company: number,
  prefixes: readonly Uint8Array[],
  timeoutMs: number,
): Promise<Uint8Array[]> {
  const asked = prefixes.map((prefix) => [...prefix]);
  const found = (await native?.listen(company, asked, timeoutMs)) ?? [];
  return found.map((data) => Uint8Array.from(data));
}
