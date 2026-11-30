import { describe, expect, it } from 'vitest';
import { credentialValues, splitAccount } from './rdp-credentials';

describe('splitAccount', () => {
  it('splits DOMAIN\\user', () => {
    expect(splitAccount('CORP\\alice')).toEqual({ username: 'alice', domain: 'CORP' });
  });

  it('keeps a UPN whole', () => {
    expect(splitAccount('alice@corp.local')).toEqual({ username: 'alice@corp.local', domain: '' });
  });

  it('trims and leaves a bare name alone', () => {
    expect(splitAccount('  alice ')).toEqual({ username: 'alice', domain: '' });
  });

  it('does not split on a leading or trailing backslash', () => {
    expect(splitAccount('\\alice')).toEqual({ username: '\\alice', domain: '' });
    expect(splitAccount('CORP\\')).toEqual({ username: 'CORP\\', domain: '' });
  });
});

describe('credentialValues', () => {
  it('answers what guacd asked for, in its order', () => {
    expect(credentialValues(['username', 'domain', 'password'], 'CORP\\alice', 'pw')).toEqual([
      ['username', 'alice'],
      ['domain', 'CORP'],
      ['password', 'pw'],
    ]);
  });

  it('keeps the prefix on the name when guacd did not ask for a domain', () => {
    expect(credentialValues(['username', 'password'], 'CORP\\alice', 'pw')).toEqual([
      ['username', 'CORP\\alice'],
      ['password', 'pw'],
    ]);
  });

  it('asks only for what is missing', () => {
    expect(credentialValues(['password'], 'ignored', 'pw')).toEqual([['password', 'pw']]);
  });

  it('answers an unknown parameter with an empty value instead of leaving it out', () => {
    expect(credentialValues(['username', 'otp'], 'alice', 'pw')).toEqual([
      ['username', 'alice'],
      ['otp', ''],
    ]);
  });
});
