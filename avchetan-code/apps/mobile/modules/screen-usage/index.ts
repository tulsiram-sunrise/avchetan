import type { UsagePort } from '@avchetan/core';
import { requireOptionalNativeModule } from 'expo';

/** Android's usage events (android/…/ScreenUsageModule.kt); absent in tests and on the web. */
const native = requireOptionalNativeModule<{
  hasAccess(): boolean;
  openAccessSettings(): void;
  events(fromMs: number, untilMs: number): Promise<unknown>;
  notCounted(): Promise<string[]>;
  labels(apps: string[]): Promise<Record<string, string>>;
  icons(apps: string[]): Promise<Record<string, string>>;
  launcherApps(): Promise<Record<string, string>>;
}>('ScreenUsage');

/** What core's usage recorder reads (docs/product/phone-screen-time.md §1). */
export const androidUsage: UsagePort = {
  hasAccess: () => native?.hasAccess() ?? false,
  events: async (fromMs, untilMs) => (await native?.events(fromMs, untilMs)) ?? [],
  notCounted: async () => (await native?.notCounted()) ?? [],
  labels: async (apps) => (await native?.labels([...apps])) ?? {},
  icons: async (apps) => (await native?.icons([...apps])) ?? {},
};

/** The apps with a launcher icon and their labels, for choosing one to ignore. */
export async function launcherApps(): Promise<Record<string, string>> {
  return (await native?.launcherApps()) ?? {};
}

/** Opens Android's *Usage access* page, the only place it can be turned on or off. */
export function openUsageAccessSettings(): void {
  native?.openAccessSettings();
}
