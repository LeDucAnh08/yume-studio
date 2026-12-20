const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const root = path.resolve(__dirname, '../..');
const backendRoot = path.join(root, 'backend');
const backendRequire = require('node:module').createRequire(path.join(backendRoot, 'package.json'));

const mysql = backendRequire('mysql2/promise');
const bcrypt = backendRequire('bcryptjs');
process.env.TS_NODE_PROJECT = path.join(backendRoot, 'tsconfig.json');
backendRequire('ts-node/register/transpile-only');

const db = require(path.join(backendRoot, 'src/mysql/database.ts'));
const migrations = require(path.join(backendRoot, 'src/mysql/migrations.ts'));
const jobs = require(path.join(backendRoot, 'src/modules/jobs/jobs.service.ts'));
const { ensureDeliveryStorage } = require(
  path.join(backendRoot, 'src/modules/albums/albumTransport.ts'),
);
const { createSqlApp } = require(path.join(backendRoot, 'src/mysql/app.ts'));

const database = `studio_mysql_e2e_${crypto.randomBytes(8).toString('hex')}`;
const mediaDir = path.join(root, '.tmp', database);
const port = Number(process.env.E2E_API_PORT || 5012);

let adminConnection;
let httpServer;
let cleaning = false;

async function cleanup() {
  if (cleaning) return;
  cleaning = true;
  try {
    if (httpServer) {
      httpServer.closeAllConnections?.();
      await new Promise((resolve) => httpServer.close(resolve));
    }
    await db.closeSql().catch(() => {});
    if (adminConnection) {
      await adminConnection.query(`DROP DATABASE IF EXISTS \`${database}\``).catch(() => {});
      await adminConnection.end().catch(() => {});
    }
    if (fs.existsSync(mediaDir)) {
      fs.rmSync(mediaDir, { recursive: true, force: true });
    }
  } finally {
    process.exit(0);
  }
}

async function main() {
  const instanceFile = path.join(root, '.workflow-tools/mysql-local/instance.json');
  const caFile = path.join(root, '.workflow-tools/mysql-local/data/ca.pem');
  if (!fs.existsSync(instanceFile) || !fs.existsSync(caFile)) {
    throw new Error(
      'MySQL local instance metadata is missing. Run "yarn mysql:init" locally or start the CI MySQL container.',
    );
  }

  const state = JSON.parse(fs.readFileSync(instanceFile, 'utf8'));
  const ca = fs.readFileSync(caFile, 'utf8');

  fs.mkdirSync(mediaDir, { recursive: true });

  adminConnection = await mysql.createConnection({
    host: '127.0.0.1',
    port: state.port,
    user: 'root',
    password: state.rootPassword,
    ssl: { ca, rejectUnauthorized: true },
  });

  await adminConnection.query(
    `CREATE DATABASE \`${database}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci`,
  );
  await adminConnection.changeUser({ database });

  const unit = new db.SqlUnit(adminConnection);
  await migrations.applyFreshSchema(unit);
  await migrations.upgradeSaleSchema(unit);
  await migrations.upgradeEmailSchema(unit);
  await migrations.upgradePrintSchema(unit);
  await migrations.upgradeClassCrmSchema(unit);
  await migrations.upgradeClassFeedbackSchema(unit);
  await migrations.upgradeCostumeCompensationSchema(unit);
  await migrations.upgradeClassDepositPackageSchema(unit);

  Object.assign(process.env, {
    NODE_ENV: 'test',
    DB_ENGINE: 'mysql',
    MYSQL_HOST: '127.0.0.1',
    MYSQL_PORT: String(state.port),
    MYSQL_DATABASE: database,
    MYSQL_USER: 'root',
    MYSQL_PASSWORD: state.rootPassword,
    MYSQL_SSL: 'true',
    MYSQL_SSL_CA: ca,
    JWT_SECRET: 'mysql-e2e-test-secret-32-characters',
    JWT_EXPIRES_IN: '1h',
    CORS_ORIGIN: 'http://127.0.0.1:4011',
    CLIENT_PORTAL_ENABLED: 'true',
    CLIENT_WORKFLOW_ENABLED: 'true',
    CONCEPT_BOOKING_ENABLED: 'true',
    EMAIL_ENABLED: 'false',
    SEPAY_ENABLED: 'false',
    BACKGROUND_JOBS_MODE: 'legacy',
    UPLOAD_DIR: path.join(mediaDir, 'packages'),
    PORTFOLIO_UPLOAD_DIR: path.join(mediaDir, 'portfolio'),
    PRIVATE_DELIVERY_DIR: path.join(mediaDir, 'delivery'),
    PRINT_MEDIA_DIR: path.join(mediaDir, 'print'),
  });

  const identity = await db.initializeSql();
  process.env.MYSQL_PRIMARY_FINGERPRINT = identity.fingerprint;
  await jobs.initializeSqlRuntime();
  await ensureDeliveryStorage();

  await db.transaction(async (tx) => {
    const now = new Date();
    const adminHash = await bcrypt.hash('E2eAdmin123!', 10);
    await tx.insert('users', {
      role_id: 1,
      username: 'e2e.admin',
      name: 'E2E Admin',
      password_hash: adminHash,
      is_active: true,
      created_at: now,
      updated_at: now,
    });

    await tx.insert('yearbook_packages', {
      name: 'Gói E2E MySQL',
      price_per_member: 500000,
      duration: 'full_day',
      description: 'Gói kỷ yếu phục vụ kiểm thử E2E trên MySQL',
      is_popular: true,
      created_at: now,
      updated_at: now,
    });

    const costumeTypeId = await tx.insert('costume_types', {
      name: 'Áo dài',
      description: 'Trang phục truyền thống',
      created_at: now,
      updated_at: now,
    });

    const costumeId = await tx.insert('costumes', {
      costume_type_id: costumeTypeId,
      name: 'Áo dài E2E',
      description: 'Trang phục kiểm thử E2E',
      gender: 'female',
      item_kind: 'clothing',
      is_rental_item: true,
      rental_price: 200000,
      rental_daily_price: 150000,
      rental_security_deposit: 100000,
      created_at: now,
      updated_at: now,
    });

    await tx.insert('costume_inventory', {
      costume_id: costumeId,
      size: 'M',
      condition: 'good',
      quantity: 5,
    });

    for (const kind of ['materials', 'sizes', 'frames', 'glasses']) {
      await tx.insert(`print_${kind}`, {
        name: `E2E ${kind}`,
        extra_price: kind === 'materials' ? 15000 : 0,
        created_at: now,
        updated_at: now,
      });
    }
  });

  const app = createSqlApp();
  httpServer = app.listen(port, '127.0.0.1', () => {
    console.log(`MySQL E2E API ready on http://127.0.0.1:${port} (${database})`);
  });
}

process.on('SIGINT', () => void cleanup());
process.on('SIGTERM', () => void cleanup());

main().catch(async (error) => {
  console.error(error);
  await cleanup();
  process.exit(1);
});
