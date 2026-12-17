import path from 'node:path';
import dotenv from 'dotenv';
import type { Express } from 'express';
import { databaseEngine } from './mysql/database';

dotenv.config({ path: path.resolve(__dirname, '../.env') });
// MySQL is the default engine; set DB_ENGINE=mongo explicitly only for legacy compatibility.
const app: Express = (
  databaseEngine() === 'mysql' ? require('./mysql/entry') : require('./legacyApp')
).default;
export default app;
