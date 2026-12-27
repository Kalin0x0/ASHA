import { Controller, Get, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type AuthUser, CurrentUser, RequirePermissions } from '../../common/decorators';
import { NativeClientService } from './native-client.service';

@ApiTags('native-client')
@ApiBearerAuth()
@Controller('native-client')
export class NativeClientController {
  constructor(private readonly native: NativeClientService) {}

  /** Whether the Windows app may offer its own connection at all. */
  @RequirePermissions('SESSION_LAUNCH')
  @Get()
  async policy(@CurrentUser() user: AuthUser) {
    return { enabled: await this.native.enabled(user.orgId) };
  }

  @RequirePermissions('SESSION_LAUNCH')
  @Post('sessions/:id/ticket')
  ticket(@CurrentUser() user: AuthUser, @Param('id') id: string) {
    return this.native.ticket(user, id);
  }
}
