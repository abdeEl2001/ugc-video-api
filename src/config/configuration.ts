export default () => ({
  // App
  nodeEnv: process.env.NODE_ENV || 'development',
  port: parseInt(process.env.APP_PORT || '3000', 10),
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  frontendUrl: process.env.FRONTEND_URL || 'http://localhost:3001',
  appSecret: process.env.APP_SECRET || 'fallback-secret-change-in-prod',
  internalApiKey: process.env.INTERNAL_API_KEY || 'fallback-internal-key',

  // Database
  database: {
    url: process.env.DATABASE_URL,
    host: process.env.DATABASE_HOST || 'localhost',
    port: parseInt(process.env.DATABASE_PORT || '5432', 10),
    name: process.env.DATABASE_NAME || 'ugcbuilder',
    user: process.env.DATABASE_USER || 'ugcuser',
    password: process.env.DATABASE_PASSWORD || 'ugcpassword',
    ssl: process.env.DATABASE_SSL === 'true',
    poolMin: parseInt(process.env.DATABASE_POOL_MIN || '2', 10),
    poolMax: parseInt(process.env.DATABASE_POOL_MAX || '20', 10),
  },

  // Redis
  redis: {
    url: process.env.REDIS_URL || 'redis://localhost:6379',
    host: process.env.REDIS_HOST || 'localhost',
    port: parseInt(process.env.REDIS_PORT || '6379', 10),
    password: process.env.REDIS_PASSWORD || '',
    db: parseInt(process.env.REDIS_DB || '0', 10),
    tls: process.env.REDIS_TLS === 'true',
  },

  // JWT
  jwt: {
    accessSecret: process.env.JWT_ACCESS_SECRET || 'fallback-access-secret',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'fallback-refresh-secret',
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || '15m',
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || '30d',
  },

  // Google OAuth
  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    callbackUrl: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3000/api/v1/auth/google/callback',
  },

  // AWS
  aws: {
    region: process.env.AWS_REGION || 'us-east-1',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    s3: {
      bucketUploads: process.env.AWS_S3_BUCKET_UPLOADS || 'ugcbuilder-uploads-dev',
      bucketRenders: process.env.AWS_S3_BUCKET_RENDERS || 'ugcbuilder-renders-dev',
      bucketBrand: process.env.AWS_S3_BUCKET_BRAND || 'ugcbuilder-brand-dev',
      endpoint: process.env.S3_ENDPOINT,
      forcePathStyle: process.env.S3_FORCE_PATH_STYLE === 'true',
    },
    cloudfront: {
      domain: process.env.AWS_CLOUDFRONT_DOMAIN || '',
    },
  },

  // Stripe
  stripe: {
    secretKey: process.env.STRIPE_SECRET_KEY || '',
    webhookSecret: process.env.STRIPE_WEBHOOK_SECRET || '',
    publishableKey: process.env.STRIPE_PUBLISHABLE_KEY || '',
    prices: {
      starterMonthly: process.env.STRIPE_PRICE_STARTER_MONTHLY || '',
      starterYearly: process.env.STRIPE_PRICE_STARTER_YEARLY || '',
      proMonthly: process.env.STRIPE_PRICE_PRO_MONTHLY || '',
      proYearly: process.env.STRIPE_PRICE_PRO_YEARLY || '',
      agencyMonthly: process.env.STRIPE_PRICE_AGENCY_MONTHLY || '',
      agencyYearly: process.env.STRIPE_PRICE_AGENCY_YEARLY || '',
    },
  },

  // OpenAI
  openai: {
    apiKey: process.env.OPENAI_API_KEY || '',
    modelScript: process.env.OPENAI_MODEL_SCRIPT || 'gpt-4-turbo',
    modelFast: process.env.OPENAI_MODEL_FAST || 'gpt-3.5-turbo',
  },

  // ElevenLabs
  elevenlabs: {
    apiKey: process.env.ELEVENLABS_API_KEY || '',
    defaultVoiceId: process.env.ELEVENLABS_DEFAULT_VOICE_ID || '21m00Tcm4TlvDq8ikWAM',
  },

  // Email
  email: {
    sendgridApiKey: process.env.SENDGRID_API_KEY || '',
    from: process.env.EMAIL_FROM || 'noreply@ugcbuilder.com',
    fromName: process.env.EMAIL_FROM_NAME || 'UGC Builder',
  },

  // Rate limiting
  throttle: {
    ttl: parseInt(process.env.THROTTLE_TTL || '60000', 10),
    limit: parseInt(process.env.THROTTLE_LIMIT || '100', 10),
  },

  // Sentry
  sentryDsn: process.env.SENTRY_DSN || '',

  // Workers
  worker: {
    concurrencyRender: parseInt(process.env.WORKER_CONCURRENCY_RENDER || '2', 10),
    concurrencyAi: parseInt(process.env.WORKER_CONCURRENCY_AI || '10', 10),
    concurrencyEmail: parseInt(process.env.WORKER_CONCURRENCY_EMAIL || '20', 10),
    tempDir: process.env.TEMP_DIR || '/tmp/ugcbuilder',
    maxUploadSizeMb: parseInt(process.env.MAX_UPLOAD_SIZE_MB || '500', 10),
  },
});
