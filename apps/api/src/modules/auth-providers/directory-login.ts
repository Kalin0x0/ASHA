import { Injectable, Logger, type OnModuleInit } from '@nestjs/common';
import { AuthService } from '../auth/auth.service';
import { FederationService } from './federation.service';
import { LdapService } from './ldap.service';

/**
 * Lets the ordinary sign-in form reach the org's LDAP / Active Directory
 * providers: the directory checks the password, the account is provisioned
 * here, and AuthService then applies two-factor as for any password sign-in.
 */
@Injectable()
export class DirectoryLoginRegistration implements OnModuleInit {
  private readonly logger = new Logger('DirectoryLogin');

  constructor(
    private readonly auth: AuthService,
    private readonly ldap: LdapService,
    private readonly federation: FederationService,
  ) {}

  onModuleInit() {
    this.auth.useDirectoryLogin((orgId, username, password) => this.signIn(orgId, username, password));
  }

  async signIn(orgId: string, username: string, password: string) {
    const found = await this.ldap.signInAny(orgId, username, password);
    if (!found) return null;
    try {
      return await this.federation.provision(orgId, found.authConfigId, found.profile);
    } catch (e) {
      // A disabled account, or one another provider owns: to the caller this is
      // the same as a wrong password.
      this.logger.warn(`Directory sign-in refused for ${found.profile.email}: ${(e as Error).message}`);
      return null;
    }
  }
}
