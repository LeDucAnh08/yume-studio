const path = require('node:path');
require('dotenv').config({ path: path.resolve(__dirname, '../backend/.env'), override: false });
process.env.TS_NODE_PROJECT = path.resolve(__dirname, '../backend/tsconfig.json');
require(require.resolve('ts-node/register/transpile-only', { paths: [path.resolve(__dirname, '../backend')] }));
const db = require('../backend/src/mysql/database');
const { upgradeFeedbackPublicGallerySchema } = require('../backend/src/mysql/migrations');

(async () => {
  if (process.env.DB_ENGINE !== 'mysql') throw new Error('Configured MySQL runtime required');
  const identity = await db.initializeSql();
  if (identity.fingerprint !== process.env.MYSQL_PRIMARY_FINGERPRINT)
    throw new Error('Selected MySQL fingerprint mismatch');
  console.log(JSON.stringify({ database: identity.database, fingerprint: identity.fingerprint }));
  if (!process.argv.includes('--apply')) return;
  const expected = process.argv.find((value) => value.startsWith('--fingerprint='))?.slice('--fingerprint='.length);
  if (expected !== identity.fingerprint) throw new Error('Pass --fingerprint from the read-only check');
  await db.readSql(upgradeFeedbackPublicGallerySchema);
  console.log(JSON.stringify({ upgraded: true }));
})()
  .catch((error) => {
    console.error('Feedback schema upgrade failed: ' + (error.code || error.message));
    process.exitCode = 1;
  })
  .finally(() => db.closeSql());
