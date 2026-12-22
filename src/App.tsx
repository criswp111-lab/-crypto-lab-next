import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { Activity, CandlestickChart, Code2, Maximize2, Play, RotateCcw, Search, Settings2, Volume2 } from 'lucide-react';
import { fetchKlines, type Candle } from './data/mexc';

export default function App() {
  const chartHost = useRef<HTMLDivElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [query, setQuery] = useState('BTCUSDT');
  const [interval, setInterval] = useState('1m');
  const [status, setStatus] = useState('Conectando à MEXC…');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!chartHost.current) return;
    const instance = createChart(chartHost.current, {
      autoSize: true,
      layout: { background: { color: '#0b111b' }, textColor: '#9aa8ba', fontFamily: 'Inter, system-ui, sans-serif' },
      grid: { vertLines: { color: '#172231' }, horzLines: { color: '#172231' } },
      rightPriceScale: { borderColor: '#263344' },
      timeScale: { borderColor: '#263344', timeVisible: true, secondsVisible: false },
      crosshair: { mode: 0 }
    });
    const series = instance.addSeries(CandlestickSeries, {
      upColor: '#16c784', downColor: '#ea3943', borderUpColor: '#16c784',
      borderDownColor: '#ea3943', wickUpColor: '#16c784', wickDownColor: '#ea3943'
    });
    chart.current = instance;
    (instance as IChartApi & { __candleSeries?: typeof series }).__candleSeries = series;
    return () => { instance.remove(); chart.current = null; };
  }, []);

  useEffect(() => {
    let active = true;
    setStatus('Carregando histórico MEXC…');
    setError('');
    fetchKlines(symbol, interval, 500).then((data) => {
      if (!active) return;
      setCandles(data);
      const series = (chart.current as (IChartApi & { __candleSeries?: { setData: (items: unknown[]) => void } }) | null)?.__candleSeries;
      series?.setData(data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
      chart.current?.timeScale().fitContent();
      setStatus(`${data.length} candles carregados · MEXC`);
    }).catch((e: unknown) => {
      if (!active) return;
      setError(e instanceof Error ? e.message : 'Falha ao carregar dados');
      setStatus('Dados indisponíveis');
    });
    return () => { active = false; };
  }, [symbol, interval]);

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
      <div className="chart-wrap"><div ref={chartHost} className="chart" />{error && <div className="chart-message">{error}</div>}</div>
      <div className="chart-footer"><span className="status-dot"/>{status}</div>
    </section>
    <nav className="tool-dock">
      <button className="selected"><CandlestickChart/><span>Gráfico</span></button>
      <button><RotateCcw/><span>Replay</span></button>
      <button><Activity/><span>Indicadores</span></button>
      <button><Volume2/><span>Volume Lab</span></button>
      <button><Code2/><span>Editor JS</span></button>
    </nav>
    <footer className="disclaimer">Ambiente de estudo e simulação · Sem execução de ordens</footer>
  </main>;
}