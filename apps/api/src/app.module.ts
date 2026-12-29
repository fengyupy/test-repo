import { Controller, Get, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD } from '@nestjs/core';
import { ConfigModule } from './config.module.js';
import { DatabaseModule } from './common/database/database.module.js';
import { SecurityModule } from './common/security/security.module.js';
import { OriginGuard } from './common/security/origin.guard.js';
import { HttpExceptionFilter } from './common/http/http-exception.filter.js';
import { Public } from './common/http/request-context.js';
import { AuditModule } from './modules/audit/audit.module.js';
import { SecurityAuditController } from './modules/audit/security-audit.controller.js';
import { AuthModule } from './modules/auth/auth.module.js';
import { AuthGuard } from './modules/auth/auth.guard.js';
import { UsersModule } from './modules/users/users.module.js';
import { ApplicationsModule } from './modules/applications/applications.module.js';
import { VersionsModule } from './modules/versions/versions.module.js';

@Controller('health')
class HealthController {
  @Public()
  @Get()
  health() {
    return { status: 'ok' };
  }
}

@Module({
  imports: [
    ConfigModule,
    DatabaseModule,
    SecurityModule,
    AuditModule,
    AuthModule,
    UsersModule,
    ApplicationsModule,
    VersionsModule,
  ],
  controllers: [HealthController, SecurityAuditController],
  providers: [
    { provide: APP_GUARD, useClass: OriginGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_FILTER, useClass: HttpExceptionFilter },
  ],
})
export class AppModule {}
