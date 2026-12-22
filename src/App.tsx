import { useEffect, useRef, useState } from 'react';
import { createChart, CandlestickSeries, HistogramSeries, type IChartApi, type UTCTimestamp } from 'lightweight-charts';
import { Activity, CandlestickChart, Code2, Maximize2, RotateCcw, Search, Settings2, Volume2, MousePointer2, TrendingUp, Minus, MoveVertical, Square, Waves, Magnet, Trash2, Bot, Send } from 'lucide-react';
import { fetchKlines, type Candle } from './data/mexc';

type PriceLine = { applyOptions: (options: { title?: string }) => void };
type CandleSeriesApi = {
  setData: (items: unknown[]) => void;
  createPriceLine: (options: Record<string, unknown>) => PriceLine;
  removePriceLine: (line: PriceLine) => void;
  coordinateToPrice: (coordinate: number) => number | null;
  priceToCoordinate: (price: number) => number | null;
};
type Drawing = { tool: string; t1: number; p1: number; t2: number; p2: number };
type DataPoint = { t: number; p: number };
type DragState = { index: number; start: DataPoint; original: Drawing };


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
  const drawingLayerRef = useRef<SVGSVGElement>(null);
  const drawingInputRef = useRef<HTMLDivElement>(null);
  const chartSection = useRef<HTMLElement>(null);
  const chart = useRef<IChartApi | null>(null);
  const seriesRef = useRef<CandleSeriesApi | null>(null);
  const priceLineRef = useRef<PriceLine | null>(null);
  const volumeSeriesRef = useRef<{setData:(items:unknown[])=>void}|null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [selectedDrawing, setSelectedDrawing] = useState<number | null>(null);
  const [overlayVersion, setOverlayVersion] = useState(0);
  const [symbol, setSymbol] = useState('BTCUSDT');
  const [query, setQuery] = useState('BTCUSDT');
  const [interval, setInterval] = useState('1m');
  const [status, setStatus] = useState('Conectando à MEXC…');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [error, setError] = useState('');
  const [countdown, setCountdown] = useState('--:--');
  const [drawingTool, setDrawingTool] = useState('cursor');
  const [magnetEnabled, setMagnetEnabled] = useState(false);
  const [activeDock, setActiveDock] = useState('Gráfico');
  const [chartMode, setChartMode] = useState<'coinglass' | 'internal'>('coinglass');
  const [drawings, setDrawings] = useState<Drawing[]>([]);
  const [draft, setDraft] = useState<Drawing | null>(null);
  const [editorCode, setEditorCode] = useState('// Escreva aqui seu indicador JavaScript\\n');
  const [replayIndex, setReplayIndex] = useState(0);
  const [replayRunning, setReplayRunning] = useState(false);
  const [replayActive, setReplayActive] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [gridVisible, setGridVisible] = useState(true);
  const [assistantBusy, setAssistantBusy] = useState(false);
  const [assistantReport, setAssistantReport] = useState('');
  const [assistantError, setAssistantError] = useState('');
  const [assistantConsent, setAssistantConsent] = useState(false);
  const [diagnosticNote, setDiagnosticNote] = useState('');
  const [diagnosticSaved, setDiagnosticSaved] = useState('');

  function syncPlotLayer() {
    const host = chartHost.current;
    const ts = chart.current?.timeScale() as unknown as { width: () => number; height: () => number } | undefined;
    if (!host || !ts || !drawingLayerRef.current || !drawingInputRef.current) return;
    const width = Math.max(0, Math.min(host.clientWidth, ts.width()));
    const height = Math.max(0, host.clientHeight - ts.height());
    for (const layer of [drawingLayerRef.current, drawingInputRef.current]) {
      layer.style.left = '0px';
      layer.style.top = '0px';
      layer.style.right = 'auto';
      layer.style.bottom = 'auto';
      layer.style.width = `${width}px`;
      layer.style.height = `${height}px`;
    }
  }

  function pointFromPointer(e: React.PointerEvent<SVGSVGElement | HTMLDivElement>): DataPoint | null {
    const rect = drawingInputRef.current?.getBoundingClientRect();
    const timeScale = chart.current?.timeScale();
    if (!rect || !timeScale || !seriesRef.current) return null;
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    const rawTime = timeScale.coordinateToTime(x);
    const rawPrice = seriesRef.current.coordinateToPrice(y);
    if (rawTime === null || rawPrice === null) return null;
    const t = typeof rawTime === 'number' ? rawTime : typeof rawTime === 'string' ? Math.floor(Date.parse(rawTime + 'T00:00:00Z') / 1000) : Math.floor(Date.UTC(rawTime.year, rawTime.month - 1, rawTime.day) / 1000);
    let p = rawPrice;
    if (magnetEnabled && candles.length) {
      const nearest = candles.reduce((best, candle) => Math.abs(candle.time - t) < Math.abs(best.time - t) ? candle : best, candles[0]);
      const prices = [nearest.open, nearest.high, nearest.low, nearest.close];
      p = prices.reduce((best, value) => Math.abs(value - rawPrice) < Math.abs(best - rawPrice) ? value : best, prices[0]);
      return { t: nearest.time, p };
    }
    return { t, p };
  }

  function startDrawing(e: React.PointerEvent<HTMLDivElement>) {
    if (drawingTool === 'cursor') return;
    const point = pointFromPointer(e);
    if (!point) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedDrawing(null);
    setDraft({ tool: drawingTool, t1: point.t, p1: point.p, t2: point.t, p2: point.p });
  }
  function moveDrawing(e: React.PointerEvent<HTMLDivElement>) {
    if (!draft) return;
    const point = pointFromPointer(e);
    if (!point) return;
    setDraft(v => v ? { ...v, t2: point.t, p2: point.p } : null);
  }
  function finishDrawing(e: React.PointerEvent<HTMLDivElement>) {
    if (!draft) return;
    const point = pointFromPointer(e);
    if (point) setDrawings(v => [...v, { ...draft, t2: point.t, p2: point.p }]);
    setDraft(null);
  }
  function beginEdit(e: React.PointerEvent<SVGElement>, index: number) {
    if (drawingTool !== 'cursor') return;
    const point = pointFromPointer(e as React.PointerEvent<SVGSVGElement>);
    const drawing = drawings[index];
    if (!point || !drawing) return;
    e.preventDefault();
    e.stopPropagation();
    (e.currentTarget.ownerSVGElement ?? e.currentTarget).setPointerCapture(e.pointerId);
    setSelectedDrawing(index);
    dragRef.current = { index, start: point, original: drawing };
  }
  function moveEdit(e: React.PointerEvent<SVGSVGElement>) {
    const drag = dragRef.current;
    if (!drag) return;
    const point = pointFromPointer(e);
    if (!point) return;
    const dt = point.t - drag.start.t;
    const dp = point.p - drag.start.p;
    setDrawings(items => items.map((item, index) => index === drag.index
      ? { ...drag.original, t1: drag.original.t1 + dt, t2: drag.original.t2 + dt, p1: drag.original.p1 + dp, p2: drag.original.p2 + dp }
      : item));
  }
  function finishEdit() { dragRef.current = null; }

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
    const volumeSeries = instance.addSeries(HistogramSeries, { priceFormat: { type: 'volume' }, priceScaleId: 'volume', lastValueVisible: false, priceLineVisible: false });
    volumeSeries.priceScale().applyOptions({ scaleMargins: { top: 0.84, bottom: 0 } });
    volumeSeriesRef.current = volumeSeries as unknown as {setData:(items:unknown[])=>void};
    chart.current = instance;
    const refreshOverlay = () => { syncPlotLayer(); setOverlayVersion(v => v + 1); };
    const resizeObserver = new ResizeObserver(refreshOverlay);
    resizeObserver.observe(chartHost.current);
    requestAnimationFrame(refreshOverlay);
    instance.timeScale().subscribeVisibleLogicalRangeChange(refreshOverlay);
    instance.subscribeCrosshairMove(refreshOverlay);
    return () => {
      resizeObserver.disconnect();
      instance.timeScale().unsubscribeVisibleLogicalRangeChange(refreshOverlay);
      instance.unsubscribeCrosshairMove(refreshOverlay);
      if (priceLineRef.current) {
        seriesRef.current?.removePriceLine(priceLineRef.current);
        priceLineRef.current = null;
      }
      instance.remove();
      chart.current = null;
      seriesRef.current = null;
      volumeSeriesRef.current = null;
    };
  }, []);

  useEffect(() => {
    const onFullscreenChange = () => setIsFullscreen(document.fullscreenElement === chartSection.current);
    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, []);

  useEffect(() => {
    chart.current?.applyOptions({ grid: { vertLines: { visible: gridVisible }, horzLines: { visible: gridVisible } } });
  }, [gridVisible]);

  useEffect(() => {
    let active = true;
    setStatus('Carregando histórico MEXC…');
    setError('');
    fetchKlines(symbol, interval, 500).then((data) => {
      if (!active) return;
      setCandles(data);
      setReplayIndex(Math.max(0, data.length - 1));
      setReplayActive(false);
      setReplayRunning(false);
      seriesRef.current?.setData(data.map((c) => ({ ...c, time: c.time as UTCTimestamp })));
      volumeSeriesRef.current?.setData(data.filter(c => c.volume !== undefined).map(c => ({ time: c.time as UTCTimestamp, value: c.volume ?? 0, color: c.close >= c.open ? 'rgba(22,199,132,.42)' : 'rgba(234,57,67,.42)' })));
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
    if (!replayActive) return;
    const visible = candles.slice(0, Math.min(replayIndex + 1, candles.length));
    seriesRef.current?.setData(visible.map(c => ({ ...c, time: c.time as UTCTimestamp })));
    volumeSeriesRef.current?.setData(visible.filter(c => c.volume !== undefined).map(c => ({ time: c.time as UTCTimestamp, value: c.volume ?? 0, color: c.close >= c.open ? 'rgba(22,199,132,.42)' : 'rgba(234,57,67,.42)' })));
  }, [candles, replayIndex, replayActive]);

  useEffect(() => {
    if (!replayRunning || !replayActive) return;
    const timer = window.setInterval(() => setReplayIndex(i => { if (i >= candles.length - 1) { setReplayRunning(false); return i; } return i + 1; }), 700);
    return () => window.clearInterval(timer);
  }, [replayRunning, replayActive, candles.length]);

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
    const last = candles[replayActive ? Math.min(replayIndex, candles.length - 1) : candles.length - 1];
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
  }, [candles, replayActive, replayIndex]);

  useEffect(() => {
    priceLineRef.current?.applyOptions({ title: countdown });
  }, [countdown]);

  async function toggleFullscreen() {
    const target = chartSection.current;
    if (!target) return;
    try {
      if (document.fullscreenElement) await document.exitFullscreen();
      else if (target.requestFullscreen) await target.requestFullscreen();
      else setIsFullscreen(v => !v);
    } catch {
      setIsFullscreen(v => !v);
    }
  }

  async function analyzeChart() {
    if (!assistantConsent) { setAssistantError('Marque a autorização para enviar os dados técnicos ao GitHub público.'); return; }
    setAssistantBusy(true); setAssistantError(''); setAssistantReport(''); setDiagnosticSaved('');
    try {
      const context = {
        app: 'CRYPTO LAB',
        appVersion: 'diagnostics-v1',
        createdAt: new Date().toISOString(),
        symbol, interval, status, drawingTool, magnetEnabled,
        candleCount: candles.length, replayActive, replayIndex,
        error: error || null,
        viewport: { width: chartHost.current?.clientWidth ?? 0, height: chartHost.current?.clientHeight ?? 0 },
        drawings: drawings.slice(0, 40).map(d => ({ tool:d.tool, t1:d.t1, p1:d.p1, t2:d.t2, p2:d.p2 })),
        note: diagnosticNote.trim().slice(0, 1200)
      };
      const response = await fetch('https://crypto-lab-market-data.criswp111.workers.dev/api/diagnostics', {
        method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({ context })
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(payload.error || `Falha ao registrar diagnóstico (${response.status})`);
      setDiagnosticSaved(payload.url || '');
      setAssistantReport(payload.message || 'Diagnóstico registrado no GitHub.');
      setDiagnosticNote('');
    } catch (e) { setAssistantError(e instanceof Error ? e.message : 'Não foi possível registrar o diagnóstico.'); }
    finally { setAssistantBusy(false); }
  }

  function applySymbol() {
    const clean = query.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (clean) setSymbol(clean);
  }

  void overlayVersion;
  return <main className="app-shell">
    <header className="topbar">
      <div className="brand"><span className="brand-mark"><Activity size={18}/></span><span>CRYPTO <b>LAB</b></span><small>STUDY MODE</small></div>
      <div className="top-actions"><span className="connection"><i/> MEXC</span><button className="icon-btn" aria-label="Configurações do gráfico" title="Configurações do gráfico" onClick={() => setActiveDock(v => v === 'Configurações' ? 'Gráfico' : 'Configurações')}><Settings2 size={18}/></button></div>
    </header>
    <section className="market-bar">
      <div className="market-title"><CandlestickChart size={19}/><strong>{symbol.replace('USDT','')} <span>/ USDT</span></strong></div>
      <form className="search" onSubmit={(e) => { e.preventDefault(); applySymbol(); }}>
        <input value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Buscar ativo"/>
        <button aria-label="Buscar"><Search size={16}/></button>
      </form>
      <div className="intervals">{['1m','5m','15m','1h','4h','1d'].map((v) => <button key={v} className={interval === v ? 'active' : ''} onClick={() => setInterval(v)}>{v}</button>)}</div>
    </section>
    {activeDock === 'Gráfico' && chartMode === 'coinglass' && <section className="coinglass-view" aria-label="Gráfico CoinGlass">
      <div className="coinglass-toolbar"><div><strong>CoinGlass Legend</strong><small>Gráfico externo · ferramentas e replay nativos do CoinGlass</small></div><div className="coinglass-actions"><button onClick={() => setChartMode('internal')}>Gráfico interno</button><a href="https://www.coinglass.com/pt/legend/OjyUn3pU" target="_blank" rel="noreferrer">Abrir no navegador ↗</a></div></div>
      <iframe className="coinglass-frame" src="https://www.coinglass.com/pt/legend/OjyUn3pU" title="CoinGlass Legend" allow="fullscreen; clipboard-read; clipboard-write" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      <div className="coinglass-note">Se o CoinGlass bloquear a incorporação, use “Abrir no navegador”. Não é possível controlar os desenhos ou o replay de dentro do iframe.</div>
    </section>}
    {activeDock === 'Gráfico' && chartMode === 'internal' && <div className="internal-fallback-bar"><span>Gráfico interno de reserva</span><button onClick={() => setChartMode('coinglass')}>Voltar ao CoinGlass</button></div>}
    <section ref={chartSection} className={`chart-section${isFullscreen ? ' chart-fullscreen' : ''}${activeDock === 'Gráfico' && chartMode === 'coinglass' || activeDock === 'Volume Lab' ? ' chart-hidden' : ''}`}>
      <div className="chart-heading"><div><span className="eyebrow">GRÁFICO DE VELAS</span><strong>{symbol} · {interval}</strong></div><button className="icon-btn" aria-label={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'} title={isFullscreen ? 'Sair da tela cheia' : 'Tela cheia'} onClick={toggleFullscreen}><Maximize2 size={17}/></button></div>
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
          <button type="button" title="Apagar todos os desenhos" aria-label="Apagar desenhos" onClick={() => { setDrawings([]); setDraft(null); setSelectedDrawing(null); dragRef.current = null; }}><Trash2/></button>
        </div>
        <div ref={chartHost} className="chart" />
        <svg ref={drawingLayerRef} className="drawing-layer" aria-label="Desenhos do gráfico" onPointerMove={moveEdit} onPointerUp={finishEdit} onPointerCancel={finishEdit}>
          {[...drawings,...(draft ? [draft] : [])].map((d,i) => {
            const ts = chart.current?.timeScale();
            const x1 = ts?.timeToCoordinate(d.t1 as UTCTimestamp) ?? null;
            const x2 = ts?.timeToCoordinate(d.t2 as UTCTimestamp) ?? null;
            const y1 = seriesRef.current?.priceToCoordinate(d.p1) ?? null;
            const y2 = seriesRef.current?.priceToCoordinate(d.p2) ?? null;
            if (x1 === null || x2 === null || y1 === null || y2 === null) return null;
            const selected = selectedDrawing === i;
            const common = { stroke: selected ? '#ffffff' : '#f5c451', strokeWidth: selected ? 2.5 : 1.6, onPointerDown: (e: React.PointerEvent<SVGElement>) => beginEdit(e, i), style: { pointerEvents: 'stroke' as const, cursor: drawingTool === 'cursor' ? 'move' : 'crosshair' } };
            if(d.tool==='horizontal') return <line key={i} x1="0" x2="100%" y1={y1} y2={y1} {...common}/>;
            if(d.tool==='vertical') return <line key={i} x1={x1} x2={x1} y1="0" y2="100%" {...common}/>;
            if(d.tool==='rectangle') return <rect key={i} x={Math.min(x1,x2)} y={Math.min(y1,y2)} width={Math.max(Math.abs(x2-x1),1)} height={Math.max(Math.abs(y2-y1),1)} fill="rgba(245,196,81,.08)" {...common} style={{...common.style,pointerEvents:'all'}}/>;
            if(d.tool==='fibonacci') return <g key={i}>{[0,.236,.382,.5,.618,.786,1].map((n,j)=><line key={j} x1={x1} x2={x2} y1={y1+(y2-y1)*n} y2={y1+(y2-y1)*n} {...common}/>)}</g>;
            return <line key={i} x1={x1} y1={y1} x2={x2} y2={y2} {...common}/>;
          })}
        </svg>
        <div ref={drawingInputRef} className="drawing-input" style={{pointerEvents:drawingTool==='cursor'?'none':'auto'}} onPointerDown={startDrawing} onPointerMove={moveDrawing} onPointerUp={finishDrawing} onPointerCancel={()=>setDraft(null)} />
        <div className="drawing-mode">{drawingTool === 'cursor' ? (selectedDrawing === null ? 'SELECIONE UM DESENHO' : 'ARRASTE PARA MOVER') : ({trend:'LINHA DE TENDÊNCIA',horizontal:'LINHA HORIZONTAL',vertical:'LINHA VERTICAL',rectangle:'RETÂNGULO',fibonacci:'FIBONACCI'} as Record<string,string>)[drawingTool]}</div>
        {error && <div className="chart-message">{error}</div>}
      </div>
      <div className="chart-footer"><span className="status-dot"/>{status}</div>
    </section>
    {activeDock === 'Volume Lab' && <section className="volume-monitor"><div className="volume-monitor-heading"><div><span className="eyebrow">CRYPTO LAB</span><strong>Monitor de Volume</strong></div><span>{symbol} · {interval}</span></div><div className="volume-summary"><article><small>Volume mais recente</small><strong>{candles.length ? Number(candles[candles.length-1].volume ?? 0).toLocaleString('pt-BR',{maximumFractionDigits:2}) : '—'}</strong></article><article><small>Maior volume carregado</small><strong>{candles.length ? Math.max(...candles.map(c=>c.volume ?? 0)).toLocaleString('pt-BR',{maximumFractionDigits:2}) : '—'}</strong></article><article><small>Candles analisados</small><strong>{candles.length}</strong></article></div><div className="volume-list"><div className="volume-list-head"><span>HORÁRIO</span><span>VOLUME</span><span>DIREÇÃO</span></div>{candles.slice(-12).reverse().map((c,i)=><div className="volume-list-row" key={`${c.time}-${i}`}><span>{new Date(c.time*1000).toLocaleString('pt-BR',{day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})}</span><strong>{Number(c.volume ?? 0).toLocaleString('pt-BR',{maximumFractionDigits:2})}</strong><span className={c.close>=c.open?'volume-up':'volume-down'}>{c.close>=c.open?'Comprador':'Vendedor'}</span></div>)}</div><small className="volume-footnote">Monitor educacional com os dados públicos já carregados pelo aplicativo. Não executa ordens.</small></section>}
    <nav className="tool-dock">
      {[{name:'Gráfico',icon:<CandlestickChart/>},{name:'Volume Lab',icon:<Volume2/>}].map(item=><button key={item.name} className={activeDock===item.name?'selected':''} onClick={()=>setActiveDock(item.name)}>{item.icon}<span>{item.name==='Volume Lab'?'Monitor de Volume':item.name}</span></button>)}
    </nav>
    {activeDock!=='Gráfico' && activeDock!=='Volume Lab' && <section className="dock-panel">
      <div className="dock-panel-head"><strong>{activeDock}</strong><button onClick={()=>setActiveDock('Gráfico')}>Fechar ×</button></div>
      {activeDock==='Configurações' && <div className="dock-panel-content"><p>Ajustes de visualização</p><label className="setting-row"><input type="checkbox" checked={gridVisible} onChange={e=>setGridVisible(e.target.checked)}/> Mostrar linhas de grade</label><small>Altera as linhas horizontais e verticais do gráfico.</small></div>}
      {activeDock==='Replay' && <div className="dock-panel-content"><p>Replay educacional · {candles.length} candles disponíveis</p><input aria-label="Posição do replay" type="range" min="0" max={Math.max(0,candles.length-1)} value={Math.min(replayIndex,Math.max(0,candles.length-1))} onChange={e=>{setReplayIndex(Number(e.target.value));setReplayActive(true);setReplayRunning(false);}}/><div className="panel-actions"><button onClick={()=>{setReplayIndex(0);setReplayActive(true);setReplayRunning(false);}}>Início</button><button onClick={()=>{setReplayActive(true);setReplayRunning(false);setReplayIndex(v=>Math.min(v+1,Math.max(0,candles.length-1)));}}>Próximo candle</button><button onClick={()=>{setReplayActive(true);setReplayRunning(v=>!v);}}>{replayRunning?'Pausar':'Reproduzir'}</button><button onClick={()=>{setReplayActive(false);setReplayRunning(false);setReplayIndex(Math.max(0,candles.length-1));}}>Ao vivo</button><span>{Math.min(replayIndex+1,candles.length)} / {candles.length}</span></div><small>Replay local: candles posteriores ficam ocultos durante a simulação.</small></div>}
      {activeDock==='Indicadores' && <div className="dock-panel-content"><p>Biblioteca de indicadores</p><div className="indicator-row"><span>RSI PRO (Base)</span><span className="dev-status">Em desenvolvimento</span></div><div className="indicator-row"><span>MA 200 + EMA 365</span><span className="dev-status">Em desenvolvimento</span></div><small>Os indicadores ainda não estão ligados ao gráfico nesta versão.</small></div>}
      {activeDock==='Volume Lab' && <div className="dock-panel-content"><p>Volume por candle · MEXC</p><strong>{candles.filter(c=>c.volume!==undefined).length ? candles.filter(c=>c.volume!==undefined).length + ' candles com volume' : 'Volume indisponível'}</strong><small>O histograma de volume aparece na faixa inferior do gráfico quando o feed retorna o campo de volume.</small></div>}
      {activeDock==='Editor JS' && <div className="dock-panel-content"><textarea value={editorCode} onChange={e=>setEditorCode(e.target.value)} spellCheck={false}/><small>Editor de rascunho. O código ainda não é executado como indicador.</small></div>}
      {activeDock==='Assistente IA' && <div className="dock-panel-content assistant-panel">
        <p><strong>Central de diagnósticos do CRYPTO LAB</strong></p>
        <small>Registra informações técnicas no GitHub público para que possamos consultar os problemas e preparar correções. Não envia captura de tela nem usa API paga.</small>
        <label className="assistant-consent"><input type="checkbox" checked={assistantConsent} onChange={e=>setAssistantConsent(e.target.checked)}/> Autorizo publicar estes dados técnicos no repositório público.</label>
        <textarea value={diagnosticNote} onChange={e=>setDiagnosticNote(e.target.value)} maxLength={1200} placeholder="Descreva o que aconteceu (opcional). Ex.: desenho não acompanha o gráfico ao arrastar." />
        <button className="assistant-send" disabled={assistantBusy || !assistantConsent} onClick={analyzeChart}>{assistantBusy ? 'Salvando…' : <><Send size={15}/> Registrar diagnóstico no GitHub</>}</button>
        {assistantError && <div className="assistant-error">{assistantError}</div>}
        {assistantReport && <div className="assistant-report"><strong>Resultado</strong><p>{assistantReport}</p>{diagnosticSaved && <a href={diagnosticSaved} target="_blank" rel="noreferrer">Abrir registro no GitHub</a>}</div>}
        <small>O envio só funciona depois de configurar o segredo GITHUB_TOKEN no Worker do Cloudflare. Nunca cole o token no aplicativo ou no repositório.</small>
      </div>}
    </section>}
    <footer className="disclaimer">
      <span>Ambiente de estudo e simulação · Sem execução de ordens</span>
      <a href="https://www.tradingview.com/" target="_blank" rel="noreferrer">TradingView Lightweight Charts™ · Copyright (c) 2025 TradingView, Inc.</a>
    </footer>
  </main>;
}