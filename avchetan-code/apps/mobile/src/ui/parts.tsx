import {
  createLogger,
  describeError,
  helpSection,
  logErrorShown,
  toAppError,
} from '@avchetan/shared';
import { isConnectionError } from '@avchetan/sync';
import { router } from 'expo-router';
import { useEffect, useState } from 'react';
import { Pressable, type TextInputProps, View } from 'react-native';
import { openHelp } from '../help';
import { usePalette } from '../theme/theme';
import { Icon } from './icon';
import { Text, TextInput } from './text';

const log = createLogger('help');

const BUTTON_LOOKS = {
  normal: { frame: 'border border-line', words: 'text-ink' },
  primary: { frame: 'bg-accent', words: 'text-onAccent' },
  plain: { frame: 'border border-line', words: 'text-danger' },
  solid: { frame: 'bg-danger', words: 'text-onDanger' },
};

export function Button(props: {
  label: string;
  onPress: () => void;
  primary?: boolean;
  /**
   * Deletes, disconnects or can't be undone: red words with a bin. `solid` is the last step,
   * inside the question that asks first (docs/conventions/ui.md#buttons).
   */
  danger?: 'plain' | 'solid';
  disabled?: boolean;
  /** What TalkBack says when the visible label needs its context (*Link Figma to a project*). */
  accessibilityLabel?: string;
}) {
  const { label, onPress, primary, danger, disabled } = props;
  const palette = usePalette();
  const { frame, words } = BUTTON_LOOKS[danger ?? (primary ? 'primary' : 'normal')];
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={props.accessibilityLabel}
      accessibilityState={{ disabled: Boolean(disabled) }}
      disabled={disabled}
      onPress={onPress}
      className={`flex-row items-center gap-1.5 rounded-lg px-4 py-2.5 ${frame} ${
        disabled ? 'opacity-50' : ''
      }`}
    >
      {danger ? (
        <Icon
          name="trash"
          size={16}
          color={danger === 'solid' ? palette.onDanger : palette.danger}
        />
      ) : null}
      <Text className={`text-sm font-medium ${words}`}>{label}</Text>
    </Pressable>
  );
}

/** A danger button that asks before it does something with no Undo. */
export function AskFirst(props: {
  button: string;
  question: string;
  action: string;
  disabled?: boolean;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <Button
        danger="plain"
        label={props.button}
        disabled={props.disabled ?? false}
        onPress={() => setAsking(true)}
      />
    );
  }
  return (
    <View className="w-full gap-2 rounded-lg border border-line p-3">
      <Text accessibilityLiveRegion="polite" className="text-sm text-ink">
        {props.question}
      </Text>
      <View className="flex-row flex-wrap gap-2">
        <Button
          danger="solid"
          label={props.action}
          disabled={props.disabled ?? false}
          onPress={() => {
            setAsking(false);
            props.onConfirm();
          }}
        />
        <Button label="Cancel" onPress={() => setAsking(false)} />
      </View>
    </View>
  );
}

export function Field({ label, ...input }: TextInputProps & { label: string }) {
  const palette = usePalette();
  return (
    <View className="gap-1">
      <Text className="text-sm text-ink">{label}</Text>
      <TextInput
        accessibilityLabel={label}
        autoCapitalize="none"
        autoCorrect={false}
        placeholderTextColor={palette.inkMuted}
        className="rounded-lg border border-line bg-surfaceRaised px-3 py-2 text-sm text-ink"
        {...input}
      />
    </View>
  );
}

/** "Help" link for an error code (ERROR_HELP); nothing when the message is the whole fix. */
export function HelpLink({ code }: { code: string }) {
  // Every error shown with a Help link is in the log (docs/conventions/errors-and-logging.md).
  useEffect(() => logErrorShown(code), [code]);
  const section = helpSection(code);
  if (!section) return null;
  return (
    <Text
      accessibilityRole="link"
      className="text-accent underline"
      onPress={() => {
        openHelp(section).catch(() => log.warn('could not open help', { section }));
      }}
    >
      Help
    </Text>
  );
}

/** Opens the Setup check, which every connection error links to. */
export function SetupCheckLink() {
  return (
    <Text
      accessibilityRole="link"
      className="text-accent underline"
      onPress={() => router.push('/settings/check')}
    >
      Setup check
    </Text>
  );
}

/** Any failed action: what went wrong, and where the fix is. */
export function Failure({ error }: { error: unknown }) {
  if (!error) return null;
  const appError = toAppError(error);
  const { code } = appError;
  const { message } = describeError(appError);
  return (
    <Text accessibilityRole="alert" className="text-sm text-danger">
      {message}. <HelpLink code={code} />
      {isConnectionError(code) ? (
        <>
          {' · '}
          <SetupCheckLink />
        </>
      ) : null}
    </Text>
  );
}

export function SectionTitle({ title, alert }: { title: string; alert?: boolean | undefined }) {
  return (
    <Text
      accessibilityRole="header"
      font="heading"
      className={`bg-surface px-4 pb-2 pt-4 text-xs font-semibold uppercase tracking-wide ${
        alert ? 'text-danger' : 'text-inkMuted'
      }`}
    >
      {title}
    </Text>
  );
}

/** "Show more" under a long list (finding-and-using-data.md §9); nothing once all are shown. */
export function ShowMore(props: { shown: number; total: number; onMore: () => void }) {
  const left = props.total - props.shown;
  if (left <= 0) return null;
  return (
    <Pressable accessibilityRole="button" className="px-4 py-3" onPress={props.onMore}>
      <Text className="text-sm font-medium text-accent">Show more ({left} left)</Text>
    </Pressable>
  );
}

/** A filter chip; `menu` (the default) marks one that opens a list. */
export function Chip(props: {
  label: string;
  active: boolean;
  onPress: () => void;
  menu?: boolean;
  /** A tab of a Segments row (Plan, Insights) rather than a filter. */
  tab?: boolean;
}) {
  return (
    <Pressable
      accessibilityRole={props.tab ? 'tab' : 'button'}
      accessibilityState={{ selected: props.active }}
      className={`rounded-full border px-3 py-1.5 ${
        props.active ? 'border-accent bg-accent' : 'border-line bg-surfaceRaised'
      }`}
      onPress={props.onPress}
    >
      <Text className={`text-sm ${props.active ? 'text-onAccent' : 'text-ink'}`}>
        {props.menu === false ? props.label : `${props.label} ▾`}
      </Text>
    </Pressable>
  );
}
