import { env } from 'node:process';
// The server runs this file as it is, so the ending is needed.
import { handle, redisStore } from '../server/leaderboard.js';

const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
const store = url && token ? redisStore(url, token) : null;

export const GET = (request: Request): Promise<Response> => handle(request, store);
export const POST = GET;
