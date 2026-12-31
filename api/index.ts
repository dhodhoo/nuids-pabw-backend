import 'reflect-metadata';
import express from 'express';
import { NestFactory } from '@nestjs/core';
import { ExpressAdapter } from '@nestjs/platform-express';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/bootstrap';

// Entry point serverless Vercel (semua request diteruskan ke /api/index.ts).
// Aplikasi Nest di-cache agar tidak dibuat ulang pada setiap request.
let server: express.Express | undefined;

async function bootstrap(): Promise<express.Express> {
  if (server) return server;
  const instance = express();
  const app = await NestFactory.create(AppModule, new ExpressAdapter(instance), {
    logger: ['error', 'warn'],
  });
  configureApp(app);
  await app.init();
  server = instance;
  return instance;
}

export default async function handler(req: express.Request, res: express.Response) {
  const app = await bootstrap();
  return app(req, res);
}
