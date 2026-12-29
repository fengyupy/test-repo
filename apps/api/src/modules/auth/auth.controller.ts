import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from '@nestjs/common';
import type { Response } from 'express';
import { IsString, MaxLength, MinLength } from 'class-validator';
import { AuthService } from './auth.service.js';
import {
  Actor,
  ContextRequest,
  CurrentUser,
  Public,
  RequestId,
} from '../../common/http/request-context.js';
import { CONFIG, AppConfig } from '../../config.js';

class LoginDto {
  @IsString() @MinLength(1) @MaxLength(64) username!: string;
  @IsString() @MinLength(1) @MaxLength(128) password!: string;
}

@Controller('auth')
export class AuthController {
  constructor(
    @Inject(AuthService) private readonly auth: AuthService,
    @Inject(CONFIG) private readonly config: AppConfig,
  ) {}

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(
    @Body() body: LoginDto,
    @Req() request: ContextRequest,
    @Res({ passthrough: true }) response: Response,
  ) {
    const result = await this.auth.login(body.username, body.password, request.ip || 'unknown');
    response.cookie('version_session', result.token, {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict',
      path: '/',
      maxAge: this.config.sessionTtlHours * 60 * 60 * 1000,
    });
    return { user: result.user };
  }

  @Get('session')
  session(@Actor() actor: CurrentUser) {
    return this.auth.session(actor);
  }

  @Post('logout')
  @HttpCode(204)
  async logout(
    @Actor() actor: CurrentUser,
    @RequestId() requestId: string,
    @Res({ passthrough: true }) response: Response,
  ) {
    await this.auth.logout(actor, requestId);
    response.clearCookie('version_session', {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'strict',
      path: '/',
    });
  }
}
