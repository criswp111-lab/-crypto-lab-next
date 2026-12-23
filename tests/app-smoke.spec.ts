import { test, expect } from '@playwright/test';

test.beforeEach(async ({ page }) => {
  await page.goto('/');
});

test('abre o radar BTC com as quatro opções de alerta', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Radar BTC' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sobrecompra 5m · RSI PRO' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sobrecompra 15m · RSI PRO' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sobrevenda 5m · RSI PRO' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sobrevenda 15m · RSI PRO' })).toBeVisible();
});

test('cada alerta pode ser ativado independentemente', async ({ page }) => {
  const sc5 = page.getByRole('button', { name: 'Sobrecompra 5m · RSI PRO' });
  const sv15 = page.getByRole('button', { name: 'Sobrevenda 15m · RSI PRO' });
  await sc5.click();
  await sv15.click();
  await expect(sc5).toHaveAttribute('aria-pressed', 'true');
  await expect(sv15).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: 'Sobrecompra 15m · RSI PRO' })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: 'Sobrevenda 5m · RSI PRO' })).toHaveAttribute('aria-pressed', 'false');
});

test('mostra os parâmetros do RSI PRO usados pelo radar', async ({ page }) => {
  await expect(page.getByText(/RSI\s*14/)).toBeVisible();
  await expect(page.getByText('Fechamento', { exact: true })).toBeVisible();
  await expect(page.getByText(/EMA RSI\s*50/)).toBeVisible();
  await expect(page.getByText(/RSI > 70 · EMA RSI > 57/)).toBeVisible();
  await expect(page.getByText(/RSI < 30 · EMA RSI < 43/)).toBeVisible();
});
