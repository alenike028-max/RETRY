// The server runs this file as it is, so the endings are needed.
import { handleAccount } from '../server/accounts.js';
import { liveDatabase } from '../server/live.js';

export const GET = (request: Request): Promise<Response> => handleAccount(request, liveDatabase());
export const POST = GET;
