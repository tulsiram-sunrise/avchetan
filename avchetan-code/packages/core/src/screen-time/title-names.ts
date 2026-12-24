/**
 * A project name for each hour (docs/product/screen-time-projects.md §3): the folder, workspace,
 * solution, project or design file read from an editor's, an IDE's or a design tool's window
 * title, in their default title formats. Never the file being edited, never a browser page or a
 * document. A title these can't read gives no name: Avchetan never guesses.
 */

export const MAX_CONTEXT_NAME = 60;

/** Lower-case file name → how to read its titles. */
type Reader = (title: string) => string | null;

/** `a - b - c` (VS Code's ` - `, its older ` — `, JetBrains' ` – `). */
const segments = (title: string, separator: RegExp) =>
  title
    .split(separator)
    .map((part) => part.trim())
    .filter(Boolean);

/** `avchetan [SSH: box]` → `avchetan`; a leading unsaved marker goes too. */
const tidy = (name: string) =>
  name
    .replace(/^[●•*]\s*/, '')
    .replace(/\s*\[[^\]]*\]\s*$/, '')
    .trim();

/** `C:\work\avchetan.blend` → `avchetan`: the file's name, without its folder or extension. */
const fileStem = (path: string) =>
  (path.split(/[\\/]/).at(-1) ?? '').replace(/\.[A-Za-z0-9]{1,8}$/, '').trim();

/**
 * VS Code and its forks: `file - folder - Visual Studio Code`. The part before the app's name is
 * the folder or workspace; with only one part left (`Welcome`, or a lone folder) the title can't
 * say which, so it gives nothing.
 */
function vsCodeFamily(appTitle: RegExp): Reader {
  return (title) => {
    const match = appTitle.exec(title);
    if (!match) return null;
    const parts = segments(title.slice(0, match.index), /\s[-—]\s/);
    if (parts.length < 2) return null;
    return tidy(parts.at(-1) ?? '');
  };
}

/** Visual Studio: `Avchetan (Running) - Microsoft Visual Studio` → the solution, `Avchetan`. */
const visualStudio: Reader = (title) => {
  const match = /^(.+?)(?:\s\([^)]*\))*\s-\sMicrosoft Visual Studio(?:\s.*)?$/.exec(title);
  return match?.[1] ? tidy(match[1]) : null;
};

/** JetBrains IDEs and Android Studio: `avchetan – main.kt` → the project, `avchetan`. */
const jetBrains: Reader = (title) => {
  if (/^welcome to /i.test(title)) return null;
  const parts = segments(title, /\s–\s/);
  if (parts.length < 2) return null;
  return tidy(parts[0] ?? '');
};

/** Figma's desktop app: `Homepage redesign – Figma` → the design file. */
const figma: Reader = (title) => {
  const name = title.replace(/\s[–-]\s*Figma$/, '').trim();
  return name && name !== title.trim() && name.toLowerCase() !== 'figma' ? name : null;
};

/** Photoshop: `Adobe Photoshop 2025 - poster.psd @ 50% (RGB/8)` → `poster`. */
const photoshop: Reader = (title) => {
  const match = /\s-\s(.+?\.(?:psd|psb|png|jpe?g|tiff?))\s@/i.exec(title);
  return match?.[1] ? fileStem(match[1]) : null;
};

/** Blender: `Blender [C:\work\scene.blend]` or `scene.blend - Blender 4.2` → `scene`. */
const blender: Reader = (title) => {
  const bracket = /^Blender\*?\s\[(.+\.blend)\]$/i.exec(title);
  if (bracket?.[1]) return fileStem(bracket[1]);
  const named = /^\*?(.+\.blend)\s-\sBlender\b/i.exec(title);
  return named?.[1] ? fileStem(named[1]) : null;
};

const vsCode = vsCodeFamily(/\s[-—]\sVisual Studio Code(?:\s-\sInsiders)?$/);
const cursor = vsCodeFamily(/\s[-—]\sCursor$/);
const vsCodium = vsCodeFamily(/\s[-—]\sVSCodium$/);

const JETBRAINS_APPS = [
  'idea64.exe',
  'pycharm64.exe',
  'webstorm64.exe',
  'rider64.exe',
  'clion64.exe',
  'goland64.exe',
  'phpstorm64.exe',
  'rubymine64.exe',
  'rustrover64.exe',
  'datagrip64.exe',
];

/** The apps whose titles give a name, as Settings lists them; file names in lower case. */
export const NAMED_APP_GROUPS: readonly { label: string; apps: readonly string[]; read: Reader }[] =
  [
    { label: 'Visual Studio Code', apps: ['code.exe', 'code - insiders.exe'], read: vsCode },
    { label: 'Cursor', apps: ['cursor.exe'], read: cursor },
    { label: 'VSCodium', apps: ['vscodium.exe'], read: vsCodium },
    { label: 'Visual Studio', apps: ['devenv.exe'], read: visualStudio },
    { label: 'JetBrains IDEs', apps: JETBRAINS_APPS, read: jetBrains },
    { label: 'Android Studio', apps: ['studio64.exe'], read: jetBrains },
    { label: 'Figma', apps: ['figma.exe'], read: figma },
    { label: 'Photoshop', apps: ['photoshop.exe'], read: photoshop },
    { label: 'Blender', apps: ['blender.exe'], read: blender },
  ];

const READERS: ReadonlyMap<string, Reader> = new Map(
  NAMED_APP_GROUPS.flatMap(({ apps, read }) => apps.map((app) => [app, read] as const)),
);

/** The project part of a known app's title, at most 60 characters; null when there is none. */
export function contextNameOf(app: string, title: string): string | null {
  const reader = READERS.get(app.trim().toLowerCase());
  if (!reader) return null;
  const name = reader(title.trim());
  if (!name) return null;
  const short = name.slice(0, MAX_CONTEXT_NAME).trim();
  return short === '' ? null : short;
}
