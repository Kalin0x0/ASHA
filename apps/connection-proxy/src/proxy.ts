import type { IncomingMessage } from 'node:http';
import { createLogger } from '@asha/logger';
import type WebSocket from 'ws';
import { AuthError, type StreamMode, type TokenPayload, verifyToken } from './auth.js';
import { handleGuacamole } from './handlers/guacamole.js';
import { handleKasmVNC } from './handlers/kasmvnc.js';
import { handleSSH } from './handlers/ssh.js';
import type { OpenStreamStore, SessionRecord, SessionStore, WatchRecordStore } from './session-store.js';

const log = createLogger('proxy:ws');

/**
 * Close codes for a view socket whose grant ended. Neither is a refusal — the
 * observer may go on watching, they just have to mint a new watch token first,
 * and minting is what re-runs the permission check, the org policy, the notice
 * and the audit entry. The viewer needs them apart from a plain 4003 to offer
 * that instead of retrying a token that can no longer work.
 */
export const CLOSE_WATCH_EXPIRED = 4005;
export const CLOSE_WATCH_REVOKED = 4006;
/**
 * The reason repeats the code because guacamole-common-js reads the close REASON
 * (`parseInt`) and only falls back to `event.code` when it is empty — without
 * the prefix the viewer gets NaN and cannot tell an ended grant from a refusal.
 */
const REASON_EXPIRED = `${CLOSE_WATCH_EXPIRED} Watch grant expired`;
const REASON_REVOKED = `${CLOSE_WATCH_REVOKED} Observation stopped`;

/** How often a view socket re-reads the watch record that authorizes it. */
const WATCH_POLL_MS = 5_000;

/** How often an owner's stream reports that it is still open. */
const OPEN_REPORT_MS = 60_000;

/** Extract kasmId from request URL pattern: /session/:kasmId (kasmId is a CUID). */
function extractKasmId(url: string | undefined): string | null {
  if (!url) return null;
  const m = /^\/session\/([a-z0-9]+)/i.exec(url.split('?')[0] ?? '');
  return m?.[1] ?? null;
}

/**
 * Which input rights a token grants over a session's stream. The org check is
 * the caller's, so it keeps its own rejection log line.
 *
 * A watch token is minted for exactly one session, so it is answered first, off
 * its own claims, and never falls through to the owner branch. A `view` token
 * carries no input rights; a `control` token carries shared input, and it is the
 * only way a non-owner gets any — safe to honour here because auth.ts refuses a
 * `mode` claim on anything that is not a watch token, so a `control` mode can
 * only come from one the API minted after SESSION_CONTROL and the user's consent.
 */
export function resolveStreamMode(
  session: Pick<SessionRecord, 'userId'>,
  token: TokenPayload,
  kasmId: string,
): StreamMode | null {
  if (token.mode === 'view') return token.kasmId === kasmId ? 'view' : null;
  if (token.mode === 'control') return token.kasmId === kasmId ? 'control' : null;
  if (session.userId === token.sub) return 'control';
  // Unclaimed sessions are not public desktops. The launcher must complete
  // ownership assignment before an ordinary user can connect.
  return null;
}

/**
 * Tie a view socket to the grant that opened it.
 *
 * Authorization used to happen once, at the upgrade, and the socket then
 * bridged bytes until one side hung up — so an observer who pressed stop kept a
 * full-rate view of the desktop while the audit trail, the notice and the wall
 * all said the observation was over. Two things end it now:
 *
 * - the token's `exp`, because everything that makes watching lawful happens
 *   when a watch token is minted, and a socket that outlives its token has
 *   outlived all of it;
 * - the API's watch record, which stop deletes. Redis is the only channel the
 *   API and this process share, so the record is re-read on a timer rather than
 *   pushed. One GET per view socket every few seconds — off the guacd data path
 *   entirely, and control sockets never enter here.
 *
 * A record that cannot be read is unknown, not gone: dropping every observer
 * because Redis blinked would be the worse failure of the two.
 */
export function bindViewToGrant(
  ws: WebSocket,
  kasmId: string,
  expiresAt: number,
  store: WatchRecordStore,
  /**
   * Which grant this socket lives under. A control grant is a different record
   * from an observation window: the user pressing "end" on a support session
   * must close the admin's control at once, even while an observer is still
   * watching — so the poll asks about this socket's own kind, not the session.
   */
  mode: StreamMode,
): void {
  let expiry: ReturnType<typeof setTimeout> | undefined;
  let poll: ReturnType<typeof setInterval> | undefined;
  let checking = false;

  const clear = () => {
    if (expiry) clearTimeout(expiry);
    if (poll) clearInterval(poll);
    expiry = undefined;
    poll = undefined;
  };
  const end = (code: number, reason: string) => {
    clear();
    if (ws.readyState === ws.OPEN) ws.close(code, reason);
  };

  expiry = setTimeout(() => {
    log.info({ kasmId }, 'Watch token expired — closing the observation stream');
    end(CLOSE_WATCH_EXPIRED, REASON_EXPIRED);
  }, Math.max(0, expiresAt - Date.now()));

  poll = setInterval(() => {
    // Never stack reads on a slow Redis: the answer is only interesting once.
    if (checking) return;
    checking = true;
    void store
      .isGrantActive(kasmId, mode)
      .then((active) => {
        if (active !== false) return;
        log.info({ kasmId, mode }, 'Grant ended — closing the stream');
        end(CLOSE_WATCH_REVOKED, REASON_REVOKED);
      })
      .finally(() => {
        checking = false;
      });
  }, WATCH_POLL_MS);

  ws.on('close', clear);
  ws.on('error', clear);
}

