import {
  displayAppName,
  localHourOf,
  ruleSuggestionText,
  type ScreenAppTime,
  type ScreenSuggestion,
  screenDurationText,
} from '@avchetan/core';
import { useState } from 'react';
import { View } from 'react-native';
import { useProjectList } from '../queries/collections';
import { useRuleSuggestions, useUnassignedScreenTime } from '../queries/days';
import { useAction } from '../queries/entries';
import { appTimeZone } from '../services/time-zone';
import { useServices } from '../services-context';
import { AppIcon } from './app-icon';
import { Button, Failure } from './parts';
import { PickSheet } from './pick-sheet';
import { Text } from './text';

/**
 * The first rule suggestion (docs/product/screen-time.md#7-trends-patterns-and-rule-suggestions,
 * names from screen-time-projects.md §5): an app, or a folder in an editor, with more than 2 hours
 * and no project in the last 7 days. **Not this app** / **Not this name** hides it on this phone;
 * the PC keeps its own list.
 */
export function RuleSuggestion({ today }: { today: string }) {
  const suggestions = useRuleSuggestions(today);
  const hide = useAction('screen.hideSuggestion');
  // Kept here: the new rule takes the app off the list before the 7-day offer.
  const [linking, setLinking] = useState<ScreenSuggestion | null>(null);
  if (linking) {
    return (
      <View className="px-4 pb-2">
        <AssignApp
          app={linking}
          names={linking.contextName ? [linking.contextName] : []}
          projectId={linking.project?.id ?? null}
          today={today}
          onDone={() => setLinking(null)}
        />
      </View>
    );
  }
  const row = suggestions.data?.[0];
  if (!row) return null;
  const subject = row.contextName ? `"${row.contextName}"` : displayAppName(row.app, row.appName);
  return (
    <View className="gap-2 px-4 pb-2">
      <View className="flex-row items-center gap-2">
        <AppIcon app={row.app} name={displayAppName(row.app, row.appName)} />
        <Text className="flex-1 text-sm text-ink">{ruleSuggestionText(row)}</Text>
      </View>
      <View className="flex-row flex-wrap gap-2">
        <Button
          label={row.project ? `Link to ${row.project.name}` : 'Link'}
          accessibilityLabel={`Link ${subject} to ${row.project?.name ?? 'a project'}`}
          onPress={() => setLinking(row)}
        />
        <Button
          label={row.contextName ? 'Not this name' : 'Not this app'}
          accessibilityLabel={`Don't suggest ${subject} again`}
          disabled={hide.isPending}
          onPress={() => hide.mutate({ app: row.app, contextName: row.contextName })}
        />
      </View>
      <Failure error={hide.error} />
    </View>
  );
}

/** The target sheet's value for every window of the app (a name can't be empty). */
const ANY_WINDOW = '';

/**
 * **Assign to project** (screen-time-projects.md §5): for an app with names, first *Only
 * "client-site"* (a word the project recognises, in any app) or *Any Visual Studio Code window*,
 * then the project, then the offer for the last 7 days of that choice.
 */
export function AssignApp(props: {
  app: ScreenAppTime;
  /** The app's names, most first; empty for an app without any. */
  names: readonly string[];
  /** A project to choose first, from a suggestion. */
  projectId?: string | null;
  today: string;
  onDone: () => void;
}) {
  const { app, today } = props;
  const appName = displayAppName(app.app, app.appName);
  const { store } = useServices();
  const projects = useProjectList();
  const assignApp = useAction('screen.assignApp');
  const assignName = useAction('screen.assignName');
  const move = useAction('screen.moveRecent');
  const [step, setStep] = useState<'target' | 'project' | 'saving'>(
    props.names.length > 0 ? 'target' : 'project',
  );
  const [target, setTarget] = useState<string | null>(props.names[0] ?? null);
  const [projectId, setProjectId] = useState<string | null>(props.projectId ?? null);
  const [currentHour] = useState(
    () => localHourOf(Date.parse(store.clock.now()), appTimeZone()).hour,
  );
  const assign = target ? assignName : assignApp;
  const assigned = step === 'saving' && assign.isSuccess;
  const unassigned = useUnassignedScreenTime(assigned ? app.app : null, today, currentHour, target);
  const project = projects.data?.find((row) => row.id === projectId);
  const choices = projects.data ?? [];
  const subject = target ? `"${target}"` : appName;

  if (!assigned) {
    if (choices.length === 0) {
      return (
        <View className="gap-2">
          <Text className="text-sm text-inkMuted">
            No projects yet. Make one under Projects, then come back.
          </Text>
          <Button label="OK" onPress={props.onDone} />
        </View>
      );
    }
    const sheet =
      step === 'target'
        ? {
            title: 'What counts for the project?',
            options: [
              ...props.names.map((name) => ({ value: name, label: `Only "${name}", in any app` })),
              { value: ANY_WINDOW, label: `Any ${appName} window` },
            ],
            selected: target ?? ANY_WINDOW,
          }
        : step === 'project'
          ? {
              title: `Give ${subject} to`,
              options: choices.map((row) => ({ value: row.id, label: row.name })),
              selected: projectId ?? '',
            }
          : undefined;
    return (
      <View className="gap-2">
        <PickSheet
          open={sheet}
          onPick={(value) => {
            if (step === 'target') {
              setTarget(value === ANY_WINDOW ? null : value);
              setStep('project');
              return;
            }
            setProjectId(value);
            setStep('saving');
            if (target) assignName.mutate({ contextName: target, projectId: value });
            else assignApp.mutate({ app: app.app, projectId: value });
          }}
          onClose={() => {
            if (step !== 'saving') props.onDone();
          }}
        />
        {assign.isPending ? <Text className="text-sm text-inkMuted">Assigning…</Text> : null}
        <Failure error={assign.error} />
        {assign.error ? <Button label="Close" onPress={props.onDone} /> : null}
      </View>
    );
  }

  const seconds = unassigned.data ?? 0;
  const projectName = project?.name ?? 'the project';
  if (!unassigned.isSuccess) return <Failure error={unassigned.error} />;
  if (seconds < 60) {
    return (
      <View className="gap-2">
        <Text accessibilityLiveRegion="polite" className="text-sm text-ink">
          From now on, {target ? `windows with "${target}"` : appName} count for {projectName}.
        </Text>
        <Button label="OK" onPress={props.onDone} />
      </View>
    );
  }
  return (
    <View className="gap-2">
      <Text accessibilityLiveRegion="polite" className="text-sm text-ink">
        Also give the last 7 days of {target ? `${appName} on "${target}"` : appName} (
        {screenDurationText(seconds)}) to {projectName}? Only time with no project moves.
      </Text>
      <View className="flex-row gap-2">
        <Button
          primary
          label={move.isPending ? 'Moving…' : 'Yes'}
          disabled={move.isPending}
          onPress={() =>
            move.mutate(
              { app: app.app, contextName: target, projectId: projectId ?? '', today, currentHour },
              { onSuccess: props.onDone },
            )
          }
        />
        <Button label="No, from now on" disabled={move.isPending} onPress={props.onDone} />
      </View>
      <Failure error={move.error} />
    </View>
  );
}
