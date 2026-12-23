import { test, expect } from '@playwright/test';

const candles = Array.from({ length: 100 }, (_, i) => {
  const open = 90000 + i * 3;
  const close = open + (i % 2 ? 12 : -8);
  return [Date.now() - (100 - i) * 60_000, open, Math.max(open, close) + 8, Math.min(open, close) - 8, close, 10 + i];
});

test.beforeEach(async ({ page }) => {
  await page.route('https://crypto-lab-market-data.criswp111.workers.dev/api/klines**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(candles) })
  );
  await page.goto('/');
});

test('abre o radar BTC com as quatro opções de alerta', async ({ page }) => {
  await expect(page.getByRole('heading', { name: 'Radar BTC' })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sobrecompra.*5m/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sobrecompra.*15m/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sobrevenda.*5m/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /Sobrevenda.*15m/ })).toBeVisible();
});

test('cada alerta pode ser ativado independentemente', async ({ page }) => {
  const sc5 = page.getByRole('button', { name: /Sobrecompra.*5m/ });
  const sv15 = page.getByRole('button', { name: /Sobrevenda.*15m/ });
  await sc5.click();
  await sv15.click();
  await expect(sc5).toHaveAttribute('aria-pressed', 'true');
  await expect(sv15).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('button', { name: /Sobrecompra.*15m/ })).toHaveAttribute('aria-pressed', 'false');
  await expect(page.getByRole('button', { name: /Sobrevenda.*5m/ })).toHaveAttribute('aria-pressed', 'false');
});

test('mostra os parâmetros do RSI PRO usados pelo radar', async ({ page }) => {
  await expect(page.getByText('RSI', { exact: true })).toBeVisible();
  await expect(page.getByText('Fechamento')).toBeVisible();
  await expect(page.getByText('EMA RSI', { exact: true })).toBeVisible();
  await expect(page.getByText(/RSI > 70 · EMA RSI > 57/)).toBeVisible();
  await expect(page.getByText(/RSI < 30 · EMA RSI < 43/)).toBeVisible();
});