/**
 * Tell the API that the owner's desktop is on screen, for as long as it is.
 *
 * The viewer's keepalive says the same, but over the API and with an access token
 * that has to be renewed every fifteen minutes. When that failed the stream ran
 * on, and the idle reaper ended a desktop somebody was working on.
 *
 * The first report comes after a minute, not at once: a viewer redialling a host
 * that is down gets a socket each time too, and that is not a desktop in use.
 */
export function reportOpenStream(ws: WebSocket, kasmId: string, sid: string, store: OpenStreamStore): void {
  const timer = setInterval(() => void store.markStreamOpen(kasmId, sid), OPEN_REPORT_MS);
  const stop = () => clearInterval(timer);
  ws.on('close', stop);
  ws.on('error', stop);
}

function extractToken(req: IncomingMessage): string | null {
  const raw = req.url?.split('?')[1];
  if (!raw) return null;
  const params = new URLSearchParams(raw);
  return params.get('token');
}

export async function handleUpgrade(
  ws: WebSocket,
  req: IncomingMessage,
  store: SessionStore,
): Promise<void> {
  const kasmId = extractKasmId(req.url);
  if (!kasmId) {
    ws.close(4004, 'Session ID missing from URL');
    return;
  }

  const rawToken = extractToken(req);
  if (!rawToken) {
    ws.close(4001, 'Missing token query param');
    return;
  }

  let tokenPayload;
  try {
    tokenPayload = verifyToken(rawToken);
  } catch (e) {
    const msg = e instanceof AuthError ? e.message : 'Auth error';
    log.warn({ kasmId, err: msg }, 'WebSocket auth rejected');
    ws.close(4003, msg);
    return;
  }

  const session = await store.get(kasmId);
  if (!session) {
    log.warn({ kasmId, userId: tokenPayload.sub }, 'Session not found in proxy store');
    ws.close(4004, 'Session not found or not yet ready');
    return;
  }

  if (session.orgId !== tokenPayload.orgId) {
    log.warn({ kasmId, reqOrgId: tokenPayload.orgId, sessOrgId: session.orgId }, 'Org mismatch — rejecting');
    ws.close(4003, 'Unauthorized');
    return;
  }

  const mode = resolveStreamMode(session, tokenPayload, kasmId);
  if (!mode) {
    log.warn({ kasmId, reqUserId: tokenPayload.sub, sessUserId: session.userId }, 'Not the session owner and no watch token — rejecting');
    ws.close(4003, 'Unauthorized');
    return;
  }

  // Every watch token — a view, and now a control grant an admin holds for
  // support — is tied to the record that authorised it: it dies on the token's
  // expiry and when the API deletes the record (the user revokes, the admin
  // stops, the window lapses). The owner's own connection carries no `typ` and
  // is untouched: permanent, and never bound to a grant it does not need.
  if (tokenPayload.typ === 'watch') {
    // A watch token with no expiry would authorize a stream nobody can end, so
    // it is not a grant. jwt.verify already refuses an expired one; this is the
    // token that never carried an `exp` in the first place.
    const expiresAt = typeof tokenPayload.exp === 'number' ? tokenPayload.exp * 1000 : 0;
    if (expiresAt <= Date.now()) {
      log.warn({ kasmId, userId: tokenPayload.sub, mode }, 'Watch token carries no expiry — rejecting');
      ws.close(CLOSE_WATCH_EXPIRED, REASON_EXPIRED);
      return;
    }
    // The grant may already be closed: the token outlives the record by 30 s,
    // and a stop deletes the record the moment it is pressed. Only a definite
    // "gone" refuses — see isGrantActive on why unknown must not. A control
    // socket asks about its own control grant, a view socket about the window.
    if ((await store.isGrantActive(kasmId, mode)) === false) {
      log.warn({ kasmId, userId: tokenPayload.sub, mode }, 'No grant open for this session — rejecting');
      ws.close(CLOSE_WATCH_REVOKED, REASON_REVOKED);
      return;
    }
    bindViewToGrant(ws, kasmId, expiresAt, store, mode);
  } else if (tokenPayload.sid) {
    reportOpenStream(ws, kasmId, tokenPayload.sid, store);
  }

  log.info({ kasmId, sessionId: session.sessionId, protocol: session.protocol, userId: tokenPayload.sub, mode }, 'WebSocket connected');

  switch (session.protocol) {
    case 'KASMVNC':
      handleKasmVNC(ws, req, session);
      break;
    case 'RDP':
    case 'VNC':
      // isWatch tells the handler to JOIN the owner's live connection rather than
      // log in a second time (a non-owner must never open its own logon), and to
      // leave the uuid publish to the owner. read-only/input still follow `mode`.
      await handleGuacamole(ws, req, session, mode, store, tokenPayload.typ === 'watch', tokenPayload.sub);
      break;
    case 'SSH':
      handleSSH(ws, req, session, mode);
      break;
    default:
      ws.close(4000, `Unknown protocol: ${String(session.protocol)}`);
  }
}
