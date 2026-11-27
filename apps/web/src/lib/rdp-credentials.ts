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
