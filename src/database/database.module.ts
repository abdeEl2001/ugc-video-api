import { Module, Global } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { drizzle } from 'drizzle-orm/postgres-js';
import postgres from 'postgres';
import * as schema from './schema';

export const DRIZZLE = Symbol('DRIZZLE');

export type DrizzleDB = ReturnType<typeof drizzle<typeof schema>>;

@Global()
@Module({
  providers: [
    {
      provide: DRIZZLE,
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const connectionString = config.get<string>('DATABASE_URL')!;

        const client = postgres(connectionString, {
          max: config.get<number>('DATABASE_POOL_MAX', 20),
          idle_timeout: 30,
          connect_timeout: 10,
          ssl: config.get('DATABASE_SSL') === 'true' ? { rejectUnauthorized: true } : false,
        });

        return drizzle(client, {
          schema,
          logger: config.get('NODE_ENV') === 'development',
        });
      },
    },
  ],
  exports: [DRIZZLE],
})
export class DatabaseModule {}
