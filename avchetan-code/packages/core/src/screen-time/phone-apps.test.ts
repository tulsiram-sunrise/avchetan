import { formatLocalDate } from '@avchetan/shared';
import { describe, expect, it } from 'vitest';
import type { ContextRuleInput } from '../context/rules';
import { appRuleCovers, isPhoneApp, phoneRules } from './phone-apps';
import { deviceSplitText, hourBarTop, screenHoursText, screenHourText } from './split';
import { usageGapText } from './usage-gap';

const rule = (id: string, over: Partial<ContextRuleInput>): ContextRuleInput => ({
  id,
  appPattern: 'slack.exe',
  titlePattern: null,
  projectId: 'eng',
  tagPaths: [],
  ...over,
});

describe('phone apps', () => {
  it('tells Android packages from Windows programs', () => {
    expect(['com.slack', 'com.Slack', 'org.mozilla.firefox'].every(isPhoneApp)).toBe(true);
    expect(
      ['slack.exe', 'Microsoft.Media.Player.exe', 'Unknown app', 'notepad++.exe'].some(isPhoneApp),
    ).toBe(false);
  });

  it('lets a PC program’s rule cover the phone’s app of the same name only', () => {
    expect(appRuleCovers(rule('r', {}), 'com.Slack', 'Slack')).toBe(true);
    expect(appRuleCovers(rule('r', {}), 'com.slacker', 'Slacker')).toBe(false);
    expect(appRuleCovers(rule('r', { appPattern: 'Sl*.exe' }), 'com.Slack', 'Slack')).toBe(false);
    expect(appRuleCovers(rule('r', { titlePattern: 'ops' }), 'com.Slack', 'Slack')).toBe(false);
  });

  it('puts a rule for the phone’s own app before the PC’s, and drops title rules', () => {
    const labels = { 'com.Slack': 'Slack' };
    const pc = rule('pc', {});
    const phone = rule('phone', { appPattern: 'com.Slack', projectId: 'home' });
    const title = rule('title', { appPattern: '*', titlePattern: '/.*/' });
    expect(phoneRules([pc, title], labels).map((r) => [r.id, r.appPattern])).toEqual([
      ['pc', 'slack.exe'],
      ['pc', 'com.Slack'],
    ]);
    expect(phoneRules([pc, phone], labels).map((r) => r.id)).toEqual(['pc', 'phone']);
  });
});

describe('the card’s texts', () => {
  const hour = { hour: 23, pcSec: 2400, phoneSec: 720 };

  it('names both devices only when both counted', () => {
    expect(deviceSplitText({ pcSec: 16_800, phoneSec: 5400 })).toBe(
      'PC 4 h 40 min · Phone 1 h 30 min',
    );
    expect(deviceSplitText({ pcSec: 16_800, phoneSec: 20 })).toBeNull();
  });

  it('says each hour, and draws against an hour unless both filled more', () => {
    expect(screenHourText(hour)).toBe('23:00–00:00: PC 40 min · Phone 12 min');
    expect(screenHoursText([{ hour: 1, pcSec: 0, phoneSec: 0 }, hour])).toBe(
      'Screen time by hour. 23:00–00:00: PC 40 min · Phone 12 min',
    );
    expect(hourBarTop([hour])).toBe(3600);
    expect(hourBarTop([{ ...hour, phoneSec: 3000 }])).toBe(5400);
  });

  it('tells of days the phone didn’t record, on those days only', () => {
    const gap = {
      fromMs: Date.parse('2026-03-02T09:00:00Z'),
      toMs: Date.parse('2026-03-09T09:00:00Z'),
    };
    // The dates read as the device writes them: "2 March" or "March 2".
    const written = (day: string) => formatLocalDate(day, { day: 'numeric', month: 'long' });
    expect(usageGapText(gap, '2026-03-05', 'UTC')).toBe(
      `The phone didn't record from ${written('2026-03-02')} to ${written('2026-03-09')}.`,
    );
    expect(usageGapText(gap, '2026-03-10', 'UTC')).toBeNull();
    expect(usageGapText(null, '2026-03-05', 'UTC')).toBeNull();
  });
});
