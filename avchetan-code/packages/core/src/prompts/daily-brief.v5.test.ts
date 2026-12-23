import { describe, expect, it } from 'vitest';
import { type BriefFacts, buildPrompt, SYSTEM } from './daily-brief.v5';

const facts: BriefFacts = {
  day: '2026-11-07',
  weekday: 'saturday',
  entries: [
    { time: '08:10', writtenOn: null, text: 'Walked 30 minutes' },
    { time: '23:49', writtenOn: '2026-11-08', text: 'Yesterday I swam 20 laps at the pool' },
  ],
  categories: [],
  totalMinutes: null,
  tasksDone: [],
  rolledOver: 0,
  tags: [],
  choresDone: [],
  missed: { notDone: [], partlyDone: [], choresNotTicked: [], routinesNotKept: [] },
  frictionTags: [],
  screen: null,
};

describe('daily brief prompt', () => {
  it('says an entry time is when it was written, not when it happened (audit bug 3)', () => {
    const prompt = buildPrompt(facts);

    expect(prompt).toContain('- (written at 08:10) Walked 30 minutes');
    expect(prompt).toContain(
      '- (written on 2026-11-08 at 23:49, about this day) Yesterday I swam 20 laps at the pool',
    );
    expect(SYSTEM).toContain('not when it happened');
  });

  it('gives screen time as the app’s count, for the observation only (v5)', () => {
    expect(buildPrompt(facts)).toContain('On screen (counted by the app): not recorded');
    const prompt = buildPrompt({ ...facts, screen: '5 h on screen; 40 min after 23:00' });
    expect(prompt).toContain('On screen (counted by the app): 5 h on screen; 40 min after 23:00');
    expect(SYSTEM).toContain("Don't repeat it in wentWell or needsAttention");
  });
});
