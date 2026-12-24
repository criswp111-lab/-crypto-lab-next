import { useCallback, useEffect, useRef, useState } from 'react';
import { Activity, Bell, BellRing, ShieldCheck, Wifi, BarChart3 } from 'lucide-react';
import { fetchKlines, type Candle } from './data/mexc';
import { Capacitor } from '@capacitor/core';
import { LocalNotifications } from '@capacitor/local-notifications';
import { BackgroundRadar } from './nativeRadar';

type Side = 'overbought' | 'oversold';
type Timeframe = '5m' | '15m';
type Signal = { side: Side; timeframe: Timeframe; rsi: number; ema: number; candleTime: number; close: number };
type AlertKey = 'overbought5' | 'overbought15' | 'oversold5' | 'oversold15';
type AppTab = 'radar' | 'volume';

const SECONDS: Record<Timeframe, number> = { '5m': 300, '15m': 900 };
const LABELS: Record<AlertKey, string> = {
  overbought5: 'Sobrecompra · 5 minutos',
  overbought15: 'Sobrecompra · 15 minutos',
  oversold5: 'Sobrevenda · 5 minutos',
  oversold15: 'Sobrevenda · 15 minutos'
};

function rsiAndEma(candles: Candle[]) {
  const closes = candles.map(c => c.close);
  if (closes.length < 65) return null;
  const changes = closes.slice(1).map((v, i) => v - closes[i]);
  let avgUp = changes.slice(0, 14).reduce((s, v) => s + Math.max(v, 0), 0) / 14;
  let avgDown = changes.slice(0, 14).reduce((s, v) => s + Math.max(-v, 0), 0) / 14;
  const values: number[] = [];
  const calc = () => avgDown === 0 ? 100 : avgUp === 0 ? 0 : 100 - 100 / (1 + avgUp / avgDown);
  values.push(calc());
  for (let i = 14; i < changes.length; i++) {
    avgUp = (avgUp * 13 + Math.max(changes[i], 0)) / 14;
    avgDown = (avgDown * 13 + Math.max(-changes[i], 0)) / 14;
    values.push(calc());
  }
  const alpha = 2 / 51;
  let ema = values[0];
  const aligned: { rsi: number; ema: number }[] = [{ rsi: values[0], ema }];
  for (let i = 1; i < values.length; i++) {
    ema = values[i] * alpha + ema * (1 - alpha);
    aligned.push({ rsi: values[i], ema });
  }
  return aligned;
}

