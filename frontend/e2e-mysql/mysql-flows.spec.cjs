const { test, expect } = require('@playwright/test');
const { randomUUID } = require('node:crypto');

function futureVnDate(days) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(Date.now() + days * 24 * 60 * 60 * 1000));
}

test.describe('MySQL full-stack E2E flows', () => {
  test('anonymous visitor sees portfolio and is redirected from protected routes to login', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/portfolio');
    await expect(page.getByRole('link', { name: 'Đăng nhập', exact: true })).toBeVisible();

    await page.goto('/account/orders');
    await expect(page).toHaveURL(/\/login$/);

    await page.goto('/pricing');
    await expect(page).toHaveURL(/\/login$/);
  });

  test('customer registers, logs in, browses orders tabs, and views MySQL catalog', async ({
    page,
  }) => {
    const suffix = randomUUID().slice(0, 8);
    const username = `e2e.client.${suffix}`;
    const password = 'E2eClient123!';

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/register');
    await page.getByLabel('Họ tên').fill('Khách E2E MySQL');
    await page.getByLabel('Tên đăng nhập').fill(username);
    await page.getByLabel('Email nhận thông báo', { exact: true }).fill(`${username}@example.test`);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByLabel('Nhập lại mật khẩu').fill(password);
    await page.getByRole('button', { name: 'Đăng ký' }).click();
    await expect(page).toHaveURL(/\/login$/);

    await page.getByLabel('Tên đăng nhập').fill(username);
    await page.getByLabel('Mật khẩu', { exact: true }).fill(password);
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/account\/orders$/);

    await expect(page.getByRole('tab', { name: 'Chụp kỉ yếu', exact: true })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    await page.getByRole('tab', { name: 'Thuê trang phục', exact: true }).click();
    await expect(page).toHaveURL(/tab=rentals/);
    await page.getByRole('tab', { name: 'Chụp concept', exact: true }).click();
    await expect(page).toHaveURL(/tab=concepts/);
    await page.getByRole('tab', { name: 'In ảnh', exact: true }).click();
    await expect(page).toHaveURL(/tab=prints/);
    await expect(page.getByRole('link', { name: /Tạo đơn in ảnh mới/i })).toBeVisible();

    await page.setViewportSize({ width: 375, height: 812 });
    await expect
      .poll(() => page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth))
      .toBe(true);

    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/pricing');
    await expect(page.getByRole('heading', { name: 'Gói E2E MySQL', exact: true })).toBeVisible();

    await page.goto(`/costumes?receiveDate=${futureVnDate(5)}&returnDate=${futureVnDate(7)}`);
    await expect(page.getByText('Áo dài E2E')).toBeVisible();
  });

  test('admin signs in and loads MySQL operational screens', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.goto('/login');
    await page.getByLabel('Tên đăng nhập').fill('e2e.admin');
    await page.getByLabel('Mật khẩu', { exact: true }).fill('E2eAdmin123!');
    await page.getByRole('button', { name: 'Đăng nhập', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);

    await page.goto('/customers/users');
    await expect(page).toHaveURL(/\/customers\/users$/);
    await expect(page.getByText('e2e.admin')).toBeVisible();

    await page.goto('/print-orders');
    await expect(page).toHaveURL(/\/print-orders$/);

    await page.goto('/workflow-bookings');
    await expect(page).toHaveURL(/\/workflow-bookings$/);
  });
});
