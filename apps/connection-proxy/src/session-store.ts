import { FILE_TRANSFER_AUDIT_KEY, type FileTransferEvent } from '@asha/events';
import { createLogger } from '@asha/logger';
import Redis from 'ioredis';
import type { StreamMode } from './auth.js';
import { proxyEnv } from './env.js';

const log = createLogger('proxy:session-store');

export interface SessionRecord {
  sessionId: string;
  kasmId: string;
  orgId: string;
  /** Null while the session is an unclaimed staged pool session. */
  userId: string | null;
  protocol: 'KASMVNC' | 'RDP' | 'VNC' | 'SSH';
  /** Internal host:port of the running container, set by the agent. */
  internalHost?: string;
  internalPort?: number;
  status: string;
  /**
   * Protocol credentials, set by the agent when the container is ready.
   * SSH: the agent generates an ephemeral keypair per session (or a password)
   * and injects the public key / password into the container at launch.
   * RDP/VNC: forwarded to guacd as connection parameters.
   */
  sshUser?: string;
  sshPassword?: string;
  sshPrivateKey?: string;
  rdpUser?: string;
  rdpPassword?: string;
  /** RDP security mode for guacd (any | nla | nla-ext | tls | rdp | vmconnect). */
  security?: string;
  /**
   * Keyboard layout of the machine at the other end, in guacd's naming
   * (`de-de-qwertz`), from the Server row the API opened this session against.
   * Absent for a container desktop, and absent on records written before the
   * column existed — both then fall back to GUAC_RDP_SERVER_LAYOUT.
   */
  keyboardLayout?: string;
  /**
   * RemoteApp (RDS published application) to launch instead of a full desktop.
   * When set, guacd starts the app via the RDP `remote-app` parameters.
   */
  remoteApp?: string;
  remoteAppDir?: string;
  remoteAppArgs?: string;
  /**
   * The workspace's file-transfer switches for the ASHA drive. Absent on a
   * direct server connection and on records written before the field existed:
   * both mean allowed, which is the default a workspace starts with.
   */
  fileTransfer?: { upload?: boolean; download?: boolean };
}

const REDIS_KEY = (kasmId: string) => `asha:proxy:session:${kasmId}`;
const GUAC_KEY = (kasmId: string) => `asha:proxy:guac:${kasmId}`;
/** A guacd connection stays joinable for as long as the session record lives. */
const GUAC_TTL_SEC = 3600;
/**
 * The API's record of an open observation window, written before it mints a
 * watch token and deleted when the observation stops. The proxy only reads it:
 * it is the one channel through which a stop reaches a stream already running.
 */
const WATCH_KEY = (kasmId: string) => `asha:obs:watch:${kasmId}`;

/**
 * The API's record of an admin's live control grant — a support session where
 * an administrator shares keyboard/mouse. Kept apart from the observation window
 * on purpose: the user ending control must close the admin's input at once, even
 * while an observer is still watching, so the two are revoked independently.
 */
const CONTROL_KEY = (kasmId: string) => `asha:obs:control:${kasmId}`;

/**
 * The owner's desktop is open right now. The API's idle reaper reads it before it
 * ends a session whose viewer has stopped sending keepalives.
 */
const OPEN_KEY = (kasmId: string) => `asha:proxy:open:${kasmId}`;
/** Outlives a missed report or two, and the gap while a viewer redials. */
const OPEN_TTL_SEC = 180;

/** Tunnel tickets already used. Has to outlive the ticket itself (60 s). */
const TICKET_KEY = (jti: string) => `asha:proxy:ticket:${jti}`;
const TICKET_TTL_SEC = 120;
/** How long the API writes a session record for; an open tunnel renews it. */
const SESSION_TTL_SEC = 3600;

/** Most transfer entries kept waiting for the API; older ones are dropped. */
const TRANSFER_AUDIT_CAP = 10_000;

/**
 * The part of the store the guacd bridge needs: the connection uuid guacd hands
 * out in `ready`, which a second viewer selects to JOIN the live connection
 * instead of opening a second logon on the target.
 */
