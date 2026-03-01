import { NestFactory } from '@nestjs/core';
import { ValidationPipe, VersioningType } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import * as helmet from 'helmet';
import * as compression from 'compression';
import * as cookieParser from 'cookie-parser';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { TransformInterceptor } from './common/interceptors/transform.interceptor';
import { LoggingInterceptor } from './common/interceptors/logging.interceptor';
import * as Sentry from '@sentry/node';

async function bootstrap() {
  const app = await NestFactory.create(AppModule, {
    // Raw body needed for Stripe webhook signature verification
    rawBody: true,
    bufferLogs: true,
  });

  const config = app.get(ConfigService);
  const nodeEnv = config.get<string>('nodeEnv');
  const port = config.get<number>('port', 3000);
  const frontendUrl = config.get<string>('frontendUrl');

  // ── Sentry error tracking ──────────────────────────────────────────────────
  const sentryDsn = config.get<string>('sentryDsn');
  if (sentryDsn && nodeEnv === 'production') {
    Sentry.init({ dsn: sentryDsn, environment: nodeEnv, tracesSampleRate: 0.1 });
  }

  // ── Security middleware ────────────────────────────────────────────────────
  app.use(helmet.default({
    crossOriginEmbedderPolicy: false, // needed for video playback
  }));
  app.use(compression());
  app.use(cookieParser(config.get<string>('appSecret')));

  // ── CORS ──────────────────────────────────────────────────────────────────
  app.enableCors({
    origin: nodeEnv === 'production' ? [frontendUrl!] : true,
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'x-workspace-id'],
  });

  // ── API versioning ────────────────────────────────────────────────────────
  app.setGlobalPrefix('api');
  app.enableVersioning({
    type: VersioningType.URI,
    defaultVersion: '1',
  });

  // ── Global pipes ──────────────────────────────────────────────────────────
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,           // strip unknown properties
      forbidNonWhitelisted: true,
      transform: true,           // auto-transform to DTO types
      transformOptions: { enableImplicitConversion: true },
    }),
  );

  // ── Global filters & interceptors ─────────────────────────────────────────
  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(
    new LoggingInterceptor(),
    new TransformInterceptor(),
  );

  // ── Swagger (development only) ────────────────────────────────────────────
  if (nodeEnv !== 'production') {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('UGC Video Builder API')
      .setDescription('Production-grade SaaS UGC video builder backend')
      .setVersion('1.0')
      .addBearerAuth()
      .addCookieAuth('refresh_token')
      .addTag('auth', 'Authentication endpoints')
      .addTag('workspaces', 'Workspace management')
      .addTag('projects', 'Video project management')
      .addTag('media', 'Media asset management')
      .addTag('ai', 'AI generation services')
      .addTag('rendering', 'Video rendering pipeline')
      .addTag('billing', 'Stripe billing & subscriptions')
      .addTag('credits', 'Credit management')
      .addTag('admin', 'Admin dashboard')
      .addTag('analytics', 'Usage analytics')
      .build();

    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document, {
      swaggerOptions: { persistAuthorization: true },
    });
    console.log(`📚 Swagger docs: http://localhost:${port}/api/docs`);
  }

  // ── Health check ──────────────────────────────────────────────────────────
  app.getHttpAdapter().get('/health', (_, res) => {
    res.json({ status: 'ok', timestamp: new Date().toISOString(), env: nodeEnv });
  });

  await app.listen(port);

  console.log(`
  ╔══════════════════════════════════════════════════════════╗
  ║         UGC Video Builder API — Server Started          ║
  ╠══════════════════════════════════════════════════════════╣
  ║  🚀 URL:      http://localhost:${port}                      ║
  ║  🌍 Env:      ${nodeEnv?.padEnd(10)}                        ║
  ║  📚 Docs:     http://localhost:${port}/api/docs              ║
  ║  🔧 Adminer:  http://localhost:8080                       ║
  ║  📮 MailHog:  http://localhost:8025                       ║
  ║  🗄️  MinIO:   http://localhost:9001                       ║
  ╚══════════════════════════════════════════════════════════╝
  `);
}

bootstrap().catch((err) => {
  console.error('Fatal error during bootstrap:', err);
  process.exit(1);
});
