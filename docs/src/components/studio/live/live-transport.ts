import { trysteroTransport } from '@/lib/tavola/adapters/trystero';
import { LIVE_TURN } from './live-ice';
import { LIVE_RELAYS } from './live-relays';

/** The connection of one live session: Trystero, over the relays and TURN servers this site uses. */
export const liveTransport = (room: string, secret: string) => trysteroTransport(room, secret, { relayUrls: LIVE_RELAYS, turnConfig: LIVE_TURN });
