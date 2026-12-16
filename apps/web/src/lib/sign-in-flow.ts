import { ApiError } from '@/lib/api/client';

/**
 * The sign-in screen is a short conversation, not one form. It asks for the
 * account first and only then — and only when that account has an authenticator
 * enrolled — for the code. The API already works this way round: it checks the
 * password before it ever mentions a second factor, so asking "has 2FA?" leaks
 * nothing to someone who does not hold the password.
 */
export type SignInStep = 'credentials' | 'second-factor' | 'setup' | 'recovery-codes' | 'demo';

export type SignInFailure =
  | 'second-factor-required'
  | 'second-factor-setup-required'
  | 'setup-expired'
  | 'second-factor-invalid'
  | 'second-factor-reused'
  | 'invalid-credentials'
  | 'rate-limited'
  | 'timeout'
  | 'unknown';

/** Stable codes the API may attach to a failure; preferred over its sentence. */
const CODES: Record<string, SignInFailure> = {
  TOTP_REQUIRED: 'second-factor-required',
  TOTP_INVALID: 'second-factor-invalid',
  TOTP_REUSED: 'second-factor-reused',
  TOTP_SETUP_REQUIRED: 'second-factor-setup-required',
};

/**
 * Sort a failed `POST /auth/login` into what the screen should do next.
 *
 * Every rejection is a 401 with a fixed English sentence (see the login in the
 * API's auth service, which pins them in a test). The sentence decides between
 * "ask for the code", "the code was wrong" and "the account or password was
 * wrong"; anything unrecognised stays a generic credentials failure so nothing
 * about the account is ever echoed back.
 */
export function classifySignInError(err: unknown): SignInFailure {
  if (!(err instanceof ApiError)) return 'unknown';
  if (err.status === 429) return 'rate-limited';
  if (err.status === 408) return 'timeout';
  if (err.status !== 401) return 'unknown';

  const code = (err.body as { code?: unknown } | undefined)?.code;
  if (typeof code === 'string' && CODES[code]) return CODES[code];

  const message = err.message.toLowerCase();
  if (message.includes('two-factor setup required')) return 'second-factor-setup-required';
  if (message.includes('two-factor code required')) return 'second-factor-required';
  if (message.includes('two-factor code already used')) return 'second-factor-reused';
  if (message.includes('invalid two-factor code')) return 'second-factor-invalid';
  return 'invalid-credentials';
}

/**
 * The setup token that comes with a "set up two-factor first" rejection. It
 * stands in for the password on the two setup calls and on nothing else.
 */
export function enrollmentTokenOf(err: unknown): string | null {
  if (!(err instanceof ApiError)) return null;
  const token = (err.body as { enrollmentToken?: unknown } | undefined)?.enrollmentToken;
  return typeof token === 'string' && token ? token : null;
}

/**
 * Sort a failed setup call. A wrong first code is the user's to fix right here;
 * anything else about the setup (expired, already finished in another tab, the
 * account refused) means starting over from the password.
 */
export function classifySetupError(err: unknown): SignInFailure {
  if (!(err instanceof ApiError)) return 'unknown';
  if (err.status === 429) return 'rate-limited';
  if (err.status === 408) return 'timeout';
  if (err.status === 400 && err.message.toLowerCase().includes('invalid totp code')) return 'second-factor-invalid';
  if (err.status === 400 || err.status === 401 || err.status === 404) return 'setup-expired';
  return 'unknown';
}

const PERSIAN_ZERO = 0x06f0;
const ARABIC_INDIC_ZERO = 0x0660;

function asciiDigit(c: number): string | null {
  if (c >= 0x30 && c <= 0x39) return String.fromCharCode(c);
  if (c >= PERSIAN_ZERO && c <= PERSIAN_ZERO + 9) return String(c - PERSIAN_ZERO);
  if (c >= ARABIC_INDIC_ZERO && c <= ARABIC_INDIC_ZERO + 9) return String(c - ARABIC_INDIC_ZERO);
  return null;
}

/**
 * Keep only the digits of a typed or pasted code, at most six. Persian and
 * Arabic-Indic digits count: a phone set to Persian types ۱۲۳۴۵۶, and an
 * authenticator code is still that code.
 */
export function normalizeOtp(raw: string): string {
  let out = '';
  for (const ch of raw) {
    const digit = asciiDigit(ch.charCodeAt(0));
    if (digit) out += digit;
    if (out.length === 6) break;
  }
  return out;
}

export function isCompleteOtp(code: string): boolean {
  return /^\d{6}$/.test(code);
}

const RECOVERY_CODE_LENGTH = 10;

/**
 * Tidy a typed or pasted backup code into the `xxxxx-xxxxx` it was printed as:
 * lower case, letters and digits only (Persian digits too), at most ten. Which
 * characters are valid is the API's call; this only makes the field readable.
 */
export function normalizeRecoveryInput(raw: string): string {
  let out = '';
  for (const ch of raw.toLowerCase()) {
    const digit = asciiDigit(ch.charCodeAt(0));
    if (digit) out += digit;
    else if (ch >= 'a' && ch <= 'z') out += ch;
    if (out.length === RECOVERY_CODE_LENGTH) break;
  }
  return out.length > 5 ? `${out.slice(0, 5)}-${out.slice(5)}` : out;
}

export function isCompleteRecoveryCode(code: string): boolean {
  return code.replace('-', '').length === RECOVERY_CODE_LENGTH;
}

/** An e-mail-shaped identifier can seed the demo form; a bare username cannot. */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}
