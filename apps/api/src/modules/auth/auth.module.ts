import { Module } from '@nestjs/common';
import { AuthService } from './auth.service.js';
import { AuthController } from './auth.controller.js';
import { AuthGuard } from './auth.guard.js';
import { PasswordService } from './password.service.js';
import { LoginRateLimiter } from './login-rate-limiter.js';

@Module({
  controllers: [AuthController],
  providers: [AuthService, AuthGuard, PasswordService, LoginRateLimiter],
  exports: [AuthService, PasswordService],
})
export class AuthModule {}
