// @vitest-environment happy-dom
import { saveScreenTimeSettings } from '@avchetan/core';
import type { ClientStore } from '@avchetan/db/sqlite';
import { openTestStore, testIconPng } from '@avchetan/db/testing';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { AppServices } from '../app-services';
import { ServicesProvider } from '../services-context';
import { ScreenTimeCard } from './screen-time-card';

const DAY = '2026-12-18';

const part = (over: { app?: string; hour?: number; loggedDate?: string } = {}) => ({
  loggedDate: over.loggedDate ?? DAY,
  hour: over.hour ?? 9,
  app: over.app ?? 'Figma.exe',
  appName: 'Figma',
  projectId: null,
  tagPaths: [],
  activeSec: 3000,
  switchCount: 1,
  maxStreakSec: 600,
});

function renderCard(store: ClientStore, day = DAY, today = DAY) {
  const run = vi.fn(async () => undefined);
  const services = {
    store,
    timeZone: { current: () => 'UTC' },
    actions: { run },
  } as unknown as AppServices;
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ServicesProvider services={services}>
        <ScreenTimeCard day={day} today={today} />
      </ServicesProvider>
    </QueryClientProvider>,
  );
  return run;
}

afterEach(cleanup);

describe('ScreenTimeCard', () => {
  it('opens to projects, focus blocks and late time, and logs a block', async () => {
    const { store } = await openTestStore();
    const block = await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [
        part(),
        part({ hour: 23 }),
        part({ loggedDate: '2026-12-19', hour: 1 }),
      ]);
      return store.repos.screenTime.saveFocusBlock(tx, {
        loggedDate: DAY,
        startedAt: '2026-12-18T09:00:00.000Z',
        endedAt: '2026-12-18T09:50:00.000Z',
        activeSec: 3000,
        projectId: null,
        app: 'Figma.exe',
      });
    });
    const run = renderCard(store);

    const header = await screen.findByRole('button', { name: /Screen time · 1 h 40 min/ });
    expect(header.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(header);

    expect(screen.getByRole('button', { name: /No project, 1 h 40 min/ })).toBeTruthy();
    expect(screen.getByText('Late: 1 h 40 min after 23:00')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Log focus 09:00–09:50 as an activity' }));
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('screen.logFocusBlock', { id: block.id, timeZone: 'UTC' }),
    );
  });

  it('shows a line instead of the bars on a folded day, and the rest as before', async () => {
    const { store } = await openTestStore();
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [part(), part({ hour: 23 })]);
      await store.repos.screenTime.foldDay(tx, DAY);
    });
    renderCard(store, DAY, '2027-03-25');

    fireEvent.click(await screen.findByRole('button', { name: /Screen time · 1 h 40 min/ }));

    expect(screen.getByText('Hours are kept for 90 days.')).toBeTruthy();
    expect(screen.queryByRole('img', { name: /Screen time by hour/ })).toBeNull();
    expect(screen.getByRole('button', { name: /No project, 1 h 40 min/ })).toBeTruthy();
    expect(screen.getByText('Late: 50 min after 23:00')).toBeTruthy();
  });

  it('shows the PC’s and the phone’s part, by hour and in the app list', async () => {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        part(),
        { ...part({ app: 'com.slack' }), appName: 'Slack', activeSec: 1800 },
      ]),
    );
    renderCard(store);
    fireEvent.click(await screen.findByRole('button', { name: /Screen time · 1 h 20 min/ }));
    expect(screen.getByText('PC 50 min · Phone 30 min')).toBeTruthy();
    expect(screen.getByRole('img', { name: /09:00–10:00: PC 50 min · Phone 30 min/ })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /No project, 1 h 20 min/ }));
    const phone = screen.getByRole('list', { name: 'Phone apps in No project' });
    expect(phone.textContent).toContain('Slack');
    expect(phone.textContent).not.toContain('Figma');
  });

  it('shows each app’s icon, or its first letter', async () => {
    const { store } = await openTestStore();
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [
        part(),
        { ...part({ app: 'com.slack' }), appName: 'Slack' },
      ]);
      await store.repos.appIcons.save(tx, 'com.slack', testIconPng('a'));
    });
    renderCard(store);
    fireEvent.click(await screen.findByRole('button', { name: /Screen time ·/ }));
    fireEvent.click(screen.getByRole('button', { name: /No project,/ }));
    const slack = screen.getByText('Slack').closest('li');
    await waitFor(() => expect(slack?.querySelector('img')?.src).toContain(testIconPng('a')));
    const figma = screen.getByText('Figma').closest('li');
    expect(figma?.querySelector('img')).toBeNull();
    expect(figma?.textContent).toMatch(/^FFigma/);
  });

  it('asks before ignoring an app', async () => {
    const { store } = await openTestStore();
    await store.write((tx) => store.repos.screenTime.addTime(tx, [part()]));
    const run = renderCard(store);

    fireEvent.click(await screen.findByRole('button', { name: /Screen time/ }));
    fireEvent.click(screen.getByRole('button', { name: /No project/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Ignore Figma' }));

    expect(run).not.toHaveBeenCalled();
    expect(
      screen.getByText(/past screen time and goals are deleted on all your devices/),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Ignore and delete' }));
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('screen.ignoreApp', { app: 'Figma.exe', appName: 'Figma' }),
    );
  });

  it('shows today’s goals without opening the card, not on another day or when turned off', async () => {
    const { store } = await openTestStore();
    const goal = { subject: 'total', direction: 'at_most', minutes: 30 } as const;
    await store.write(async (tx) => {
      await store.repos.screenTime.addTime(tx, [part(), part({ loggedDate: '2026-12-17' })]);
      await store.repos.screenGoals.save(tx, { ...goal, devices: 'all' });
      await store.repos.screenGoals.save(tx, { ...goal, devices: 'pc', onCard: false });
    });
    renderCard(store);
    const goals = await screen.findByRole('list', { name: 'Goals' });
    expect(goals.textContent).toBe('!All screens50 of 30 min, 20 min over');
    cleanup();

    renderCard(store, '2026-12-17');
    await screen.findByRole('button', { name: /Screen time ·/ });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByRole('list', { name: 'Goals' })).toBeNull();
  });

  it('sets a goal from an app’s line, and changes the one it has', async () => {
    const { store } = await openTestStore();
    await store.write((tx) => store.repos.screenTime.addTime(tx, [part()]));
    const open = async () => {
      fireEvent.click(await screen.findByRole('button', { name: /Screen time ·/ }));
      fireEvent.click(screen.getByRole('button', { name: /No project,/ }));
    };
    const run = renderCard(store);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Set a goal for Figma' }));
    fireEvent.change(screen.getByRole('spinbutton', { name: 'hours' }), { target: { value: '0' } });
    const saveButton = screen.getByRole('button', { name: 'Save goal' }) as HTMLButtonElement;
    expect(saveButton.disabled).toBe(true);
    fireEvent.change(screen.getByRole('spinbutton', { name: 'minutes' }), {
      target: { value: '45' },
    });
    fireEvent.click(saveButton);
    const about = { subject: 'app', app: 'Figma.exe', appName: 'Figma' } as const;
    const goal = { ...about, direction: 'at_most', minutes: 45 } as const;
    await waitFor(() => expect(run).toHaveBeenCalledWith('screen.saveGoal', { goal }));
    cleanup();

    const { id } = await store.write((tx) => store.repos.screenGoals.save(tx, goal));
    const again = renderCard(store);
    await open();
    fireEvent.click(await screen.findByRole('button', { name: 'Change the goal for Figma' }));
    fireEvent.click(screen.getByRole('radio', { name: 'At least' }));
    fireEvent.click(screen.getByRole('button', { name: 'Save goal' }));
    await waitFor(() =>
      expect(again).toHaveBeenCalledWith('screen.saveGoal', {
        goal: { ...goal, direction: 'at_least' },
        replaces: id,
      }),
    );
  });

  it('assigns a name to a project and says so to a screen reader', async () => {
    const { store } = await openTestStore();
    const project = await store.write((tx) =>
      store.repos.projects.create(tx, { name: 'Client Site' }),
    );
    const named = { app: 'Code.exe', appName: 'Visual Studio Code', contextName: 'client-site' };
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [
        { ...part(), ...named },
        // A finished day, so the 7-day offer has time to move whatever the clock's hour is.
        { ...part({ loggedDate: '2026-12-17' }), ...named },
      ]),
    );
    const run = renderCard(store);

    fireEvent.click(await screen.findByRole('button', { name: /Screen time/ }));
    fireEvent.click(screen.getByRole('button', { name: /No project/ }));
    expect(screen.getByText(/client-site 50 min/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Assign Visual Studio Code/ }));

    expect(
      (screen.getByRole('radio', { name: /Only "client-site", in any app/ }) as HTMLInputElement)
        .checked,
    ).toBe(true);
    fireEvent.change(await screen.findByRole('combobox', { name: /Give "client-site" to/ }), {
      target: { value: project.id },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Assign' }));

    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('screen.assignName', {
        contextName: 'client-site',
        projectId: project.id,
      }),
    );
    const offer = await screen.findByRole('status');
    expect(offer.textContent).toMatch(
      /Also give the last 7 days of Visual Studio Code on "client-site"/,
    );
  });

  it('shows nothing on a day without screen time, and “off” only on today', async () => {
    const { store } = await openTestStore();
    await saveScreenTimeSettings(store, { offered: true });

    renderCard(store, '2026-12-17');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByLabelText('Screen time')).toBeNull();
    cleanup();

    renderCard(store);
    expect(await screen.findByText('Screen time is off.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Turn on' })).toBeTruthy();
  });

  it('suggests linking an app with over 2 hours and no project, on today only', async () => {
    const { store } = await openTestStore();
    await store.write((tx) =>
      store.repos.screenTime.addTime(tx, [part(), part({ hour: 10 }), part({ hour: 11 })]),
    );
    const run = renderCard(store);

    expect(
      await screen.findByText(
        'You spent 2 h 30 min in Figma in the last 7 days. Link it to a project?',
      ),
    ).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: "Don't suggest Figma again" }));
    await waitFor(() =>
      expect(run).toHaveBeenCalledWith('screen.hideSuggestion', {
        app: 'Figma.exe',
        contextName: null,
      }),
    );
    // Focus goes to the line that says so, not to nowhere.
    const said = await screen.findByText("Avchetan won't suggest Figma again.");
    await waitFor(() => expect(document.activeElement).toBe(said));
    fireEvent.click(screen.getByRole('button', { name: 'Link Figma to a project' }));
    expect(await screen.findByText(/No projects yet/)).toBeTruthy();
    cleanup();

    renderCard(store, '2026-12-17');
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(screen.queryByText(/Link it to a project/)).toBeNull();
  });
});
