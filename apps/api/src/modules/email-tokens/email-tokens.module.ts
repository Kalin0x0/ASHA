import { Global, Module } from '@nestjs/common';
import { EmailTokensService } from './email-tokens.service';

// Global: the public redeem routes live on AuthController and invites are sent
// from UsersService, so both need this provider without re-importing the module.
@Global()
@Module({
  providers: [EmailTokensService],
  exports: [EmailTokensService],
})
export class EmailTokensModule {}
