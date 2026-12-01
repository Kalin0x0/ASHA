import { BadRequestException, Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { z } from 'zod';
import { Audit } from '../../common/audit.interceptor';
import { type AuthUser, CurrentUser, RequirePermissions } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { MailService } from './mail.service';

const testSchema = z.object({
  // Defaults to the requesting admin's own address, so the common case needs no
  // body at all. An explicit address lets an admin check delivery elsewhere.
  to: z.string().email().optional(),
  locale: z.enum(['en', 'de', 'fa']).optional(),
});
type TestDto = z.infer<typeof testSchema>;

@ApiTags('mail')
@ApiBearerAuth()
@Controller('mail')
export class MailController {
  constructor(private readonly mail: MailService) {}

  /**
   * Send a test message to confirm the SMTP settings work, gated behind the same
   * permission as the rest of deployment configuration. Verifies the connection
   * first so a bad host/credential returns a clear error instead of a silent
   * accept.
   */
  @Audit('mail.test', { targetType: 'Mail' })
  @RequirePermissions('SETTINGS_MANAGE')
  @Post('test')
  async test(@CurrentUser() user: AuthUser, @Body(new ZodPipe(testSchema)) dto: TestDto) {
    if (!this.mail.enabled) {
      throw new BadRequestException('SMTP is not configured — set SMTP_HOST and restart the API.');
    }
    await this.mail.verifyConnection();
    const to = dto.to ?? user.email;
    const sent = await this.mail.sendTest(to, dto.locale ?? 'en');
    return { sent, to };
  }
}
