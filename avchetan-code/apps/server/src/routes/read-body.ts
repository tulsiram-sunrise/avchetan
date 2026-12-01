import type { Context } from 'hono';
import type { z } from 'zod';
import { ApiError } from '../api-error';
import type { AppEnv } from '../app';

/** The request's opened body (sealed.ts), checked against the route's schema. */
export function readBody<T extends z.ZodType>(c: Context<AppEnv>, schema: T): z.output<T> {
  let body: unknown;
  try {
    body = JSON.parse(new TextDecoder().decode(c.get('sealed').plaintext));
  } catch {
    body = undefined;
  }
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    throw new ApiError(400, 'validation', 'The request body is not valid', {
      issues: parsed.error.issues.length,
    });
  }
  return parsed.data;
}
