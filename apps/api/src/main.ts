import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './app.factory.js';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { cors: false });
  const config = configureApp(app);
  app.enableShutdownHooks();
  await app.listen(config.port, '0.0.0.0');
  Logger.log(`Version platform API listening on port ${config.port}`, 'Bootstrap');
}

bootstrap().catch((error) => {
  Logger.error(`API startup failed: ${error instanceof Error ? error.message : 'unknown error'}`);
  process.exit(1);
});
