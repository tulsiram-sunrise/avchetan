import { appMatches, type ContextRuleInput } from '../context/rules';

/**
 * Telling the phone's apps from the PCs' (docs/product/phone-screen-time.md §2 and §3). A bucket
 * has a device ID but not what that device is; the app's own name says it: Android's are package
 * names (`com.slack`), Windows' are program files (`slack.exe`).
 */

const PROGRAM_FILE = /\.exe$/i;
const PACKAGE_NAME = /^[a-z]\w*(\.[a-z]\w*)+$/i;

export const isPhoneApp = (app: string) =>
  PACKAGE_NAME.test(app.trim()) && !PROGRAM_FILE.test(app.trim());

/**
 * The phone's apps that follow your project (screen-time-projects.md §4), the counterparts of
 * `DEFAULT_FOLLOW_APPS`: browsers, file managers, notes, Teams and Slack.
 */
export const PHONE_FOLLOW_APPS: readonly string[] = [
  'com.android.chrome',
  'com.sec.android.app.sbrowser',
  'org.mozilla.firefox',
  'com.microsoft.emmx',
  'com.brave.browser',
  'com.opera.browser',
  'com.duckduckgo.mobile.android',
  'com.google.android.apps.nbu.files',
  'com.google.android.documentsui',
  'com.sec.android.app.myfiles',
  'com.google.android.keep',
  'com.samsung.android.app.notes',
  'com.microsoft.teams',
  'com.slack',
];

type AppRule = Pick<ContextRuleInput, 'appPattern' | 'titlePattern'>;

/** An app-only rule: the phone has no titles, so the others can't apply there. */
const isAppRule = (rule: AppRule) => !rule.titlePattern?.trim();

/** `slack.exe` and the phone's app labelled *Slack*. Only a plain file name: `*` would guess. */
function sameName(appPattern: string, label: string): boolean {
  const file = appPattern.trim();
  if (!PROGRAM_FILE.test(file) || /[*?]/.test(file)) return false;
  return file.replace(PROGRAM_FILE, '').toLowerCase() === label.trim().toLowerCase();
}

/** Whether an app-only rule covers this app, on the PC or the phone. */
export function appRuleCovers(rule: AppRule, app: string, appName: string): boolean {
  if (!isAppRule(rule)) return false;
  return (
    appMatches(rule.appPattern, app) || (isPhoneApp(app) && sameName(rule.appPattern, appName))
  );
}

/**
 * The rules as they apply on the phone: app rules only, and a PC program's rule also covers the
 * phone's app of the same name (*Slack → Engineering*), unless a rule names the phone's app
 * itself. `labels` are the apps in question by package name.
 */
export function phoneRules(
  rules: readonly ContextRuleInput[],
  labels: Readonly<Record<string, string>>,
): ContextRuleInput[] {
  const own = rules.filter(isAppRule);
  const borrowed = Object.entries(labels).flatMap(([app, label]) => {
    const named = own.some(
      (rule) => rule.projectId && isPhoneApp(rule.appPattern) && appMatches(rule.appPattern, app),
    );
    if (named) return [];
    return own
      .filter((rule) => sameName(rule.appPattern, label))
      .map((rule) => ({ ...rule, appPattern: app }));
  });
  return [...own, ...borrowed];
}
