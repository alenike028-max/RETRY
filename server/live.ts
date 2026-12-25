import { env } from 'node:process';
import { type Database, redisDatabase } from './database.js';

/** The database of the published site, or null when none is connected. */
export function liveDatabase(): Database | null {
  const url = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;
  return url && token ? redisDatabase(url, token) : null;
}