export interface GuacUuidStore {
  getGuacUuid(kasmId: string): Promise<string | null>;
  setGuacUuid(kasmId: string, uuid: string): Promise<void>;
  clearGuacUuid(kasmId: string, uuid: string): Promise<void>;
}

/** The part of the store a watched or controlled stream needs, to know it may continue. */
export interface WatchRecordStore {
  isWatchActive(kasmId: string): Promise<boolean | null>;
  /**
   * Whether the grant behind THIS socket's mode still stands: the observation
   * window for a view socket, the control grant for a control socket. `null` on
   * a Redis outage — never a stop, or a blip would drop every stream.
   */
  isGrantActive(kasmId: string, mode: StreamMode): Promise<boolean | null>;
}

/** The part of the store an owner's stream reports itself open to. */
export interface OpenStreamStore {
  markStreamOpen(kasmId: string, sid: string): Promise<void>;
}

export class SessionStore implements GuacUuidStore, WatchRecordStore, OpenStreamStore {
  private redis: Redis;
  /** In-process short-lived cache to reduce Redis round-trips under high concurrency. */
  private cache = new Map<string, { record: SessionRecord; expiresAt: number }>();

  constructor() {
    this.redis = new Redis(proxyEnv.redisUrl, { maxRetriesPerRequest: 3, lazyConnect: true });
    this.redis.on('error', (e) => log.warn({ err: e.message }, 'redis error'));
    // Keep `healthy` in sync with the LIVE connection so /health (and any
    // healthcheck consuming it) reflects a Redis drop, not just the initial
    // connect. Previously `healthy` only ever flipped true once in connect().
    this.redis.on('ready', () => {
      this.healthy = true;
    });
    this.redis.on('close', () => {
      this.healthy = false;
    });
    this.redis.on('end', () => {
      this.healthy = false;
    });
  }

  private healthy = false;

  async connect(): Promise<void> {
    try {
      await this.redis.connect();
      this.healthy = true;
    } catch (e) {
      log.warn({ err: (e as Error).message }, 'redis connect failed — session lookups will return null');
    }
  }

  isHealthy(): boolean {
    return this.healthy;
  }

  async get(kasmId: string): Promise<SessionRecord | null> {
    const cached = this.cache.get(kasmId);
    if (cached && cached.expiresAt > Date.now()) return cached.record;

    // Bounded poll: the agent writes the proxy record when the session reaches
    // RUNNING, but a viewer can open the WebSocket a few hundred ms before that
    // write lands (the session-list poll sees the kasmId first). Retrying briefly
    // masks that sub-second race so it never surfaces to the user as a 4004
    // "session not found" (~750ms worst case before giving up).
    for (let attempt = 0; attempt < 6; attempt++) {
      const raw = await this.redis.get(REDIS_KEY(kasmId)).catch(() => null);
      if (raw) {
        try {
          const record = JSON.parse(raw) as SessionRecord;
          this.cache.set(kasmId, { record, expiresAt: Date.now() + proxyEnv.sessionCacheTtl });
          return record;
        } catch {
          return null;
        }
      }
      if (attempt < 5) await new Promise((r) => setTimeout(r, 150));
    }
    return null;
  }

  /** Called by the agent when a session reaches RUNNING state. */
  async set(record: SessionRecord, ttlSec = 3600): Promise<void> {
    await this.redis.set(REDIS_KEY(record.kasmId), JSON.stringify(record), 'EX', ttlSec);
    this.cache.delete(record.kasmId);
  }

  async delete(kasmId: string): Promise<void> {
    await this.redis.del(REDIS_KEY(kasmId));
    this.cache.delete(kasmId);
  }

  async getGuacUuid(kasmId: string): Promise<string | null> {
    const raw = await this.redis.get(GUAC_KEY(kasmId)).catch(() => null);
    if (!raw) return null;
    try {
      return (JSON.parse(raw) as { uuid?: string }).uuid ?? null;
    } catch {
      return null;
    }
  }

