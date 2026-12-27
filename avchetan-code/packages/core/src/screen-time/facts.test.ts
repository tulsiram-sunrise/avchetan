import { openTestStore } from '@avchetan/db/testing';
import { describe, expect, it } from 'vitest';
import { PERIOD_WORDS } from '../analysis/question-facts';
import { type ScreenTotals, screenFactsText, screenTotals } from './facts';
import { isPlainScreenQuestion, screenAnswer, screenQuestionOf } from './questions';

const part = (over: { loggedDate?: string; hour?: number; app?: string; seconds?: number }) => ({
  loggedDate: over.loggedDate ?? '2026-12-15',
  hour: over.hour ?? 10,
  app: over.app ?? 'Figma.exe',
  appName: over.app === 'Code.exe' ? 'Visual Studio Code' : 'Figma',
  projectId: null,
  tagPaths: [],
  activeSec: over.seconds ?? 3600,
  switchCount: 1,
  maxStreakSec: 600,
});

describe('screenTotals', () => {
  it('adds the period up, with each night until 04:00 the next morning', async () => {
    const { store } = await openTestStore();
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [
        part({ hour: 10 }),
        part({ hour: 23, seconds: 1800 }),
        part({ loggedDate: '2026-12-16', hour: 1, seconds: 1200 }),
        part({ loggedDate: '2026-12-16', hour: 9, app: 'Code.exe', seconds: 9000 }),
        // The night before the period, and after it: neither counts.
        part({ loggedDate: '2026-12-15', hour: 2, seconds: 600 }),
        part({ loggedDate: '2026-12-17', hour: 23, seconds: 600 }),
      ]);
      await store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: '2026-12-16',
        startedAt: '2026-12-16T09:00:00.000Z',
        endedAt: '2026-12-16T10:30:00.000Z',
        activeSec: 5400,
        projectId: null,
        app: 'Code.exe',
      });
    });

    const totals = await screenTotals(store, '2026-12-15', '2026-12-16');

    expect(totals.totalSec).toBe(3600 + 1800 + 1200 + 9000 + 600);
    expect(totals.lateNights).toEqual([{ night: '2026-12-15', activeSec: 3000 }]);
    expect(totals.apps.map((app) => app.appName)).toEqual(['Visual Studio Code', 'Figma']);
    expect(totals.focus).toEqual({
      count: 1,
      longestSec: 5400,
      longestProject: null,
      longestApp: 'Code',
    });
  });
});

const totals: ScreenTotals = {
  from: '2026-12-15',
  to: '2026-12-15',
  totalSec: 18_600,
  devices: { pcSec: 18_600, phoneSec: 0 },
  projects: [
    { projectId: 'p', name: 'Engineering', activeSec: 7800 },
    { projectId: null, name: 'No project', activeSec: 10_800 },
  ],
  apps: [{ app: 'Figma.exe', appName: 'Figma', activeSec: 10_800 }],
  focus: { count: 2, longestSec: 5700, longestProject: null, longestApp: 'Figma' },
  lateNights: [{ night: '2026-12-15', activeSec: 2400 }],
  lateSec: 2400,
};

