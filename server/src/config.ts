const env = (k: string, d = ''): string => process.env[k] ?? d;

export const config = {
  port: parseInt(env('APP_PORT', '5678'), 10),
  databaseUrl: env('DATABASE_URL', 'postgres://lemail:lemail@localhost:5432/lemail'),
  appSecret: env('APP_SECRET', ''),
  appOrigin: env('APP_ORIGIN', ''),
  nodeEnv: env('NODE_ENV', 'development'),
  syncIntervalSec: parseInt(env('SYNC_INTERVAL_SECONDS', '60'), 10),
  syncLookbackDays: parseInt(env('SYNC_LOOKBACK_DAYS', '30'), 10),
  webDist: env('WEB_DIST', '../../web/dist'),
};

if (!config.appSecret) {
  console.warn('[config] APP_SECRET is not set — credentials will NOT be safely encrypted. Set it in .env');
}
