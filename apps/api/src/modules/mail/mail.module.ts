import { Global, Module } from '@nestjs/common';
import { MailController } from './mail.controller';
import { MailService } from './mail.service';

// Global: auth (password reset) and users (invite) both inject MailService, so
// exporting it once here saves re-importing the module in each.
@Global()
@Module({
  controllers: [MailController],
  providers: [MailService],
  exports: [MailService],
})
export class MailModule {}
