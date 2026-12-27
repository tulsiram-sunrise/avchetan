import { describe, expect, it } from 'vitest';
import { workSiteOf } from './work-sites';

describe('workSiteOf', () => {
  it.each([
    ['Pull request #5 · acme/shop · GitHub - Google Chrome', 'GitHub'],
    ['Budget 2027 - Google Sheets - Personal - Microsoft\u200b Edge', 'Google Sheets'],
    ['acme/shop · GitHub and 3 more pages - Personal - Microsoft\u200b Edge', 'GitHub'],
    ['Plan - Google Docs and 1 more page - Work - Microsoft\u200b Edge', 'Google Docs'],
    ['[SHOP-12] Fix the cart - Jira — Mozilla Firefox', 'Jira'],
    ['Team notes | Notion', 'Notion'],
    ['Jira import fails · Issue #3 · GitHub - Brave', 'GitHub'],
  ])('%s', (title, site) => {
    expect(workSiteOf(title)).toBe(site);
  });

  it.each([
    'Linear algebra - Wikipedia - Google Chrome',
    'Is GitHub down? - Google Search - Google Chrome',
    'Inbox (3) - Mail - Google Chrome',
    'Pull request #5 · GitHub - Google Chrome (Incognito)',
    'Pull request #5 · GitHub - [InPrivate] - Microsoft Edge',
    'GitHub — Mozilla Firefox Private Browsing',
    '',
  ])('nothing from: %s', (title) => {
    expect(workSiteOf(title)).toBeNull();
  });
});
