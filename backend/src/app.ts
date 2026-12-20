import path from 'node:path';
import dotenv from 'dotenv';
import type { Express } from 'express';

dotenv.config({ path: path.resolve(__dirname, '../.env') });

const app: Express = require('./mysql/entry').default;
export default app;