export default function App() {
  const [tab, setTab] = useState<AppTab>('radar');
  const [enabled, setEnabled] = useState<Record<AlertKey, boolean>>({
    overbought5: false, overbought15: false, oversold5: false, oversold15: false
  });
  const [signals, setSignals] = useState<Signal[]>([]);
  const [status, setStatus] = useState('Iniciando monitoramento…');
  const [lastCheck, setLastCheck] = useState<number | null>(null);
  const [permission, setPermission] = useState<NotificationPermission>(
    typeof Notification === 'undefined' ? 'denied' : Notification.permission
  );
  const [error, setError] = useState('');
  const seen = useRef<Record<string, number>>({});
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const askPermission = useCallback(async () => {
    if (Capacitor.isNativePlatform()) {
      try {
        let result = await LocalNotifications.checkPermissions();
        if (result.display !== 'granted') result = await LocalNotifications.requestPermissions();
        setPermission(result.display === 'granted' ? 'granted' : result.display === 'denied' ? 'denied' : 'default');
        if (result.display === 'granted') {
          await LocalNotifications.createChannel({ id: 'btc-alerts', name: 'Alertas BTC', description: 'Alertas do Radar BTC', sound: 'default' });
          setError('');
        } else {
          setError('Permissão de notificações não concedida. Ative nas configurações do Android.');
        }
      } catch (e) {
        setError(e instanceof Error ? e.message : 'Não foi possível solicitar a permissão de notificações.');
      }
      return;
    }
    if (typeof Notification === 'undefined') {
      setError('Este navegador não oferece notificações. Abra o app no Chrome e permita notificações.');
      return;
    }
    if (Notification.permission === 'default') {
      const result = await Notification.requestPermission();
      setPermission(result);
      if (result !== 'granted') setError('Permissão de notificações não concedida.');
      else setError('');
    } else {
      setPermission(Notification.permission);
    }
  }, []);

  const toggle = (key: AlertKey) => {
    const next = !enabledRef.current[key];
    if (next) void askPermission();
    setEnabled(current => ({ ...current, [key]: !current[key] }));
  };

  useEffect(() => {
    let alive = true;
    const check = async () => {
      try {
        const [five, fifteen] = await Promise.all([
          fetchKlines('BTCUSDT', '5m', 300),
          fetchKlines('BTCUSDT', '15m', 300)
        ]);
        if (!alive) return;
        const now = Math.floor(Date.now() / 1000);
        const sets: [Timeframe, Candle[]][] = [['5m', five], ['15m', fifteen]];
        const found: Signal[] = [];
        for (const [timeframe, rows] of sets) {
          const duration = SECONDS[timeframe];
          const closed = rows.filter(c => c.time + duration <= now);
          const calculated = rsiAndEma(closed);
          if (!calculated || closed.length === 0) continue;
          const last = closed[closed.length - 1];
          const values = calculated[calculated.length - 1];
          const keyBase = timeframe + ':' + last.time;
          const over = values.rsi > 70 && values.ema > 57;
          const under = values.rsi < 30 && values.ema < 43;
          const overKey: AlertKey = timeframe === '5m' ? 'overbought5' : 'overbought15';
          const underKey: AlertKey = timeframe === '5m' ? 'oversold5' : 'oversold15';
          if (over && enabledRef.current[overKey] && seen.current['over:' + timeframe] !== last.time) {
            found.push({ side: 'overbought', timeframe, rsi: values.rsi, ema: values.ema, candleTime: last.time, close: last.close });
            seen.current['over:' + timeframe] = last.time;
          }
          if (under && enabledRef.current[underKey] && seen.current['under:' + timeframe] !== last.time) {
            found.push({ side: 'oversold', timeframe, rsi: values.rsi, ema: values.ema, candleTime: last.time, close: last.close });
            seen.current['under:' + timeframe] = last.time;
          }
          // Marca o candle como avaliado mesmo quando não houve sinal, evitando alerta atrasado.
          seen.current['checked:' + timeframe] = last.time;
        }
        if (found.length) {
          setSignals(current => [...found, ...current].slice(0, 20));
          for (const signal of found) {
            const name = signal.side === 'overbought' ? 'SOBRECOMPRA' : 'SOBREVENDA';
            const title = 'BTC · ' + name + ' · ' + signal.timeframe;
            const body = 'RSI ' + signal.rsi.toFixed(2) + ' · EMA RSI ' + signal.ema.toFixed(2) + ' · candle fechado';
            if (Capacitor.isNativePlatform()) {
              const nativePermission = await LocalNotifications.checkPermissions();
              if (nativePermission.display === 'granted') {
                await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, channelId: 'btc-alerts', schedule: { at: new Date(Date.now() + 1000) } }] });
              }
            } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
              new Notification(title, { body, tag: 'btc-' + signal.side + '-' + signal.timeframe });
            }
          }
        }
        setLastCheck(now);
        setStatus('Monitorando BTCUSDT · atualiza a cada 20 segundos');
        setError('');
      } catch (e) {
        if (!alive) return;
        setStatus('Falha ao consultar dados');
        setError(e instanceof Error ? e.message : 'Não foi possível consultar a MEXC.');
      }
    };
    void check();
    const timer = window.setInterval(check, 20_000);
    return () => { alive = false; window.clearInterval(timer); };
  }, []);

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    let cancelled = false;
    const syncBackgroundMonitor = async () => {
      try {
        if (Object.values(enabled).some(Boolean)) {
          const permissionState = await LocalNotifications.checkPermissions();
          if (permissionState.display !== 'granted') return;
          await BackgroundRadar.start(enabled);
        } else {
          await BackgroundRadar.stop();
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : 'Não foi possível iniciar o monitoramento em segundo plano.');
      }
    };
    void syncBackgroundMonitor();
    return () => { cancelled = true; };
  }, [enabled, permission]);


  useEffect(() => {
    const handleVolumeBridge = async (event: MessageEvent) => {
      if (event.origin !== window.location.origin || !event.data || typeof event.data !== 'object') return;
      const source = event.source as Window | null;
      const reply = (data: object) => source?.postMessage(data, event.origin);
      if (event.data.type === 'volume-monitor-request-permission') {
        try {
          if (Capacitor.isNativePlatform()) {
            let p = await LocalNotifications.checkPermissions();
            if (p.display !== 'granted') p = await LocalNotifications.requestPermissions();
            if (p.display === 'granted') await LocalNotifications.createChannel({ id: 'volume-alerts', name: 'Alertas de volume MEXC', description: 'Alertas do monitor de volume', sound: 'default' });
            reply({ type: 'volume-monitor-permission-result', granted: p.display === 'granted' });
          } else if (typeof Notification !== 'undefined') {
            const p = Notification.permission === 'default' ? await Notification.requestPermission() : Notification.permission;
            reply({ type: 'volume-monitor-permission-result', granted: p === 'granted' });
          } else reply({ type: 'volume-monitor-permission-result', granted: false });
        } catch { reply({ type: 'volume-monitor-permission-result', granted: false }); }
      }
      if (event.data.type === 'volume-monitor-alert') {
        const title = String(event.data.title || 'Monitor de volume MEXC').slice(0, 100);
        const body = String(event.data.body || '').slice(0, 220);
        try {
          if (Capacitor.isNativePlatform()) {
            await LocalNotifications.createChannel({ id: 'volume-alerts', name: 'Alertas de volume MEXC', description: 'Alertas do monitor de volume', sound: 'default' });
            const p = await LocalNotifications.checkPermissions();
            if (p.display === 'granted') await LocalNotifications.schedule({ notifications: [{ id: Math.floor(Date.now() % 2147483647), title, body, channelId: 'volume-alerts', schedule: { at: new Date(Date.now() + 500) } }] });
          } else if (typeof Notification !== 'undefined' && Notification.permission === 'granted') new Notification(title, { body });
        } catch (e) { console.warn('Falha ao enviar alerta de volume', e); }
      }
    };
    window.addEventListener('message', handleVolumeBridge);
    return () => window.removeEventListener('message', handleVolumeBridge);
  }, []);

  const activeCount = Object.values(enabled).filter(Boolean).length;
  const fmt = (time: number) => new Date(time * 1000).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });

  const alertButton = (key: AlertKey, side: Side, timeframe: Timeframe) => {
    const active = enabled[key];
    return <button key={key} className={'radar-toggle ' + (active ? (side === 'overbought' ? 'is-on-red' : 'is-on-green') : '')}
      aria-pressed={active} onClick={() => toggle(key)}>
      <span className="toggle-icon">{active ? <BellRing size={19}/> : <Bell size={19}/>}</span>
      <span className="toggle-copy"><strong>{side === 'overbought' ? 'Sobrecompra' : 'Sobrevenda'}</strong><small>{timeframe} · RSI PRO</small></span>
      <span className="toggle-state">{active ? 'ATIVO' : 'DESATIVADO'}</span>
    </button>;
  };

  return <div className="app-tabs">{tab === "radar" ? <main className="radar-app">
    <header className="radar-header">
      <div className="radar-brand"><span className="radar-logo"><Activity size={20}/></span><div><strong>CRYPTO LAB</strong><small>BTC RSI RADAR</small></div></div>
      <span className="radar-market"><i/> BTCUSDT</span>
    </header>
    <section className="radar-intro">
      <span className="radar-kicker">MONITOR DE EXTREMOS DO RSI</span>
      <h1>Radar BTC</h1>
      <p>Alertas baseados na coloração do seu indicador RSI PRO (Base).</p>
      <div className="radar-status"><Wifi size={15}/><span>{status}</span></div>
    </section>
    <section className="radar-section">
      <div className="radar-section-title"><h2>Sobrecompra</h2><span className="condition-red">RSI &gt; 70 · EMA RSI &gt; 57</span></div>
      <div className="radar-buttons">{alertButton('overbought5','overbought','5m')}{alertButton('overbought15','overbought','15m')}</div>
    </section>
    <section className="radar-section">
      <div className="radar-section-title"><h2>Sobrevenda</h2><span className="condition-green">RSI &lt; 30 · EMA RSI &lt; 43</span></div>
      <div className="radar-buttons">{alertButton('oversold5','oversold','5m')}{alertButton('oversold15','oversold','15m')}</div>
    </section>
    <section className="radar-info">
      <div className="radar-info-head"><ShieldCheck size={17}/><strong>Regras do RSI PRO</strong></div>
      <div className="radar-metrics"><span>RSI <b>14</b></span><span>Fonte <b>Fechamento</b></span><span>EMA RSI <b>50</b></span></div>
      <p>O alerta só é emitido quando o candle de 5 ou 15 minutos fecha e confirma as duas condições do seu código. O mesmo candle não gera alertas repetidos.</p>
      <small>Alertas ativos: {activeCount}/4 · {permission === 'granted' ? 'Notificações permitidas' : 'Permita notificações ao ativar um alerta'}</small>
    </section>
    <section className="radar-history">
      <div className="radar-history-title"><h2>Últimos sinais</h2><span>{signals.length} registrados nesta sessão</span></div>
      {signals.length === 0 ? <div className="radar-empty">Nenhum sinal confirmado ainda.<small>O radar está aguardando o fechamento de candles com as condições do RSI PRO.</small></div> :
        signals.map((s,i)=><article className="signal-row" key={s.side+s.timeframe+s.candleTime+i}>
          <span className={'signal-dot '+(s.side==='overbought'?'red':'green')}/>
          <div><strong>{s.side==='overbought'?'SOBRECOMPRA':'SOBREVENDA'} · {s.timeframe}</strong><small>{fmt(s.candleTime)} · RSI {s.rsi.toFixed(2)} · EMA {s.ema.toFixed(2)}</small></div>
          <b>{s.close.toLocaleString('en-US',{maximumFractionDigits:2})}</b>
        </article>)}
    </section>
    <footer className="radar-footer">Dados públicos MEXC · Atualização a cada 20 segundos enquanto o app estiver aberto. Não executa operações.</footer>
  </main> : <section className="volume-tab"><iframe title="Monitor de volumes MEXC" src="./volume-monitor/index.html" /></section>}
    <nav className="app-tabbar" aria-label="Navegação principal">
      <button className={tab === 'radar' ? 'active' : ''} onClick={() => setTab('radar')}><Activity size={18}/><span>Radar RSI</span></button>
      <button className={tab === 'volume' ? 'active' : ''} onClick={() => setTab('volume')}><BarChart3 size={18}/><span>Monitor de volumes</span></button>
    </nav>
  </div>;
}
