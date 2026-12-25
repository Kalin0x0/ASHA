import { Body, Controller, Delete, Get, Param, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import {
  type CreateSessionDto,
  createSessionSchema,
  type ResizeSessionDto,
  resizeSessionSchema,
  type StreamProfileDto,
  streamProfileSchema,
} from '@asha/contracts';
import { type AuthUser, CurrentUser, RequireAnyPermission, RequirePermissions } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { SessionsService } from './sessions.service';

@ApiTags('sessions')
@ApiBearerAuth()
@Controller('sessions')
export class SessionsController {
  constructor(private readonly sessions: SessionsService) {}

  @RequirePermissions('SESSION_LAUNCH')
  @Post()
  create(@CurrentUser() user: AuthUser, @Body(new ZodPipe(createSessionSchema)) dto: CreateSessionDto) {
    return this.sessions.create(user, dto);
  }

  @RequirePermissions('SESSION_VIEW_ANY')
  @Get()
  list(@Query('status') status?: string) {
    return this.sessions.list({ status });
  }

  @RequirePermissions('SESSION_VIEW_ANY')
  @Get('history')
  history(@CurrentUser() user: AuthUser) {
    return this.sessions.history(user.orgId);
  }

  // The signed-in user's OWN sessions — the isolated portal list. Declared
  // before `:id` so "mine" isn't captured as a session id. Needs only
  // SESSION_VIEW (own), so a normal user (who lacks SESSION_VIEW_ANY) can see
  // their desktops without being able to enumerate the whole org.
  @RequirePermissions('SESSION_VIEW')
  @Get('mine')
  mine(@CurrentUser() user: AuthUser, @Query('status') status?: string) {
    return this.sessions.list({ status, userId: user.sub });
  }

  // Owner may read their own session (needed by the portal viewer for keepalive
  // + the desktop name); admins / SESSION_VIEW_ANY holders may read anyone's.
  @RequireAnyPermission('SESSION_VIEW', 'SESSION_VIEW_ANY')
  @Get(':id')
  get(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.get(id, user);
  }

  // A user may end their OWN session (SESSION_TERMINATE_OWN — the default User
  // role has it); admins and holders of SESSION_TERMINATE_ANY may end anyone's.
  // The service enforces the row-level ownership check the guard can't do.
  // (Previously this hard-required SESSION_TERMINATE_ANY, so a normal user's
  // "End session" 403'd silently and the desktop kept running.)
  @RequireAnyPermission('SESSION_TERMINATE_OWN', 'SESSION_TERMINATE_ANY')
  @Delete(':id')
  terminate(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.terminate(id, user);
  }

  @RequirePermissions('SESSION_LAUNCH')
  @Post(':id/pause')
  pause(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.pause(id, user);
  }

  @RequirePermissions('SESSION_LAUNCH')
  @Post(':id/resume')
  resume(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.resume(id, user);
  }

  @Post(':id/resize')
  resize(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(resizeSessionSchema)) dto: ResizeSessionDto,
  ) {
    return this.sessions.resize(id, dto.width, dto.height, user);
  }

  @Post(':id/stream')
  stream(
    @Param('id') id: string,
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(streamProfileSchema)) dto: StreamProfileDto,
  ) {
    return this.sessions.setStreamProfile(id, dto, user);
  }

  @Post(':id/recording')
  startRecording(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.startRecording(id, user);
  }

  @Post(':id/recording/stop')
  stopRecording(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.stopRecording(id, user);
  }

  @Get(':id/recording')
  recording(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.getRecording(id, user);
  }

  @Post(':id/keepalive')
  keepalive(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.keepalive(id, user);
  }

  @Get(':id/connection')
  connection(@Param('id') id: string, @CurrentUser() user: AuthUser) {
    return this.sessions.connection(id, user);
  }
}
