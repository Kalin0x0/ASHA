import { Controller, Get, Headers, HttpCode, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { type AuthUser, CurrentUser, Public, RequirePermissions } from '../../common/decorators';
import { NativeClientService } from './native-client.service';

@ApiTags('native-client')
@ApiBearerAuth()
@Controller('native-client')
export class NativeClientController {
  constructor(private readonly native: NativeClientService) {}

  /** Whether desktops may be opened with a Remote Desktop client through ASHA at all. */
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

  /** `.rdp` file that connects through ASHA. Same flags as `/servers/:id/rdp-file`. */
  @RequirePermissions('SESSION_LAUNCH')
  @Post('sessions/:id/rdp-file')
  rdpFile(
    @CurrentUser() user: AuthUser,
    @Param('id') id: string,
    @Query('multimon') multimon?: string,
    @Query('clipboard') clipboard?: string,
    @Query('drives') drives?: string,
    @Query('printers') printers?: string,
  ) {
    const flag = (v: string | undefined) => (v === undefined ? undefined : v === '1' || v === 'true');
    return this.native.rdpFile(user, id, {
      multimon: flag(multimon),
      clipboard: flag(clipboard),
      drives: flag(drives),
      printers: flag(printers),
    });
  }

  /**
   * Called by the connection-proxy with the token of such a file. Public because
   * that token is no API sign-in and the guard refuses it; the service checks it.
   */
  @Public()
  @HttpCode(200)
  @Post('gateway')
  gateway(@Headers('authorization') authorization?: string) {
    return this.native.trade(authorization?.replace(/^Bearer /, ''));
  }
}
