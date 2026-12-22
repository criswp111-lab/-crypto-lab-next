export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume?: number;
};

const DATA_PROXY = 'https://crypto-lab-market-data.criswp111.workers.dev/api/klines';

export async function fetchKlines(symbol = 'BTCUSDT', interval = '1m', limit = 500): Promise<Candle[]> {
  const url = new URL(DATA_PROXY);
  url.search = new URLSearchParams({ symbol, interval, limit: String(limit) }).toString();

  const response = await fetch(url.toString(), {
    method: 'GET',
    headers: { Accept: 'application/json' },
    cache: 'no-store'
  });

  if (!response.ok) {
    let detail = '';
    try {
      const body = await response.json();
      detail = typeof body?.msg === 'string' ? body.msg : typeof body?.error === 'string' ? body.error : '';
    } catch {
      // Keep the HTTP status as the primary diagnostic.
    }
    throw new Error(detail || `Servidor de dados respondeu HTTP ${response.status}`);
  }

  const rows: unknown = await response.json();
  if (!Array.isArray(rows)) {
    throw new Error('A MEXC não retornou uma lista de candles válida.');
  }

  const candles = rows.map((row): Candle | null => {
    if (!Array.isArray(row) || row.length < 5) return null;
    const time = Math.floor(Number(row[0]) / 1000);
    const open = Number(row[1]);
    const high = Number(row[2]);
    const low = Number(row[3]);
    const close = Number(row[4]);
    const volume = Number(row[5]);
    if (![time, open, high, low, close].every(Number.isFinite) || time <= 0) return null;
    return { time, open, high, low, close, ...(Number.isFinite(volume) ? { volume } : {}) };
  }).filter((candle): candle is Candle => candle !== null);

  if (candles.length === 0) {
    throw new Error('A MEXC respondeu, mas não enviou candles para este ativo e período.');
  }

  return candles;
}