describe('screenFactsText', () => {
  it('names apps only for a model on this PC', () => {
    expect(screenFactsText(totals, { apps: false })).toBe(
      '5 h 10 min on screen; Engineering 2 h 10 min, No project 3 h; 2 focus blocks (longest 1 h 35 min); 40 min after 23:00',
    );
    expect(screenFactsText(totals, { apps: true })).toBe(
      '5 h 10 min on screen; Engineering 2 h 10 min, No project 3 h; apps: Figma 3 h; 2 focus blocks (longest 1 h 35 min, Figma); 40 min after 23:00',
    );
  });

  it('names the devices when the phone counted too, and says which app is the phone’s', () => {
    const both = {
      ...totals,
      totalSec: 22_200,
      devices: { pcSec: 16_800, phoneSec: 5400 },
      apps: [...totals.apps, { app: 'com.slack', appName: 'Slack', activeSec: 5400 }],
    };
    expect(screenFactsText(both, { apps: true })).toMatch(
      /^6 h 10 min on screens: PC 4 h 40 min, phone 1 h 30 min; Engineering .*Slack \(phone\) 1 h 30 min/,
    );
    const phoneOnly = { ...totals, totalSec: 5400, devices: { pcSec: 0, phoneSec: 5400 } };
    expect(screenFactsText(phoneOnly, { apps: false })).toMatch(/^1 h 30 min on the phone; /);
  });

  it('is null for a period with no screen time', () => {
    const none = { ...totals, totalSec: 0, focus: { ...totals.focus, count: 0 } };
    expect(screenFactsText(none, { apps: true })).toBeNull();
  });
});

describe('screen questions', () => {
  const known = {
    apps: [{ app: 'Code.exe', appName: 'Visual Studio Code' }],
    projects: [{ id: 'p', name: 'Engineering' }],
    otherTopic: false,
  };
  const of = (question: string, otherTopic = false) =>
    screenQuestionOf(question, { ...known, otherTopic });

  it('finds the total, an app or a project', () => {
    expect(of('How much screen time this week?')).toEqual({ kind: 'total' });
    expect(of('how long was I on my PC today')).toEqual({ kind: 'total' });
    expect(of('How long was I in Visual Studio Code this week?')).toMatchObject({ kind: 'app' });
    expect(of('How long on Engineering last week?')).toEqual({
      kind: 'project',
      projectId: 'p',
      name: 'Engineering',
    });
  });

  it('leaves other questions alone', () => {
    // "work" is logged work: question-facts answers it.
    expect(of('how long did I work on Engineering today', true)).toBeNull();
    expect(of('how long was the code review today')).toBeNull();
    expect(of('what did I do on Engineering today')).toBeNull();
  });

  it('answers by code only when the question asks just the number', () => {
    const plain = (question: string) => {
      const asked = of(question);
      return asked !== null && isPlainScreenQuestion(question, asked, PERIOD_WORDS);
    };
    expect(plain('How much screen time did I have today?')).toBe(true);
    expect(plain('How long was I in Visual Studio Code this week?')).toBe(true);
    expect(plain('was my screen time today more than usual?')).toBe(false);
    expect(plain('why so much screen time today?')).toBe(false);
  });

  it('takes the phone for a screen, but not a phone call', () => {
    expect(of('how long was I on my phone today')).toEqual({ kind: 'total' });
    expect(of('how long was I on my phone call with Kabir')).toBeNull();
  });

  it('adds the PC’s and the phone’s app of one name, saying each part', () => {
    const slack = {
      ...totals,
      apps: [
        { app: 'slack.exe', appName: 'Slack', activeSec: 3600 },
        { app: 'com.slack', appName: 'Slack', activeSec: 1800 },
      ],
    };
    const period = { label: 'today', from: '2026-12-15', to: '2026-12-15' };
    expect(screenAnswer({ kind: 'app', app: 'slack.exe', name: 'Slack' }, period, slack)).toBe(
      'Slack, today (2026-12-15): 1 h 30 min on screens: PC 1 h, phone 30 min.',
    );
    const phoneOnly = { ...totals, apps: slack.apps.slice(1) };
    expect(screenAnswer({ kind: 'app', app: 'com.slack', name: 'Slack' }, period, phoneOnly)).toBe(
      'Slack, today (2026-12-15): 30 min on the phone.',
    );
  });

  it('says plainly when an app had no time', () => {
    const period = { label: 'today', from: '2026-12-15', to: '2026-12-15' };
    expect(
      screenAnswer({ kind: 'app', app: 'Code.exe', name: 'Visual Studio Code' }, period, totals),
    ).toBe('Visual Studio Code, today (2026-12-15): no screen time recorded.');
  });
});
