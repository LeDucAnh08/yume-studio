import path from 'node:path';
import dotenv from 'dotenv';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

/** Khởi chạy SQL worker xử lý các background job trong queue. */
async function run() {
  await (await import('../mysql/worker')).runSqlWorker();
}

if (require.main === module) {
  void run().catch(async () => {
    console.error('[Jobs] Worker startup failed; verify database and namespace');
    await (await import('../modules/jobs/jobs.service')).closeSqlQueues();
    await (await import('../mysql/database')).closeSql();
    process.exitCode = 1;
  });
}
