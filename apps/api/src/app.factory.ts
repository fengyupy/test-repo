import { INestApplication, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import cookieParser from 'cookie-parser';
import helmet from 'helmet';
import { randomUUID } from 'node:crypto';
import { AppException } from './common/http/app.exception.js';
import type { ContextRequest } from './common/http/request-context.js';
import { CONFIG, AppConfig } from './config.js';

export function configureApp(app: INestApplication): AppConfig {
  const config = app.get<AppConfig>(CONFIG);
  const express = app as NestExpressApplication;
  express.set('trust proxy', config.trustProxy);
  express.disable('x-powered-by');
  app.use((request: ContextRequest, _response: unknown, next: () => void) => {
    request.requestId = randomUUID();
    next();
  });
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'"],
          styleSrc: ["'self'"],
          imgSrc: ["'self'", 'data:'],
          connectSrc: ["'self'"],
          objectSrc: ["'none'"],
          baseUri: ["'self'"],
          frameAncestors: ["'none'"],
          formAction: ["'self'"],
        },
      },
      referrerPolicy: { policy: 'no-referrer' },
    }),
  );
  app.use(cookieParser());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      exceptionFactory: (errors) => {
        const fieldErrors = Object.fromEntries(
          errors.map((error) => [
            error.property,
            Object.values(error.constraints || {})[0] || '字段值不合法',
          ]),
        );
        return AppException.validation(fieldErrors);
      },
    }),
  );
  app.setGlobalPrefix('api/v1');
  return config;
}
