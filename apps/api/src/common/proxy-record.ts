/**
 * How long a desktop stays dialable after its last sign of life. The viewer's
 * keepalive renews it every minute, so it only runs out once nobody is there.
 */
export const PROXY_RECORD_TTL_SEC = 3600;

/** What the connection-proxy dials a session from, credentials included. */
export const proxyRecordKey = (kasmId: string) => `asha:proxy:session:${kasmId}`;

/**
 * The owner has this session's desktop open right now. Written by the proxy every
 * minute the stream stays up, with the sign-in (`sid`) that opened it.
 */
export const openStreamKey = (kasmId: string) => `asha:proxy:open:${kasmId}`;

/** The live guacd connection of a session, which an observer joins. Written by the proxy. */
export const guacJoinKey = (kasmId: string) => `asha:proxy:guac:${kasmId}`;
