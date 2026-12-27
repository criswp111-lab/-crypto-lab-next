const MEXC = "https://api.mexc.com/api/v3/klines";
const TIMEFRAMES = [
  { interval: "5m", seconds: 300 },
  { interval: "15m", seconds: 900 }
];
const RSI_LENGTH = 14;
const EMA_LENGTH = 50;

function calculateRsiEma(closes) {
  if (closes.length < RSI_LENGTH + EMA_LENGTH) return null;
  const changes = closes.slice(1).map((value, index) => value - closes[index]);
  let averageGain = changes.slice(0, RSI_LENGTH).reduce((sum, value) => sum + Math.max(value, 0), 0) / RSI_LENGTH;
  let averageLoss = changes.slice(0, RSI_LENGTH).reduce((sum, value) => sum + Math.max(-value, 0), 0) / RSI_LENGTH;
  const rsiValues = [];
  const currentRsi = () => averageLoss === 0 ? 100 : averageGain === 0 ? 0 : 100 - 100 / (1 + averageGain / averageLoss);
  rsiValues.push(currentRsi());
  for (let index = RSI_LENGTH; index < changes.length; index++) {
    averageGain = (averageGain * (RSI_LENGTH - 1) + Math.max(changes[index], 0)) / RSI_LENGTH;
    averageLoss = (averageLoss * (RSI_LENGTH - 1) + Math.max(-changes[index], 0)) / RSI_LENGTH;
    rsiValues.push(currentRsi());
  }
  const alpha = 2 / (EMA_LENGTH + 1);
  let ema = rsiValues[0];
  for (let index = 1; index < rsiValues.length; index++) {
    ema = rsiValues[index] * alpha + ema * (1 - alpha);
  }
  return { rsi: rsiValues[rsiValues.length - 1], ema };
}

async function fetchClosedCandles(interval, seconds) {
  const url = new URL(MEXC);
  url.search = new URLSearchParams({ symbol: "BTCUSDT", interval, limit: "300" }).toString();
  const response = await fetch(url, { headers: { Accept: "application/json" } });
  if (!response.ok) throw new Error("MEXC HTTP " + response.status + " (" + interval + ")");
  const rows = await response.json();
  if (!Array.isArray(rows)) throw new Error("Resposta MEXC inválida (" + interval + ")");
  const now = Math.floor(Date.now() / 1000);
  return rows.filter(row => Array.isArray(row) && Number(row[0]) > 0 && Number(row[0]) / 1000 + seconds <= now)
    .map(row => ({ time: Math.floor(Number(row[0]) / 1000), close: Number(row[4]) }))
    .filter(row => Number.isFinite(row.close));
}

async function sendTelegram(env, text) {
  const response = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok || !body.ok) {
    const detail = typeof body.description === "string" ? body.description : "sem descrição retornada";
    throw new Error("Telegram HTTP " + response.status + ": " + detail);
  }
}

async function runRadar(env) {
  if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || !env.RSI_STATE) {
    console.log("Radar RSI aguardando configuração de Telegram/KV.");
    return;
  }
  for (const timeframe of TIMEFRAMES) {
    const candles = await fetchClosedCandles(timeframe.interval, timeframe.seconds);
    if (candles.length < RSI_LENGTH + EMA_LENGTH) continue;
    const latest = candles[candles.length - 1];
    const values = calculateRsiEma(candles.map(candle => candle.close));
    if (!values) continue;
    const conditions = [
      { side: "overbought", active: values.rsi > 70 && values.ema > 57, label: "SOBRECOMPRA" },
      { side: "oversold", active: values.rsi < 30 && values.ema < 43, label: "SOBREVENDA" }
    ];
    for (const condition of conditions) {
      if (!condition.active) continue;
      const key = "last:" + timeframe.interval + ":" + condition.side;
      const lastSent = await env.RSI_STATE.get(key);
      if (lastSent === String(latest.time)) continue;
      const message = [
        "CRYPTO LAB · RADAR RSI",
        "BTCUSDT · " + condition.label + " · " + timeframe.interval,
        "RSI 14: " + values.rsi.toFixed(2),
        "EMA RSI 50: " + values.ema.toFixed(2),
        "Fechamento: " + latest.close,
        "Candle fechado: " + new Date(latest.time * 1000).toISOString()
      ].join("\n");
      await sendTelegram(env, message);
      await env.RSI_STATE.put(key, String(latest.time), { expirationTtl: 60 * 60 * 24 * 14 });
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return Response.json({ service: "CRYPTO LAB RSI Radar", status: "online", schedule: "*/5 * * * *", market: "BTCUSDT", timeframes: ["5m", "15m"] });
    }
    // Temporary one-time test endpoint. It is removed immediately after verification.
    if (url.pathname === "/test-telegram" && request.method === "GET") {
      if (!env.TELEGRAM_BOT_TOKEN || !env.TELEGRAM_CHAT_ID || !env.RSI_STATE ||
          url.searchParams.get("chat_id") !== env.TELEGRAM_CHAT_ID) {
        return new Response("Not found", { status: 404 });
      }
      const lockKey = "temporary:telegram-test-sent";
      const alreadySent = await env.RSI_STATE.get(lockKey);
      if (alreadySent) return new Response("Teste já utilizado.", { status: 409 });
      await env.RSI_STATE.put(lockKey, "sending", { expirationTtl: 3600 });
      try {
        await sendTelegram(env, "CRYPTO LAB — teste do Telegram concluído.\nConexão do bot confirmada.");
        await env.RSI_STATE.put(lockKey, "sent", { expirationTtl: 3600 });
        return Response.json({ ok: true, message: "Mensagem de teste enviada." });
      } catch (error) {
        await env.RSI_STATE.delete(lockKey);
        const detail = String(error && error.message ? error.message : "erro desconhecido")
          .replace(/[\\r\\n]/g, " ").slice(0, 240);
        console.error("Falha no teste do Telegram:", detail);
        return Response.json({ ok: false, error: detail }, { status: 502 });
      }
    }
    return new Response("Not found", { status: 404 });
  },
  async scheduled(controller, env, ctx) {
    ctx.waitUntil(runRadar(env).catch(error => console.error("Radar RSI:", error.message)));
  }
};