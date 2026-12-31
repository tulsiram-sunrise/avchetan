import { MAX_TEACH_CHARS, type TeachReply, teachReplySchema } from '@avchetan/shared';
import { z } from 'zod';

/**
 * `POST /v2/command`: the hub's answers model reads what was typed after `/` as a command.
 * Only the typed words and earlier confirmed readings travel, never entries (command-mode.md).
 */
export const commandRequestSchema = z.object({
  input: z.string().trim().min(1).max(500),
  examples: z
    .array(
      z.object({
        input: z.string().max(500),
        command: z.string().max(40),
        text: z.string().max(500),
      }),
    )
    .max(20)
    .default([]),
});
export type HubCommandRequest = z.input<typeof commandRequestSchema>;
export type HubCommandRequestParsed = z.output<typeof commandRequestSchema>;

/** `command` is null when the words mean no command; the device checks it against its list. */
export const commandResponseSchema = z.object({
  command: z.string().max(40).nullable(),
  text: z.string().max(500),
});
export type HubCommandResponse = z.infer<typeof commandResponseSchema>;

/**
 * `POST /v2/teach`: the hub's answers model turns a wish into a recipe for the person to check
 * (teach-avchetan.md §3). Only the typed words travel; the device matches category, project and
 * page names itself.
 */
export const teachRequestSchema = z.object({
  input: z.string().trim().min(1).max(MAX_TEACH_CHARS),
});
export type HubTeachRequest = z.infer<typeof teachRequestSchema>;

export const teachResponseSchema = teachReplySchema;
export type HubTeachResponse = TeachReply;
