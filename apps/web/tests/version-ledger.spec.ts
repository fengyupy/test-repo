import { expect, test } from '@playwright/test';

const username = process.env.E2E_ADMIN_USERNAME;
const password = process.env.E2E_ADMIN_PASSWORD;

test.skip(
  !username || !password,
  'Set E2E_ADMIN_USERNAME and E2E_ADMIN_PASSWORD for an isolated test environment',
);

test('admin can create and audit a version ledger record', async ({ page }) => {
  const suffix = Date.now().toString(36);
  await page.goto('/login');
  await page.getByLabel('用户名').fill(username!);
  await page.getByLabel('密码', { exact: true }).fill(password!);
  await page.getByRole('button', { name: '登录平台' }).click();
  await expect(page.getByRole('heading', { name: '应用台账' })).toBeVisible();
  await page.getByRole('button', { name: '＋ 新建应用' }).click();
  await page.getByLabel(/应用名称/).fill(`验收应用-${suffix}`);
  await page.getByLabel(/应用标识/).fill(`acceptance-${suffix}`);
  await page.getByLabel(/应用负责人/).selectOption({ index: 0 });
  await page.getByRole('button', { name: '创建应用', exact: true }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByRole('link', { name: `验收应用-${suffix}` }).click();
  await page.getByRole('link', { name: '＋ 新建版本' }).click();
  await page.getByLabel(/版本号/).fill('1.0.0');
  await page.getByLabel(/版本负责人/).selectOption({ index: 1 });
  await page.getByLabel(/变更说明/).fill('验证版本创建、状态与字段级审计');
  await page.getByRole('button', { name: '创建版本', exact: true }).click();
  await expect(page.getByRole('heading', { name: /1.0.0/ })).toBeVisible();
  await page.getByRole('button', { name: '＋ 新增链接' }).click();
  await page.getByLabel(/链接名称/).fill('需求文档');
  await page.getByLabel('URL').fill('https://example.com/spec');
  await page.getByRole('button', { name: '保存链接' }).click();
  await expect(page.getByRole('link', { name: '需求文档 ↗' })).toHaveAttribute(
    'rel',
    'noopener noreferrer',
  );
  await page.getByRole('button', { name: '变更状态', exact: true }).click();
  await page.getByLabel(/目标状态/).selectOption('published');
  await page.getByLabel(/实际发布日期/).fill('2026-12-29');
  await page.getByRole('button', { name: '确认变更' }).click();
  await expect(page.getByText('已发布', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('变更状态', { exact: true }).last()).toBeVisible();
  await page.screenshot({ path: 'test-results/version-detail.png', fullPage: true });
});
