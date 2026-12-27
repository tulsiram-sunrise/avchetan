import {
  focusTimesText,
  ON_SCREEN_HEADING,
  screenDurationText,
  type UnloggedProject,
  unloggedText,
} from '@avchetan/core';
import { useUnloggedTime } from '../queries/brief';
import { useAction } from '../queries/organize';
import { useServices } from '../services-context';
import { ActionError, QuietButton } from './ui';

/** "You wrote" and "It looks like" over the brief's parts, as in Ask (v0.7.0). */
export const PART_HEADING = 'text-xs font-semibold text-ink-muted';

/**
 * **On screen** in the brief: the line saved with it, then, live from this device's own data, the
 * projects with time that was never logged (docs/product/screen-time-goals.md §2).
 */
export function OnScreen(props: { day: string; text: string | null }) {
  const unlogged = useUnloggedTime(props.day).data ?? [];
  if (!props.text && unlogged.length === 0) return null;
  return (
    <>
      <h3 className={PART_HEADING}>{ON_SCREEN_HEADING}</h3>
      {props.text ? <p className="text-sm">{props.text}</p> : null}
      {unlogged.length > 0 ? (
        <ul aria-label="Time not logged" className="flex flex-col gap-2 text-sm">
          {unlogged.map((project) => (
            <Unlogged key={project.projectId} project={project} />
          ))}
        </ul>
      ) : null}
    </>
  );
}

function Unlogged({ project }: { project: UnloggedProject }) {
  const { timeZone } = useServices();
  const log = useAction('screen.logFocusBlock');
  const zone = timeZone.current();
  return (
    <li className="flex flex-col gap-1">
      <span>{unloggedText(project)}</span>
      {project.blocks.map((block) => {
        const times = focusTimesText(block, zone);
        return (
          <div key={block.id} className="flex items-center gap-3 pl-4">
            <span>
              {times} <span className="text-ink-muted">{screenDurationText(block.activeSec)}</span>
            </span>
            <QuietButton
              label={`Log ${project.name}, ${times}, as an activity`}
              disabled={log.isPending}
              onClick={() => log.mutate({ id: block.id, timeZone: zone })}
            >
              Log
            </QuietButton>
          </div>
        );
      })}
      <ActionError errors={[log.error]} />
    </li>
  );
}