  async setGuacUuid(kasmId: string, uuid: string): Promise<void> {
    await this.redis
      .set(GUAC_KEY(kasmId), JSON.stringify({ uuid }), 'EX', GUAC_TTL_SEC)
      .catch(() => undefined);
  }

  /**
   * Drop only the uuid this socket published. A viewer that reconnects opens a
   * new guacd connection before the old socket's close lands, and an
   * unconditional delete would take the new connection's uuid with it — leaving
   * observers to open a second logon for the rest of the session.
   */
  async clearGuacUuid(kasmId: string, uuid: string): Promise<void> {
    if ((await this.getGuacUuid(kasmId)) !== uuid) return;
    await this.redis.del(GUAC_KEY(kasmId)).catch(() => undefined);
  }

  /**
   * Note that the owner's stream is up, and which sign-in opened it. It is left
   * to run out rather than deleted on close: a redial overlaps the old socket,
   * whose close would take the new one's mark along. Never rejects.
   */
  async markStreamOpen(kasmId: string, sid: string): Promise<void> {
    if (!this.healthy) return;
    await this.redis.set(OPEN_KEY(kasmId), JSON.stringify({ sid }), 'EX', OPEN_TTL_SEC).catch(() => undefined);
  }

  /**
   * Use up a tunnel ticket. False if somebody already did, and also when Redis
   * cannot say: a ticket nobody can cross off could be used again and again.
   */
  async takeTicket(jti: string): Promise<boolean> {
    try {
      return (await this.redis.set(TICKET_KEY(jti), '1', 'EX', TICKET_TTL_SEC, 'NX')) === 'OK';
    } catch {
      return false;
    }
  }

  /**
   * Renew the record of a session somebody is working in. The viewer does this
   * through the API's keepalive, a tunnel has no viewer. False once the API has
   * deleted the record, null when Redis cannot tell. Never rejects.
   */
  async holdSession(kasmId: string): Promise<boolean | null> {
    if (!this.healthy) return null;
    try {
      return (await this.redis.expire(REDIS_KEY(kasmId), SESSION_TTL_SEC)) === 1;
    } catch {
      return null;
    }
  }

  /**
   * Whether an observation window is still open on this session: `true` while
   * the API's watch record exists, `false` once a stop deleted it or its TTL ran
   * out, and `null` when the answer is unknown — which is what an unreachable
   * Redis reads as. The three cases stay separate on purpose, because only
   * `false` says the observation ended; treating an outage as a stop would drop
   * every observer on a hiccup. Never rejects.
   */
  async isWatchActive(kasmId: string): Promise<boolean | null> {
    if (!this.healthy) return null;
    try {
      return (await this.redis.exists(WATCH_KEY(kasmId))) > 0;
    } catch {
      return null;
    }
  }

  /**
   * Whether this socket's grant still stands. A view socket rides the observation
   * window (WATCH_KEY); a control socket rides the admin's control grant
   * (CONTROL_KEY), a separate record so ending control does not wait on the
   * observation and vice versa. Same three-state contract as isWatchActive.
   */
  async isGrantActive(kasmId: string, mode: StreamMode): Promise<boolean | null> {
    if (!this.healthy) return null;
    try {
      const key = mode === 'control' ? CONTROL_KEY(kasmId) : WATCH_KEY(kasmId);
      return (await this.redis.exists(key)) > 0;
    } catch {
      return null;
    }
  }

  /**
   * Hand a file transfer to the API's audit log. Fire and forget: a Redis outage
   * costs the entry, never the transfer or the desktop. The list is capped so an
   * API that stopped draining it cannot grow it without bound.
   */
  recordTransfer(event: FileTransferEvent): void {
    this.redis
      .multi()
      .lpush(FILE_TRANSFER_AUDIT_KEY, JSON.stringify(event))
      .ltrim(FILE_TRANSFER_AUDIT_KEY, 0, TRANSFER_AUDIT_CAP - 1)
      .exec()
      .catch((e: Error) => log.warn({ err: e.message, kasmId: event.kasmId }, 'file transfer not audited'));
  }

  quit(): void {
    this.redis.quit().catch(() => undefined);
  }
}
