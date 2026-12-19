/**
 * Credentials typed into the viewer when an RDP server has none stored.
 *
 * guacd asks for them with a `required` instruction once the server insists on
 * NLA: `username` and `password`, plus `domain` when the connection has none.
 * The person types one account field, so `DOMAIN\name` is split into domain and
 * user here; `name@corp.local` is a UPN that NLA accepts as it is.
 */
export function splitAccount(account: string): { username: string; domain: string } {
  const value = account.trim();
  const slash = value.indexOf('\\');
  if (slash > 0 && slash < value.length - 1) {
    return { username: value.slice(slash + 1), domain: value.slice(0, slash) };
  }
  return { username: value, domain: '' };
}

/**
 * One value for every parameter guacd asked for, in the order it asked. A name
 * guacd adds in a later version gets an empty string: guacd waits until every
 * requested parameter has arrived, so leaving one out would hang the connection.
 */
export function credentialValues(
  required: readonly string[],
  account: string,
  password: string,
): Array<[string, string]> {
  const { username, domain } = splitAccount(account);
  return required.map((name) => {
    switch (name) {
      case 'username':
        // Without a domain parameter to put it in, the prefix stays on the name.
        return [name, required.includes('domain') ? username : account.trim()];
      case 'domain':
        return [name, domain];
      case 'password':
        return [name, password];
      default:
        return [name, ''];
    }
  });
}

/**
 * How long a sign-in form may wait before its RDP connection is treated as gone.
 *
 * guacd opens the connection first and asks for credentials in the middle of
 * the NLA handshake. Windows does not hold a half-finished logon forever:
 * Server 2025 drops it after 90 seconds. Answered later, FreeRDP 2 quietly
 * dials again with the credentials, gets a session and then aborts it within
 * a few milliseconds ("Upstream error"). Past this mark the viewer opens a fresh
 * connection and answers that one instead — well inside the 90 seconds.
 */
export const SIGN_IN_STALE_MS = 45_000;

/** Whether credentials typed into a form shown at `shownAt` need a fresh connection. */
export function signInIsStale(shownAt: number, now: number): boolean {
  return shownAt > 0 && now - shownAt > SIGN_IN_STALE_MS;
}
