// The server runs this file as it is, so the endings are needed.
import { handleFriends } from '../server/friends.js';
import { liveDatabase } from '../server/live.js';

export const GET = (request: Request): Promise<Response> => handleFriends(request, liveDatabase());
export const POST = GET;
