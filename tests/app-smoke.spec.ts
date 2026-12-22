import { test, expect } from '@playwright/test';

const candles = Array.from({ length: 60 }, (_, i) => {
  const open = 90000 + i * 3;
  const close = open + (i % 2 ? 12 : -8);
  return [Date.now() - (60 - i) * 60_000, open, Math.max(open, close) + 8, Math.min(open, close) - 8, close, 10 + i];
});

test.beforeEach(async ({ page }) => {
  await page.route('https://crypto-lab-market-data.criswp111.workers.dev/api/klines**', route =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(candles) })
  );
  await page.goto('/');
});

test('abre o CRYPTO LAB com CoinGlass como gráfico principal', async ({ page }) => {
  await expect(page.locator('.app-shell')).toBeVisible();
  await expect(page.locator('.coinglass-view')).toBeVisible();
  await expect(page.locator('iframe[title="CoinGlass Legend"]')).toHaveAttribute('src', 'https://www.coinglass.com/pt/legend/OjyUn3pU');
});

test('mantém somente as duas abas inferiores solicitadas', async ({ page }) => {
  await expect(page.locator('.tool-dock button')).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Gráfico' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Monitor de Volume' })).toBeVisible();
});

test('abre o monitor de volume e apresenta candles recebidos', async ({ page }) => {
  await page.getByRole('button', { name: 'Monitor de Volume' }).click();
  await expect(page.locator('.volume-monitor')).toBeVisible();
  await expect(page.locator('.volume-list-row')).toHaveCount(12);
  await expect(page.getByText('Candles analisados')).toBeVisible();
});

test('permite voltar do monitor para o gráfico CoinGlass', async ({ page }) => {
  await page.getByRole('button', { name: 'Monitor de Volume' }).click();
  await page.getByRole('button', { name: 'Gráfico' }).click();
  await expect(page.locator('.coinglass-view')).toBeVisible();
  await expect(page.locator('iframe[title="CoinGlass Legend"]')).toBeVisible();
});

test('permite pesquisar outro ativo e alterar o período', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Buscar ativo' }).fill('ETHUSDT');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.locator('.market-title')).toContainText('ETH');
  await page.getByRole('button', { name: '5m', exact: true }).click();
  await expect(page.locator('.market-bar')).toContainText('5m');
});
