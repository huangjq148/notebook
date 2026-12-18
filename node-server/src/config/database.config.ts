import 'dotenv/config';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { DefaultNamingStrategy } from 'typeorm';
import { AuditTimeSubscriber } from '../common/auditable/audit-time.subscriber';

class NotebookNamingStrategy extends DefaultNamingStrategy {
  columnName(
    propertyName: string,
    customName: string,
    embeddedPrefixes: string[],
  ): string {
    return super
      .columnName(propertyName, customName, embeddedPrefixes)
      .toLowerCase();
  }
}

const sslMode = process.env.DB_SSLMODE;

export const databaseConfig: TypeOrmModuleOptions = {
  type: 'postgres',
  host: process.env.DB_HOST || 'localhost',
  port: Number(process.env.DB_PORT || '5432'),
  username: process.env.DB_USER || process.env.DB_USERNAME || 'huangjq',
  password: process.env.DB_PASSWORD || '',
  database: process.env.DB_NAME || process.env.DB_DATABASE || 'notebook',
  ssl:
    sslMode && sslMode !== 'disable'
      ? { rejectUnauthorized: sslMode !== 'require' }
      : false,
  entities: [__dirname + '/../**/*.entity{.ts,.js}'],
  subscribers: [AuditTimeSubscriber],
  namingStrategy: new NotebookNamingStrategy(),
  // The Go migration command owns the shared schema.
  synchronize: false,
  logging: false,
};
