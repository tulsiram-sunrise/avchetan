import { configureLogging, createLogger, errorFields, toAppError } from '@avchetan/shared';
import { QueryClientProvider } from '@tanstack/react-query';
import { type ReactNode, StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { type AppServices, openAppServices } from './app-services';
import { DatabaseLocked, isLockedCode, OpeningDatabase } from './database-locked';
import { applyStoredAppearance, FollowAppearance } from './follow-appearance';
import { HelpLink } from './help-link';
import { createTauriPlatform } from './platform';
import { createDesktopLogSink, pluginLogWriter } from './platform/log-sink';
import { createQueryClient } from './query-client';
import { followDetailedLog } from './services/detailed-log';
import { followTextSize } from './services/text-size';
import { ServicesProvider } from './services-context';
import '@fontsource-variable/inter';
import '@fontsource-variable/jetbrains-mono';
import '@fontsource-variable/literata';
import '@fontsource-variable/space-grotesk';
import './styles.css';

const log = createLogger('bootstrap');

const OPENING_MESSAGE_AFTER_MS = 800;

/** Shared startup for both windows: logging, services, query client, error screen. */
export async function bootstrap(
  render: (services: AppServices) => ReactNode,
  beforeRender?: (services: AppServices) => Promise<void>,
): Promise<void> {
  const baseLevel = import.meta.env.DEV ? 'debug' : 'info';
  configureLogging({
    level: baseLevel,
    sink: createDesktopLogSink({ write: pluginLogWriter, console: import.meta.env.DEV }),
  });
  // Errors nothing caught: where they were thrown, never their text.
  window.addEventListener('error', (event) =>
    log.error('uncaught error', errorFields(event.error)),
  );
  window.addEventListener('unhandledrejection', (event) =>
    log.error('unhandled rejection', errorFields(event.reason)),
  );
  const container = document.getElementById('root');
  if (!container) throw new Error('missing #root');
  const root = createRoot(container);

  const platform = createTauriPlatform();
  // Only a slow start shows this: the one time the database is encrypted.
  const slow = setTimeout(() => root.render(<OpeningDatabase />), OPENING_MESSAGE_AFTER_MS);
  try {
    const services = await openAppServices(platform);
    clearTimeout(slow);
    await followDetailedLog(services, baseLevel);
    await followTextSize(() => services.platform.shell.textScale());
    await applyStoredAppearance(services);
    await beforeRender?.(services);
    const queryClient = createQueryClient();
    root.render(
      <StrictMode>
        <QueryClientProvider client={queryClient}>
          <ServicesProvider services={services}>
            <FollowAppearance />
            {render(services)}
          </ServicesProvider>
        </QueryClientProvider>
      </StrictMode>,
    );
  } catch (error) {
    clearTimeout(slow);
    const appError = toAppError(error);
    if (isLockedCode(appError.code)) {
      log.warn('database locked', { code: appError.code });
      root.render(<DatabaseLocked code={appError.code} files={platform.files} />);
      return;
    }
    log.error('startup failed', errorFields(appError));
    root.render(<StartupError code={appError.code} />);
  }
}

function StartupError(props: { code: string }) {
  return (
    <div className="m-3 rounded-[var(--radius-panel)] border border-line bg-surface-raised p-4 text-sm">
      <p className="font-medium">Avchetan couldn't open its database.</p>
      <p className="mt-1 text-ink-muted">
        Quit Avchetan from the tray and start it again. If that doesn't help, follow the guide.
      </p>
      <p className="mt-2 text-ink-muted">
        Error code: <code>{props.code}</code> · <HelpLink code="database_unavailable" />
      </p>
    </div>
  );
}
