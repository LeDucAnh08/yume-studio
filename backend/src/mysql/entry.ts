import { createSqlApp } from './app';
import { initializeSql, closeSql, readSql, readJson } from './database';
import { initializeSqlRuntime, sqlJobConfig } from '../modules/jobs/jobs.service';
import { ensureDeliveryStorage } from '../modules/albums/albumTransport';
import { paymentProviderConfig } from '../modules/payments/payments.dto';
import { sqlMaintenance } from './worker';
import { sqlEmailConfig } from '../modules/notifications/email.service';

const app = createSqlApp();
/** Khởi tạo MySQL, xác thực `MYSQL_PRIMARY_FINGERPRINT`, import receipt và cấu hình runtime trước khi mở HTTP API. */
async function start() {
  const identity = await initializeSql();
  if (process.env.MYSQL_PRIMARY_FINGERPRINT !== identity.fingerprint)
    throw new Error('MYSQL_PRIMARY_FINGERPRINT must match the explicitly selected MySQL database');
  sqlEmailConfig();
  await initializeSqlRuntime();
  await ensureDeliveryStorage();
  if (process.env.SEPAY_ENABLED === 'true') paymentProviderConfig();
  const receipt = await readSql((unit) =>
    unit.one(
      "SELECT marker_key,payload FROM seed_markers WHERE marker_key LIKE 'codex:mysql:import:%' LIMIT 1",
    ),
  );
  const imported = receipt ? readJson<Record<string, any>>(receipt.payload, {}) : null;
  if (
    !imported ||
    imported.targetFingerprint !== identity.fingerprint ||
    receipt!.marker_key !== 'codex:mysql:import:' + imported.snapshotSha256
  )
    throw new Error('Verified source import receipt is required before opening the MySQL API');
  const config = sqlJobConfig();
  if (config.mode === 'legacy') {
    let busy = false;
    const tick = async () => {
      if (busy) return;
      busy = true;
      try {
        await sqlMaintenance();
      } catch {
        console.error('[MySQL maintenance] Scan unavailable');
      } finally {
        busy = false;
      }
    };
    const timer = setInterval(() => void tick(), 60000);
    timer.unref();
    void tick();
  }
  const port = Number(process.env.PORT) || 5000,
    host =
      process.env.HOST?.trim() ||
      (process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PUBLIC_DOMAIN
        ? '0.0.0.0'
        : process.env.SEPAY_ENABLED === 'true' && process.env.SEPAY_MODE === 'sandbox'
          ? '127.0.0.1'
          : '0.0.0.0');
  app.listen(port, host, () => console.log(`MySQL API running on ${host}:${port}`));
}
void start().catch(async () => {
  console.error('[MySQL startup] Check schema, target fingerprint and runtime configuration');
  await closeSql();
  process.exitCode = 1;
});
export default app;
