/**
 * Work sites a browser's title can name (docs/product/screen-time-goals.md §3), for suggesting a
 * recognition word. Only sites used for work: no mail, chat, video, bank or health site belongs
 * here, as a name on this list is kept with its minutes for 7 days on this PC.
 */
export const WORK_SITES = [
  'GitHub',
  'GitLab',
  'Bitbucket',
  'Jira',
  'Confluence',
  'Linear',
  'Notion',
  'Trello',
  'Asana',
  'Figma',
  'Miro',
  'Google Docs',
  'Google Sheets',
  'Google Slides',
  'Stack Overflow',
] as const;

const SITES: ReadonlyMap<string, string> = new Map(
  WORK_SITES.map((site) => [site.toLowerCase(), site]),
);

/** Incognito, InPrivate and Firefox's private windows say so in their titles. */
const PRIVATE_WINDOW = /\b(?:incognito|inprivate|private browsing)\b/i;

/** Edge counts the window's other tabs after the page's title. */
const MORE_PAGES = / and \d+ more pages?$/i;

/**
 * The listed site a browser title names, as a part of its own (`Pull request #5 · GitHub - Google
 * Chrome`), so *Linear algebra* isn't Linear. The last one wins: sites put their name at the end.
 * Null for any other page and for private windows. The title itself is never kept.
 */
export function workSiteOf(title: string): string | null {
  if (PRIVATE_WINDOW.test(title)) return null;
  const parts = title.split(/\s+[-–—|·•]\s+/);
  for (const part of parts.reverse()) {
    const site = SITES.get(part.trim().replace(MORE_PAGES, '').toLowerCase());
    if (site) return site;
  }
  return null;
}
