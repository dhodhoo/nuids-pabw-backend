import { INestApplication, ValidationPipe } from '@nestjs/common';

// Konfigurasi aplikasi yang dipakai oleh main.ts (lokal) dan api/index.ts (Vercel).
export function configureApp(app: INestApplication) {
  app.setGlobalPrefix('api');

  const origins = (process.env.CORS_ORIGIN ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin: origins.length > 0 ? origins : true,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
      transformOptions: { enableImplicitConversion: true },
      stopAtFirstError: false,
    }),
  );

  return app;
}
