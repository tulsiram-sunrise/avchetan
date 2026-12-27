import type { ScreenBucket } from '@avchetan/db/sqlite';
import { describe, expect, it } from 'vitest';
import { summarizeScreenDay } from './day';
import { topScreenApps } from './top-apps';

const DAY = '2026-10-26';
const bucket = (app: string, appName: string, activeSec: number, projectId: string | null = null) =>
  ({
    loggedDate: DAY,
    hour: 9,
    app,
    appName,
    activeSec,
    projectId,
    contextName: null,
  }) as unknown as ScreenBucket;
const day = (...buckets: ScreenBucket[]) => summarizeScreenDay(DAY, buckets, [], new Set());

describe('topScreenApps', () => {
  it('adds an app up over its projects, most used first', () => {
    const top = topScreenApps(
      day(
        bucket('Figma.exe', 'Figma', 900),
        bucket('Code.exe', 'Code', 600, 'project-a'),
        bucket('code.exe', 'Code', 600),
        bucket('com.example.maps', 'Maps', 300),
      ),
      2,
    );
    expect(top.map(({ name, activeSec }) => [name, activeSec])).toEqual([
      ['Code', 1200],
      ['Figma', 900],
    ]);
  });

  it('names the phone only for an app that is there twice, and skips under a minute', () => {
    const top = topScreenApps(
      day(
        bucket('Slack.exe', 'Slack', 900),
        bucket('com.slack', 'Slack', 600),
        bucket('com.example.maps', 'Maps', 300),
        bucket('com.example.clock', 'Clock', 59),
      ),
      5,
    );
    expect(top.map(({ name }) => name)).toEqual(['Slack', 'Slack (phone)', 'Maps']);
  });
});
