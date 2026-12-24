import { describe, expect, it } from 'vitest';
import { type ContextRuleInput, matchRules, type RuleMatch } from '../context/rules';
import type { ExtractionVocabulary } from './input';
import { type NormalizeContext, normalizeExtraction } from './normalize';
import type { ExtractionResult } from './schema';

/** A capture-box entry's project from window rules (screen-time-projects.md §1). */

const vocabulary: ExtractionVocabulary = {
  categories: [],
  categoryAliases: [],
  projects: [
    { id: 'engineering', name: 'Engineering', description: null },
    { id: 'client-site', name: 'Client site', description: null },
  ],
  tagPaths: [],
  entityNames: [],
  corrections: [],
};

const result: ExtractionResult = {
  activities: [],
  tasks: [
    {
      title: 'Fix the header',
      notes: null,
      dueDate: null,
      category: null,
      project: null,
      inferredTags: [],
      forPerson: null,
      waitingOn: null,
      remindAt: null,
    },
  ],
  newCategory: null,
  logTags: [],
  entities: [],
  choresDone: [],
  skip: null,
};

function projectFor(ruleMatches: RuleMatch[]): string | null {
  const context: NormalizeContext = {
    rawLog: {
      id: 'log-1',
      capturedAt: '2026-12-24T10:00:00.000Z',
      capturedTz: 'UTC',
      context: { app: 'Code.exe', rule_matches: ruleMatches },
    },
    vocabulary,
    llmMayCreate: 'auto',
    model: 'groq:test-model',
    version: 1,
  };
  return normalizeExtraction(result, context).tasks[0]?.projectId ?? null;
}

const rules: ContextRuleInput[] = [
  { id: 'old', appPattern: 'Code.exe', titlePattern: null, projectId: 'engineering', tagPaths: [] },
  {
    id: 'new',
    appPattern: '*',
    titlePattern: 'client-site',
    projectId: 'client-site',
    tagPaths: [],
  },
];
const window = {
  app: 'Code.exe',
  app_name: 'Visual Studio Code',
  window_title: 'header.tsx — client-site — Visual Studio Code',
};

describe('an entry captured with window rules', () => {
  it('gets the most specific rule’s project, not the oldest one’s', () => {
    expect(projectFor(matchRules(window, rules))).toBe('client-site');
  });

  it('gets the app’s default project when no title part matches', () => {
    const other = { ...window, window_title: 'notes.md — side-thing — Visual Studio Code' };
    expect(projectFor(matchRules(other, rules))).toBe('engineering');
  });

  it('keeps what it was given when saved before v0.8.1', () => {
    const stored = rules.map((rule) => ({
      rule_id: rule.id,
      project_id: rule.projectId,
      tag_paths: [],
    }));
    expect(projectFor(stored)).toBe('engineering');
  });
});
