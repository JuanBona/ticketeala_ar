// API entry point: loads apps/api/.env, starts the engine results consumer and the HTTP server.
import 'dotenv/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { configureApp } from './configure-app.js';
import { VerifyResultConsumer } from './rendiciones/verify-result-consumer.js';

const DEFAULT_PORT = 3000;

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule);
  configureApp(app);
  app.enableShutdownHooks();
  // D23: starts reading engine results; only here, so tests that build the app need no Redis.
  await app.get(VerifyResultConsumer).start();
  await app.listen(process.env.PORT ?? DEFAULT_PORT);
}
await bootstrap();
