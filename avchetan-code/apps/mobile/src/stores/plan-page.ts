import type { PlanPage } from '@avchetan/core';
import type { LocalDate } from '@avchetan/shared';
import { create } from 'zustand';

/** What `/plan` was typed with, until *Plan my day* takes it. Never in the page's address. */
export const usePlanWords = create<{ words: string | null }>(() => ({ words: null }));

export function takePlanWords(): string | null {
  const { words } = usePlanWords.getState();
  if (words !== null) usePlanWords.setState({ words: null });
  return words;
}

/** What the page was opened for. */
export type PlanPageFor = { day: LocalDate; replan: boolean };

let kept: (PlanPageFor & { page: PlanPage }) | null = null;

/** Called as the page closes. The app lock closes it too, and then it must come back as it was. */
export function keepPlanPage(opened: PlanPageFor, page: PlanPage, locked: boolean): void {
  kept = locked ? { ...opened, page } : null;
}

export function takeKeptPlanPage({ day, replan }: PlanPageFor): PlanPage | null {
  const page = kept?.day === day && kept.replan === replan ? kept.page : null;
  kept = null;
  return page;
}
