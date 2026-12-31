import { teachRequestSchema } from '@avchetan/sync/protocol';
import { Hono } from 'hono';
import { ApiError } from '../api-error';
import type { AppDeps, AppEnv } from '../app';
import { readBody } from './read-body';

/** `POST /v2/teach`: the hub turns a wish into a recipe for a device in `hub` mode. */
export function teachRoutes({ teach }: AppDeps) {
  return new Hono<AppEnv>().post('/teach', async (c) => {
    if (!teach)
      throw new ApiError(503, 'teach_needs_model', 'This server has no model for teaching');
    return c.json(await teach(readBody(c, teachRequestSchema)));
  });
}
