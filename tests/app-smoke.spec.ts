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

test('abre o laboratório e carrega candles no gráfico', async ({ page }) => {
  await expect(page.getByText('CRYPTO', { exact: false }).first()).toBeVisible();
  await expect(page.getByText(/60 candles carregados/)).toBeVisible();
  await expect(page.locator('.chart canvas').first()).toBeVisible();
});

test('troca o período e permite selecionar ferramentas de desenho', async ({ page }) => {
  await page.getByRole('button', { name: '5m', exact: true }).click();
  await expect(page.locator('.chart-heading')).toContainText('5m');

  const trend = page.getByRole('button', { name: 'Linha de tendência' });
  await trend.click();
  await expect(trend).toHaveClass(/active/);

  const magnet = page.getByRole('button', { name: 'Alternar ímã' });
  await magnet.click();
  await expect(magnet).toHaveAttribute('aria-pressed', 'true');
  await magnet.click();
  await expect(magnet).toHaveAttribute('aria-pressed', 'false');
});

test('abre replay, avança candles e pausa a reprodução', async ({ page }) => {
  await page.getByRole('button', { name: 'Replay' }).click();
  await expect(page.getByText(/Replay educacional/)).toBeVisible();
  await page.getByRole('button', { name: 'Início' }).click();
  await page.getByRole('button', { name: 'Próximo candle' }).click();
  await expect(page.getByText('2 / 60')).toBeVisible();
  await page.getByRole('button', { name: 'Reproduzir' }).click();
  await expect(page.getByRole('button', { name: 'Pausar' })).toBeVisible();
  await page.getByRole('button', { name: 'Pausar' }).click();
  await expect(page.getByRole('button', { name: 'Reproduzir' })).toBeVisible();
});

test('busca outro ativo sem depender do serviço externo', async ({ page }) => {
  await page.getByRole('textbox', { name: 'Buscar ativo' }).fill('ETHUSDT');
  await page.getByRole('button', { name: 'Buscar' }).click();
  await expect(page.locator('.market-title')).toContainText('ETH');
  await expect(page.getByText(/60 candles carregados/)).toBeVisible();
});

test('cria desenho ancorado no gráfico e permite editar sua posição', async ({ page }) => {
  await expect(page.getByText(/60 candles carregados/)).toBeVisible();
  await page.getByRole('button', { name: 'Linha de tendência' }).click();

  const input = page.locator('.drawing-input');
  const bounds = await input.boundingBox();
  expect(bounds).not.toBeNull();
  if (!bounds) throw new Error('Área de desenho não encontrada');

  const start = { x: bounds.x + 105, y: bounds.y + 105 };
  const end = { x: bounds.x + 230, y: bounds.y + 165 };
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  await page.mouse.move(end.x, end.y, { steps: 8 });
  await page.mouse.up();

  const line = page.locator('.drawing-layer line').first();
  await expect(line).toBeVisible();
  const originalX1 = Number(await line.getAttribute('x1'));
  const originalY1 = Number(await line.getAttribute('y1'));

  // Volta ao cursor e arrasta a linha para testar edição por coordenadas de preço/tempo.
  await page.getByRole('button', { name: 'Cursor' }).click();
  await line.dispatchEvent('pointerdown', {
    pointerId: 1, pointerType: 'mouse', isPrimary: true,
    clientX: bounds.x + originalX1, clientY: bounds.y + originalY1,
    button: 0, buttons: 1
  });
  await page.locator('.drawing-layer').dispatchEvent('pointermove', {
    pointerId: 1, pointerType: 'mouse', isPrimary: true,
    clientX: bounds.x + originalX1 + 35, clientY: bounds.y + originalY1 + 20,
    button: 0, buttons: 1
  });
  await page.locator('.drawing-layer').dispatchEvent('pointerup', {
    pointerId: 1, pointerType: 'mouse', isPrimary: true,
    clientX: bounds.x + originalX1 + 35, clientY: bounds.y + originalY1 + 20,
    button: 0, buttons: 0
  });

  await expect.poll(async () => Number(await line.getAttribute('x1'))).not.toBe(originalX1);
  await expect.poll(async () => Number(await line.getAttribute('y1'))).not.toBe(originalY1);
});
