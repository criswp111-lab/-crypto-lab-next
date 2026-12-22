export type Candle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
};

const BASE_URL = 'https://api.mexc.com/api/v3';

export async function fetchKlines(symbol = 'BTCUSDT', interval = '1m', limit = 500): Promise<Candle[]> {
  const url = new URL(`${BASE_URL}/klines`);
  url.search = new URLSearchParams({ symbol, interval, limit: String(limit) }).toString();
  const response = await fetch(url);
  if (!response.ok) throw new Error(`MEXC respondeu HTTP ${response.status}`);
  const rows: (string | number)[][] = await response.json();
  return rows.map((row) => ({
    time: Math.floor(Number(row[0]) / 1000),
    open: Number(row[1]),
    high: Number(row[2]),
    low: Number(row[3]),
    close: Number(row[4])
  })).filter((candle) => Number.isFinite(candle.time) && Number.isFinite(candle.close));
}