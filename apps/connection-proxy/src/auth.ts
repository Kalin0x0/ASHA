import jwt from 'jsonwebtoken';
import { proxyEnv } from './env.js';

/** Input rights a verified token grants over a session's stream. */
export type StreamMode = 'control' | 'view';

/**
 * The `typ` an observation watch token carries. The API signs watch tokens with
 * the same secret it signs access tokens with — this process holds no other —
 * so the marker is what separates "may watch one session, read-only" from "is a
 * user of the API". Mirrored in the API's ObservationService.
 */
const WATCH_TOKEN_TYPE = 'watch';

/** The ticket that opens one tunnel for the Windows app. Mirrored in the API's NativeClientService. */
const NATIVE_TICKET_TYPE = 'native';

/** What an `.rdp` file carries. The API trades it for such a ticket. Mirrored there as well. */
const GATEWAY_TOKEN_TYPE = 'gateway';

export interface TokenPayload {
  sub: string;
  orgId: string;
  iat: number;
  exp: number;
  /** The sign-in an access token belongs to. Absent on tokens that cannot be renewed. */
  sid?: string;
  /**
   * Watch-token claims. The API mints these for one session and one observer
   * after the RBAC/audit path, so they are bound to a single kasmId and never
   * carry input rights.
   */
  typ?: string;
  kasmId?: string;
  mode?: StreamMode;
  [key: string]: unknown;
}

export class AuthError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'AuthError';
  }
}

/**
 * Verify a Asha token (signed by the API with JWT_ACCESS_SECRET, shared here as
 * JWT_SECRET) and return its payload. Access tokens carry `sub`/`orgId` and no
 * type; a watch token additionally names itself, and only such a token may
 * carry the claims that buy a view-only stream. Throws AuthError on failure.
 */
export function verifyToken(token: string): TokenPayload {
  try {
    const payload = jwt.verify(token, proxyEnv.jwtSecret) as TokenPayload;
    if (!payload.sub || !payload.orgId) throw new AuthError('Token missing sub/orgId');
    assertTokenType(payload);
    return payload;
  } catch (e) {
    if (e instanceof AuthError) throw e;
    throw new AuthError(`Invalid token: ${(e as Error).message}`);
  }
}

export interface NativeTicket {
  sub: string;
  orgId: string;
  kasmId: string;
  jti: string;
  sid?: string;
}

/**
 * Verify the ticket for a tunnel. It is the only token a tunnel takes: an access
 * token never went through the policy check that decides whether a desktop may
 * leave ASHA's own viewer.
 */
export function verifyNativeTicket(token: string): NativeTicket {
  let payload: TokenPayload;
  try {
    payload = jwt.verify(token, proxyEnv.jwtSecret) as TokenPayload;
  } catch (e) {
    throw new AuthError(`Invalid ticket: ${(e as Error).message}`);
  }
  const { sub, orgId, kasmId, jti, sid, typ, exp } = payload;
  if (typ !== NATIVE_TICKET_TYPE) throw new AuthError('Not a tunnel ticket');
  if (!sub || !orgId || !kasmId || typeof jti !== 'string' || !jti || !exp) throw new AuthError('Incomplete ticket');
  return { sub, orgId, kasmId, jti, sid };
}

/**
 * Whether this is the token of one of our `.rdp` files. Only the API can say
 * whether it still opens anything; this keeps made-up ones away from it.
 */
export function isGatewayToken(token: string): boolean {
  try {
    const { typ, sub, orgId } = jwt.verify(token, proxyEnv.jwtSecret) as TokenPayload;
    return typ === GATEWAY_TOKEN_TYPE && Boolean(sub && orgId);
  } catch {
    return false;
  }
}

/**
 * Stream claims come from a watch token and from nothing else.
 *
 * `mode`/`kasmId` are the only claims that open a non-owner branch downstream, so
 * they are refused unless the token says outright that it is a watch token: an
 * ordinary access token can then never reach that branch, whatever it carries,
 * and a watch token stripped of a claim is rejected rather than quietly
 * changing what it grants.
 *
 * A watch token is `view` (read-only observation) or `control` (an admin granted
 * a shared keyboard/mouse for support). The `control` value is the ONLY way a
 * non-owner ever gets input, and it exists only on a watch token — which the API
 * mints only after the SESSION_CONTROL check and the user's consent path. That
 * `token.mode === 'control'` can therefore never come from an ordinary access
 * token is what makes `resolveStreamMode` safe to trust it.
 */
function assertTokenType(payload: TokenPayload): void {
  if (payload.typ === WATCH_TOKEN_TYPE) {
    if ((payload.mode !== 'view' && payload.mode !== 'control') || !payload.kasmId) {
      throw new AuthError('Watch token names no session to act on');
    }
    return;
  }
  if (payload.typ !== undefined) throw new AuthError(`Token is not for this service: ${payload.typ}`);
  if (payload.mode !== undefined || payload.kasmId !== undefined) {
    throw new AuthError('Stream claims on a token that is not a watch token');
  }
}
