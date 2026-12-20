const path = require('node:path');
const { defineConfig } = require('@playwright/test');

const root = path.resolve(__dirname, '..');

module.exports = defineConfig({
  testDir: './e2e-mysql',
  fullyParallel: false,
  workers: 1,
  timeout: 120000,
  expect: { timeout: 15000 },
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'line',
  use: {
    actionTimeout: 15000,
    baseURL: 'http://127.0.0.1:4011',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  webServer: [
    {
      command: 'node ./frontend/e2e-mysql/mysql-e2e-server.cjs',
      cwd: root,
      url: 'http://127.0.0.1:5012/api/health',
      timeout: 120000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        E2E_API_PORT: '5012',
      },
    },
    {
      command: 'node ../node_modules/vite/bin/vite.js --host 127.0.0.1 --port 4011 --strictPort',
      cwd: __dirname,
      url: 'http://127.0.0.1:4011/portfolio',
      timeout: 120000,
      reuseExistingServer: false,
      env: {
        ...process.env,
        DEV_API_PROXY_TARGET: 'http://127.0.0.1:5012',
        VITE_CLIENT_PORTAL_ENABLED: 'true',
      },
    },
  ],
});
