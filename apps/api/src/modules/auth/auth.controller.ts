import { Body, Controller, Delete, Get, Param, Post, Req, UseGuards } from '@nestjs/common';
import { ApiBearerAuth, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import {
  type AcceptInviteDto,
  acceptInviteSchema,
  type ConfirmTotpDto,
  confirmTotpSchema,
  type FinishTwoFactorSetupDto,
  finishTwoFactorSetupSchema,
  type ForgotPasswordDto,
  forgotPasswordSchema,
  type LoginDto,
  loginSchema,
  type RefreshDto,
  refreshSchema,
  type ResetPasswordDto,
  resetPasswordSchema,
  type StartTwoFactorSetupDto,
  startTwoFactorSetupSchema,
  type VerifyTotpDto,
  verifyTotpSchema,
} from '@asha/contracts';
import { z } from 'zod';
import { type AuthUser, CurrentUser, Public } from '../../common/decorators';
import { ZodPipe } from '../../common/zod.pipe';
import { EmailTokensService } from '../email-tokens/email-tokens.service';
import { AuthService } from './auth.service';
import { StepUpGuard } from './step-up.guard';

const impersonateSchema = z.object({ userId: z.string().min(1) });
type ImpersonateDto = z.infer<typeof impersonateSchema>;

const stepUpSchema = z.object({ totp: z.string().min(6).max(8) });
type StepUpDto = z.infer<typeof stepUpSchema>;

// login + refresh are the brute-force targets — tighten the default throttler
// to 10/min per IP on these routes (env-tunable via ASHA_THROTTLE_AUTH_LIMIT).
@Throttle({ default: { ttl: 60_000, limit: Number(process.env.ASHA_THROTTLE_AUTH_LIMIT) || 10 } })
@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly auth: AuthService,
    private readonly emailTokens: EmailTokensService,
  ) {}

  @Public()
  @Post('login')
  login(@Body(new ZodPipe(loginSchema)) dto: LoginDto, @Req() req: { ip?: string; headers: Record<string, string> }) {
    return this.auth.login(dto, req.ip, req.headers['user-agent']);
  }

  @Public()
  @Post('refresh')
  refresh(@Body(new ZodPipe(refreshSchema)) dto: RefreshDto) {
    return this.auth.refresh(dto.refreshToken);
  }

  // ── Password reset / invite (public, redeemed from a mailed link) ────────────

  /**
   * Request a reset link. Always 200 with the same body whether or not the
   * address is registered — the service never discloses which, so this cannot be
   * used to enumerate accounts. Inherits the 10/min auth throttle.
   */
  @Public()
  @Post('password/forgot')
  forgotPassword(@Body(new ZodPipe(forgotPasswordSchema)) dto: ForgotPasswordDto) {
    return this.emailTokens.requestPasswordReset(dto.email, dto.orgSlug);
  }

  @Public()
  @Post('password/reset')
  resetPassword(@Body(new ZodPipe(resetPasswordSchema)) dto: ResetPasswordDto) {
    return this.emailTokens.resetPassword(dto.token, dto.password);
  }

  @Public()
  @Post('invite/accept')
  acceptInvite(@Body(new ZodPipe(acceptInviteSchema)) dto: AcceptInviteDto) {
    return this.emailTokens.acceptInvite(dto.token, dto.password);
  }

  /** Validate a reset/invite token and return its address so the page can prefill it. */
  @Public()
  @Get('email-token/:token')
  previewEmailToken(@Param('token') token: string) {
    return this.emailTokens.preview(token);
  }

  @ApiBearerAuth()
  @Post('logout')
  logout(@CurrentUser() user: AuthUser, @Body() body: { refreshToken?: string }) {
    return this.auth.logout(user.sub, body?.refreshToken);
  }

  @ApiBearerAuth()
  @Get('me')
  me(@CurrentUser() user: AuthUser) {
    return this.auth.me(user.sub);
  }

  /**
   * Acting AS another user is the most abusable action in the product, so it is
   * the one place the step-up guard is enforced: a plain access token is not
   * enough, the admin must re-prove possession of their second factor via
   * POST /auth/step-up first. Until now StepUpGuard was applied to nothing but
   * its own demo route, so it read like a control while enforcing nothing.
   *
   * NOTE: this means a system admin without a confirmed TOTP method cannot
   * impersonate. That is intentional — but it is a behavioural change for
   * deployments whose admins never enrolled one.
   */
  @ApiBearerAuth()
  @UseGuards(StepUpGuard)
  @Post('impersonate')
  impersonate(@CurrentUser() user: AuthUser, @Body(new ZodPipe(impersonateSchema)) dto: ImpersonateDto) {
    return this.auth.impersonate(user, dto.userId);
  }

  @ApiBearerAuth()
  @Post('step-up')
  stepUp(@CurrentUser() user: AuthUser, @Body(new ZodPipe(stepUpSchema)) dto: StepUpDto) {
    return this.auth.stepUp(user, dto.totp);
  }

  /** Demo route requiring step-up — proves StepUpGuard (apply to sensitive ops). */
  @ApiBearerAuth()
  @UseGuards(StepUpGuard)
  @Get('step-up/protected')
  stepUpProtected() {
    return { ok: true, acr: 'step-up' };
  }

  // ── TOTP / 2FA ──────────────────────────────────────────────────────────────

  @ApiBearerAuth()
  @Post('2fa/totp/enroll')
  enrollTotp(@CurrentUser() user: AuthUser) {
    return this.auth.enrollTotp(user.sub);
  }

  @ApiBearerAuth()
  @Post('2fa/totp/confirm')
  confirmTotp(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(confirmTotpSchema)) dto: ConfirmTotpDto,
  ) {
    return this.auth.confirmTotp(user.sub, dto, user.orgId);
  }

  /** Always 403 now — an administrator resets two-factor (POST /users/:id/2fa/reset). */
  @ApiBearerAuth()
  @Delete('2fa/totp')
  disableTotp() {
    return this.auth.disableTotp();
  }

  @ApiBearerAuth()
  @Post('2fa/recovery-codes')
  regenerateRecoveryCodes(
    @CurrentUser() user: AuthUser,
    @Body(new ZodPipe(verifyTotpSchema)) dto: VerifyTotpDto,
  ) {
    return this.auth.regenerateRecoveryCodes(user.sub, dto.code, user.orgId);
  }

  // Forced enrollment at sign-in. Public: the caller has no session yet, only the
  // setup token the login rejection handed back. Inherits the auth throttle.

  @Public()
  @Post('2fa/setup/start')
  startTwoFactorSetup(@Body(new ZodPipe(startTwoFactorSetupSchema)) dto: StartTwoFactorSetupDto) {
    return this.auth.startTwoFactorSetup(dto.enrollmentToken);
  }

  @Public()
  @Post('2fa/setup/finish')
  finishTwoFactorSetup(
    @Body(new ZodPipe(finishTwoFactorSetupSchema)) dto: FinishTwoFactorSetupDto,
    @Req() req: { ip?: string; headers: Record<string, string> },
  ) {
    return this.auth.finishTwoFactorSetup(dto, req.ip, req.headers['user-agent']);
  }
}
