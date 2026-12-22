import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { Activity, CandlestickChart, Code2, Maximize2, RotateCcw, Search, Settings2, Volume2, MousePointer2, TrendingUp, Minus, MoveVertical, Square, Waves, Magnet, Trash2 } from 'lucide-react';
import { fetchKlines, type Candle } from './data/mexc';

type PriceLine = { applyOptions: (options: { title?: string }) => void };
type CandleSeriesApi = {
  setData: (items: unknown[]) => void;
  createPriceLine: (options: Record<string, unknown>) => PriceLine;
  removePriceLine: (line: PriceLine) => void;
};

const INTERVAL_SECONDS: Record<string, number> = {
  '1m': 60, '5m': 300, '15m': 900, '1h': 3600, '4h': 14400, '1d': 86400
};

function formatCountdown(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  return h > 0
    ? [h, m, s].map((v) => String(v).padStart(2, '0')).join(':')
    : [m, s].map((v) => String(v).padStart(2, '0')).join(':');
}

export default function App() {
  const chartHost = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const seriesRef = useRef<CandleSeriesApi | null>(null);
  const priceLineRef = useRef<PriceLine | null>(null);
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [query, setQuery] = useState('BTCUSDT');
  const [interval, setInterval] = useState('1m');
  const [status, setStatus] = useState('Conectando à MEXC…');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState('--:--');
  const [drawingTool, setDrawingTool] = useState('cursor');
  const [magnetEnabled, setMagnetEnabled] = useState(false);

  useEffect(() => {
    if (!chartHost.current) return;
    const instance = createChart(chartHost.current, {
      autoSize: true,
      layout: {
        background: { color: '#0b111b' },
        textColor: '#9aa8ba',
        fontFamily: 'Inter, system-ui, sans-serif',
        attributionLogo: false
      },
      grid: { vertLines: { color: '#172231' }, horzLines: { color: '#172231' } },
      rightPriceScale: { borderColor: '#263344' },
      timeScale: { borderColor: '#263344', timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 }
    });
    const series = instance.addSeries(CandlestickSeries, {
      upColor: '#16c784', downColor: '#ea3943', borderUpColor: '#16c784',
      borderDownColor: '#ea3943', wickUpColor: '#16c784', wickDownColor: '#ea3943',
      lastValueVisible: false,
      priceLineVisible: false
    });
    seriesRef.current = series as unknown as CandleSeriesApi;
    chart.current = instance;
    return () => {
      if (priceLineRef.current) {
        seriesRef.current?.removePriceLine(priceLineRef.current);
        priceLineRef.current = null;
      }
      instance.remove();
      chart.current = null;
      seriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('Carregando histórico MEXC…');
    setError('');
    fetchKlines(symbol, interval, 500).then((data) => {
      if (!active) return;
      setCandles(data);
      seriesRef.current?.setData(data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
      chart.current?.timeScale().fitContent();
      setStatus(`${data.length} candles carregados · MEXC`);
    }).catch((e: unknown) => {
      if (!active) return;
      setError(e instanceof Error ? e.message : 'Falha ao carregar dados');
      setStatus('Dados indisponíveis');
    });
    return () => { active = false; };
  }, [symbol, interval]);

  useEffect(() => {
    const update = () => {
      const last = candles[candles.length - 1];
      if (!last) {
        setCountdown('--:--');
        return;
      }
      const duration = INTERVAL_SECONDS[interval] ?? 60;
      const closeAt = last.time + duration;
      const remaining = Math.max(0, closeAt - Math.floor(Date.now() / 1000));
      setCountdown(formatCountdown(remaining));
    };
    update();
    const timer = window.setInterval(update, 1000);
    return () => window.clearInterval(timer);
  }, [candles, interval]);

  useEffect(() => {
    const last = candles[candles.length - 1];
    const series = seriesRef.current;
    if (!last || !series) return;
    if (priceLineRef.current) series.removePriceLine(priceLineRef.current);
    priceLineRef.current = series.createPriceLine({
      price: last.close,
      color: last.close >= last.open ? '#16c784' : '#ea3943',
      lineWidth: 1,
      lineStyle: 1,
      axisLabelVisible: true,
      title: countdown
    });
  }, [candles]);

  useEffect(() => {
    priceLineRef.current?.applyOptions({ title: countdown });
  }, [countdown]);

  function applySymbol() {
    const clean = query.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean) setSymbol(clean);
  }

  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><Activity size={18}/></span><span>CRYPTO <b>LAB</b></span><small>STUDY MODE</small></div>
      <div className="top-actions"><span className="connection"><i/> MEXC</span><button className="icon-btn" aria-label="Configurações"><Settings2 size={18}/></button></div>
    </header>
    <section className="market-bar">
      <div className="market-title"><CandlestickChart size={19}/><strong>{symbol.replace('USDT','')} <span>/ USDT</span></strong></div>
      <form className="search" onSubmit={(e) => { e.preventDefault(); applySymbol(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar ativo"/>
        <button aria-label="Buscar"><Search size={16}/></button>
      </form>
      <div className="intervals">{['1m','5m','15m','1h','4h','1d'].map((v) => <button key={v} className={interval === v ? 'active' : ''} onClick={() => setInterval(v)}>{v}</button>)}</div>
    </section>
    <section className="chart-section">
      <div className="chart-heading"><div><span className="eyebrow">GRÁFICO DE VELAS</span><strong>{symbol} · {interval}</strong></div><button className="icon-btn" aria-label="Tela cheia"><Maximize2 size={17}/></button></div>
      <div className="chart-wrap">
        <div className="drawing-toolbar" aria-label="Ferramentas de desenho">
          <button type="button" className={drawingTool === 'cursor' ? 'active' : ''} title="Cursor" aria-label="Cursor" onClick={() => setDrawingTool('cursor')}><MousePointer2/></button>
          <span className="drawing-separator"/>
          <button type="button" className={drawingTool === 'trend' ? 'active' : ''} title="Linha de tendência" aria-label="Linha de tendência" onClick={() => setDrawingTool('trend')}><TrendingUp/></button>
          <button type="button" className={drawingTool === 'horizontal' ? 'active' : ''} title="Linha horizontal" aria-label="Linha horizontal" onClick={() => setDrawingTool('horizontal')}><Minus/></button>
          <button type="button" className={drawingTool === 'vertical' ? 'active' : ''} title="Linha vertical" aria-label="Linha vertical" onClick={() => setDrawingTool('vertical')}><MoveVertical/></button>
          <button type="button" className={drawingTool === 'rectangle' ? 'active' : ''} title="Retângulo" aria-label="Retângulo" onClick={() => setDrawingTool('rectangle')}><Square/></button>
          <button type="button" className={drawingTool === 'fibonacci' ? 'active' : ''} title="Retração de Fibonacci" aria-label="Retração de Fibonacci" onClick={() => setDrawingTool('fibonacci')}><Waves/></button>
          <span className="drawing-separator"/>
          <button type="button" className={magnetEnabled ? 'active magnet-on' : ''} title={magnetEnabled ? 'Desativar ímã' : 'Ativar ímã'} aria-label="Alternar ímã" aria-pressed={magnetEnabled} onClick={() => setMagnetEnabled(v => !v)}><Magnet/></button>
          <button type="button" title="Limpar seleção de ferramenta" aria-label="Limpar ferramenta" onClick={() => setDrawingTool('cursor')}><Trash2/></button>
        </div>
        <div ref={chartHost} className="chart" />
        <div className="drawing-mode">{drawingTool === 'cursor' ? 'CURSOR' : ({trend:'LINHA DE TENDÊNCIA',horizontal:'LINHA HORIZONTAL',vertical:'LINHA VERTICAL',rectangle:'RETÂNGULO',fibonacci:'FIBONACCI'} as Record<string,string>)[drawingTool]}</div>
        {error && <div className="chart-message">{error}</div>}
      </div>
      <div className="chart-footer"><span className="status-dot"/>{status}</div>
    </section>
    <nav className="tool-dock">
      <button className="selected"><CandlestickChart/><span>Gráfico</span></button>
      <button><RotateCcw/><span>Replay</span></button>
      <button><Activity/><span>Indicadores</span></button>
      <button><Volume2/><span>Volume Lab</span></button>
      <button><Code2/><span>Editor JS</span></button>
    </nav>
    <footer className="disclaimer">
      <span>Ambiente de estudo e simulação · Sem execução de ordens</span>
      <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright (c) 2025 TradingView, Inc.</a>
    </footer>
  </main>;
}