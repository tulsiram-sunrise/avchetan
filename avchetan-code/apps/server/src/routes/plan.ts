import { planRequestSchema } from '@avchetan/sync/protocol';
import { Hono } from 'hono';
import { ApiError } from '../api-error';
import type { AppDeps, AppEnv } from '../app';
import { readBody } from './read-body';

/** `POST /v2/plan`: the hub reads what was typed for a plan, for a device in `hub` mode. */
export function planRoutes({ plan }: AppDeps) {
  return new Hono<AppEnv>().post('/plan', async (c) => {
    if (!plan) throw new ApiError(503, 'plan_needs_model', 'This server has no model for planning');
    return c.json(await plan(readBody(c, planRequestSchema)));
  });
}
