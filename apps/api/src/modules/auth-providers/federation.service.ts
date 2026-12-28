import { Injectable, Logger } from '@nestjs/common';
import { prisma } from '@asha/db';

/** A normalized identity extracted from an SSO assertion (SAML/OIDC/LDAP). */
export interface FederatedProfile {
  email: string;
  username?: string;
  displayName?: string;
  /** Raw IdP attributes used to evaluate group mappings (string or string[]). */
  attributes?: Record<string, string | string[] | undefined>;
  /** The person's own id at the provider. Unlike the address it survives a rename. */
  externalId?: string;
  /**
   * The provider names the people who may use Asha (a directory group), and
   * this is one of them: a new account starts in the org's default group.
   * Without it a new account has no rights until somebody grants them.
   */
  entitled?: boolean;
}

/** Marks a User.externalId as a directory entry, not an id SCIM handed over. */
const DIRECTORY_ID_PREFIX = 'ldap:';

export function directoryId(id: string): string {
  return DIRECTORY_ID_PREFIX + id;
}

export function isDirectoryId(externalId: string | null | undefined): boolean {
  return !!externalId?.startsWith(DIRECTORY_ID_PREFIX);
}

/**
 * Just-in-time user provisioning + group synchronisation for federated logins.
 * On first SSO login a user is created (no local password); on every login the
 * SsoMappings for the provider are evaluated and the user's group membership is
 * reconciled to match the IdP assertion.
 */
@Injectable()
export class FederationService {
  private readonly logger = new Logger('Federation');

  /**
   * Find-or-create the user for an SSO profile, then sync mapped groups.
   * Returns the user record ready for token issuance.
   */
  async provision(orgId: string, authConfigId: string, profile: FederatedProfile) {
    const email = profile.email.toLowerCase();
    const username = profile.username ?? email;

    // The account tied to this very entry comes first: addresses change, and an
    // account that was here before the directory never had the directory's.
    let user = profile.externalId
      ? await prisma.user.findFirst({ where: { orgId, federatedFrom: authConfigId, externalId: profile.externalId } })
      : null;
    user ??= await prisma.user.findFirst({ where: { orgId, email } });
    if (!user) {
      // The IdP's short name can belong to a different local account ("jane"
      // here, "jane" in the directory); the address is unique, so fall back to it.
      const taken = await prisma.user.findFirst({ where: { orgId, username }, select: { id: true } });
      const group = profile.entitled
        ? await prisma.group.findFirst({ where: { orgId, isDefault: true }, select: { id: true } })
        : null;
      user = await prisma.user.create({
        data: {
          orgId,
          email,
          username: taken ? email : username,
          displayName: profile.displayName ?? null,
          status: 'ACTIVE',
          // Bind the identity to the provider that created it.
          federatedFrom: authConfigId,
          ...(profile.externalId ? { externalId: profile.externalId } : {}),
          ...(group ? { groups: { create: [{ orgId, groupId: group.id }] } } : {}),
        },
      });
      this.logger.log(`JIT-provisioned SSO user ${email} in org ${orgId}`);
    } else {
      if (user.status !== 'ACTIVE') {
        // A disabled/locked account must not be revived by SSO.
        throw new Error('User account is not active');
      }
      // The account already belongs to a *different* identity provider — refuse
      // to let this IdP shadow it by email. Accounts not yet bound to any IdP
      // (legacy/local) are claimed by the first SSO login that reaches them.
      if (user.federatedFrom && user.federatedFrom !== authConfigId) {
        throw new Error('Account belongs to a different identity provider');
      }
      // Same address, different entry: whoever can write an address into the
      // directory must not get the account of the person it is linked to.
      if (profile.externalId && isDirectoryId(user.externalId) && user.externalId !== profile.externalId) {
        throw new Error('Account is linked to a different directory entry');
      }
      // Adoption retires the local password (below). Whoever can set an address
      // in the directory must not be able to take a system administrator's
      // account that way, nor lock its owner out.
      if (!user.federatedFrom && user.isSystemAdmin) {
        throw new Error('A system administrator account cannot be adopted by an identity provider');
      }
      const adopted = !user.federatedFrom;
      const learnsId = !!profile.externalId && !user.externalId;
      if (adopted || learnsId) {
        user = await prisma.user.update({
          where: { id: user.id },
          data: {
            ...(adopted ? { federatedFrom: authConfigId } : {}),
            ...(learnsId ? { externalId: profile.externalId } : {}),
          },
        });
      }
      if (adopted) {
        // Adoption also retires any local password on the account. Whoever set
        // that password did so before the address was proven to belong to this
        // IdP identity — leaving it live would let them keep signing in as the
        // now-SSO-managed user, inheriting whatever groups the IdP maps on.
        // (Account pre-hijacking: an attacker seeds an account under someone
        // else's address, then waits for the real owner's first SSO login.)
        const { count } = await prisma.userCredential.deleteMany({
          where: { userId: user.id, kind: 'PASSWORD' },
        });
        if (count > 0) {
          this.logger.warn(
            `Retired ${count} local password credential(s) for ${email} on adoption by IdP ${authConfigId}`,
          );
        }
      }
    }

    await this.syncGroups(orgId, authConfigId, user.id, profile.attributes ?? {});
    return user;
  }

  /**
   * Reconcile the user's membership in *mapped* groups against the assertion.
   * Only groups that have an SsoMapping for this provider are touched — manual
   * memberships in unmapped groups are preserved.
   */
  async syncGroups(
    orgId: string,
    authConfigId: string,
    userId: string,
    attributes: Record<string, string | string[] | undefined>,
  ): Promise<void> {
    const mappings = await prisma.ssoMapping.findMany({ where: { orgId, authConfigId } });
    if (mappings.length === 0) return;

    const managedGroupIds = new Set(mappings.map((m) => m.groupId));
    const shouldBelong = new Set<string>();
    for (const m of mappings) {
      const raw = attributes[m.attribute];
      const values = Array.isArray(raw) ? raw : raw != null ? [raw] : [];
      if (values.some((v) => String(v) === m.value)) shouldBelong.add(m.groupId);
    }

    const current = await prisma.userGroup.findMany({ where: { userId, groupId: { in: [...managedGroupIds] } } });
    const currentIds = new Set(current.map((c) => c.groupId));

    // Add memberships the assertion grants.
    for (const groupId of shouldBelong) {
      if (!currentIds.has(groupId)) {
        await prisma.userGroup.create({ data: { orgId, userId, groupId } }).catch(() => undefined);
      }
    }
    // Remove managed memberships the assertion no longer grants.
    for (const groupId of currentIds) {
      if (!shouldBelong.has(groupId)) {
        await prisma.userGroup.deleteMany({ where: { userId, groupId } });
      }
    }
  }
}
