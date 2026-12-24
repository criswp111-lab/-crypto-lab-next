// Endereço do seu Worker (sem barra no final)
const API = "https://monitor-volume-status.criswp111.workers.dev";
const DAYS = 5, MINUTE = 60, CHUNK = 1800, REFRESH_MS = 60_000;
const $ = (id) => document.getElementById(id);
const state = { contracts: [], symbol: "BTC_USDT", candles: [], timer: null, lastClosedTime: 0, loading: false, connectionFailed: false };
let audioContext = null;
const fmt = (n, max=2) => Number(n).toLocaleString("pt-BR",{maximumFractionDigits:max});
const money = (n) => fmt(n, n < 1 ? 8 : 4);
const dateTime = (seconds) => new Date(seconds*1000).toLocaleString("pt-BR",{day:"2-digit",month:"2-digit",hour:"2-digit",minute:"2-digit"});
function toast(message){const el=$("toast");el.textContent=message;el.classList.add("show");setTimeout(()=>el.classList.remove("show"),2800)}
function setStatus(message,online=false){$("statusText").textContent=message;$("connectionDot").classList.toggle("online",online)}
function playAlert(){
  if(!$("soundAlert")?.checked)return;
  try{
    const AudioCtx=window.AudioContext||window.webkitAudioContext;
    if(!AudioCtx)return;
    audioContext=audioContext||new AudioCtx();
    if(audioContext.state==="suspended")audioContext.resume();
    const oscillator=audioContext.createOscillator(),gain=audioContext.createGain();
    oscillator.type="sine";oscillator.frequency.value=880;
    gain.gain.setValueAtTime(0.0001,audioContext.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.12,audioContext.currentTime+0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001,audioContext.currentTime+0.24);
    oscillator.connect(gain);gain.connect(audioContext.destination);
    oscillator.start();oscillator.stop(audioContext.currentTime+0.25);
  }catch(e){console.warn("Som indisponível",e)}
}
function sendAlert(title,body,enabled=true){
  if(!$("alertsEnabled").checked||!enabled)return;
  toast(title+" · "+body);
  playAlert();
  if(window.parent!==window){
    window.parent.postMessage({type:"volume-monitor-alert",title,body},location.origin);
  }else if("Notification"in window&&Notification.permission==="granted"){
    new Notification(title,{body});
  }
}
async function getJSON(url){if(API.includes("SEU-SUBDOMINIO"))throw new Error("configure o endereço do Worker no app.js");let response;try{response=await fetch(url,{cache:"no-store",signal:AbortSignal.timeout(12000)})}catch(e){throw new Error(navigator.onLine?"sem resposta do Worker (endereço, CORS ou rede)":"celular sem internet")}if(!response.ok)throw new Error("HTTP "+response.status);const json=await response.json();if(json.success===false)throw new Error(json.message||"Resposta inválida da MEXC");return json.data}
async function loadContracts(){const data=await getJSON(API+"/detail/country");state.contracts=(Array.isArray(data)?data:[]).filter(c=>c.quoteCoin==="USDT"&&c.settleCoin==="USDT"&&c.futureType===1&&c.state===0&&!c.isHidden).sort((a,b)=>a.symbol.localeCompare(b.symbol));}
function normalizeCandles(data){if(!data||!Array.isArray(data.time))return[];return data.time.map((t,i)=>({time:Number(t),open:Number(data.open[i]),close:Number(data.close[i]),high:Number(data.high[i]),low:Number(data.low[i]),volume:Number(data.vol[i]),amount:Number(data.amount?.[i]??0)})).filter(c=>Number.isFinite(c.volume)&&c.volume>=0)}
async function loadFiveDays(symbol){const end=Math.floor(Date.now()/1000),start=end-DAYS*86400;const all=[];for(let cursor=start;cursor<end;cursor+=CHUNK*MINUTE){const chunkEnd=Math.min(end,cursor+CHUNK*MINUTE);const url=API+"/kline/"+encodeURIComponent(symbol)+"?interval=Min1&start="+cursor+"&end="+chunkEnd;const data=await getJSON(url);all.push(...normalizeCandles(data));}const unique=new Map(all.map(c=>[c.time,c]));return [...unique.values()].sort((a,b)=>a.time-b.time).filter(c=>c.time>=start&&c.time<=end)}
function candleChange(c){return c.open?((c.close-c.open)/c.open)*100:0}
function volumeLabel(c){return c.amount>0?fmt(c.amount,0)+" USDT":fmt(c.volume,0)+" contratos"}
function avg(arr){return arr.length?arr.reduce((s,c)=>s+c.volume,0)/arr.length:0}
function renderEvent(prefix,c){if(!c){$(prefix+"Volume").textContent="—";$(prefix+"Time").textContent="Sem dados";$(prefix+"Change").textContent="—";$(prefix+"Open").textContent="—";$(prefix+"Close").textContent="—";return}$(prefix+"Volume").textContent=volumeLabel(c);$(prefix+"Time").textContent=dateTime(c.time);$(prefix+"Change").textContent=(candleChange(c)>=0?"+":"")+fmt(candleChange(c),3)+"%";$(prefix+"Open").textContent=money(c.open);$(prefix+"Close").textContent=money(c.close)}
function renderDay(closed){const start=new Date().setHours(0,0,0,0)/1000,top=closed.filter(c=>c.time>=start).reduce((a,b)=>!a||b.volume>a.volume?b:a,null);$("dayVolume").textContent=top?volumeLabel(top):"—";$("dayTime").textContent=top?"às "+new Date(top.time*1000).toLocaleTimeString("pt-BR",{hour:"2-digit",minute:"2-digit"})+" · desde 00:00":"Sem velas fechadas hoje";$("dayChange").textContent=top?(candleChange(top)>=0?"+":"")+fmt(candleChange(top),3)+"%":"—"}
function render(candles){const closed=candles.filter(c=>(c.time+MINUTE)*1000<=Date.now());if(!closed.length)return;const positive=closed.filter(c=>c.close>=c.open),negative=closed.filter(c=>c.close<c.open);const buy=positive.reduce((a,b)=>!a||b.volume>a.volume?b:a,null),sell=negative.reduce((a,b)=>!a||b.volume>a.volume?b:a,null);renderEvent("buy",buy);renderEvent("sell",sell);renderDay(closed);const last=closed[closed.length-1],baseline=closed.slice(-61,-1),average=avg(baseline),ratio=average?last.volume/average:0;$("lastVolume").textContent=volumeLabel(last);$("averageVolume").textContent="Média: "+fmt(average,0)+" contratos";$("volumeMeter").style.width=Math.min(100,ratio/4*100)+"%";$("volumeComparison").textContent=average?fmt(ratio*100,0)+"% da média das 60 velas anteriores.":"Calculando média…";$("updatedAt").textContent=new Date().toLocaleTimeString("pt-BR");}
function checkDataHealth(candles){
  const closed=candles.filter(c=>(c.time+MINUTE)*1000<=Date.now());
  if(!closed.length)return;
  const latest=closed[closed.length-1];
  state.connectionFailed=false;
  if(state.lastClosedTime&&latest.time>state.lastClosedTime){
    const average=avg(closed.slice(-61,-1)),ratio=average?latest.volume/average:0,factor=Number($("volumeFactor").value)||2;
    if(ratio>=factor)sendAlert("Volume acima da média",state.symbol+" · "+fmt(ratio,1)+"× a média das 60 velas anteriores ("+volumeLabel(latest)+")",$("volumeAlert").checked);
    else sendAlert("Nova vela recebida",state.symbol+" · "+fmt(ratio,1)+"× a média",$("updateAlert").checked);
  }
  state.lastClosedTime=Math.max(state.lastClosedTime,latest.time);
}
async function refresh({initial=false}={}){
  if(state.loading)return;
  state.loading=true;
  const symbol=state.symbol;
  try{
    setStatus("Buscando dados da MEXC…");
    const candles=await loadFiveDays(symbol);
    if(symbol!==state.symbol)return;
    if(!candles.length)throw new Error("A MEXC não retornou velas para este contrato.");
    checkDataHealth(candles);
    state.candles=candles;render(candles);
    setStatus("Conectado · "+candles.length.toLocaleString("pt-BR")+" velas carregadas",true);
  }catch(error){
    console.error(error);
    setStatus("Falha ao atualizar: "+error.message);
    if(!state.connectionFailed){
      state.connectionFailed=true;
      sendAlert("Falha na conexão",state.symbol+" · "+error.message,$("failureAlert").checked);
    }
    toast("Não foi possível atualizar os dados da MEXC.");
  }finally{state.loading=false;if(symbol!==state.symbol)refresh()}
}
function selectContract(symbol){state.symbol=symbol;$("activeSymbol").textContent=symbol.replace("_","").replace("USDT","USDT.P");$("searchResults").hidden=true;$("symbolSearch").value="";state.lastClosedTime=0;state.candles=[];refresh({initial:true});}
function searchContracts(){const q=$("symbolSearch").value.trim().toUpperCase().replace(/USDT\.P?$/,"").replace(/USDT$/,"");const matches=state.contracts.filter(c=>c.symbol.replace("_","").includes(q)).slice(0,12);const box=$("searchResults");box.innerHTML="";for(const c of matches){const b=document.createElement("button");b.className="result-item";b.innerHTML="<strong>"+c.symbol.replace("_","")+".P</strong><small>Perpétuo USDT</small>";b.addEventListener("click",()=>selectContract(c.symbol));box.appendChild(b)}box.hidden=!matches.length;if(!matches.length)toast("Nenhum contrato USDT encontrado.");}
async function enableNotifications(){
  if(window.parent!==window){window.parent.postMessage({type:"volume-monitor-request-permission"},location.origin);toast("Solicitando permissão de notificações…");return}
  if(!("Notification"in window)){toast("Este navegador não oferece notificações; os avisos na tela continuam disponíveis.");return}
  try{
    if(window.AudioContext||window.webkitAudioContext){audioContext=audioContext||new (window.AudioContext||window.webkitAudioContext)();if(audioContext.state==="suspended")await audioContext.resume();}
    const permission=await Notification.requestPermission();
    toast(permission==="granted"?"Notificações ativadas neste dispositivo.":"Permissão de notificações não concedida.");
    if(permission==="granted")sendAlert("Avisos ativados","O monitor avisará sobre conexão, atualização e falhas.",true);
  }catch(e){toast("Não foi possível ativar as notificações neste navegador.");}
}
$("searchButton").addEventListener("click",searchContracts);
$("symbolSearch").addEventListener("keydown",e=>{if(e.key==="Enter")searchContracts()});
$("clearSearch").addEventListener("click",()=>{$("symbolSearch").value="";$("searchResults").hidden=true});
$("enableNotifications").addEventListener("click",enableNotifications);
$("alertsButton").addEventListener("click",enableNotifications);
window.addEventListener("message",event=>{
  if(event.origin!==location.origin||event.data?.type!=="volume-monitor-permission-result")return;
  toast(event.data.granted?"Notificações ativadas neste celular.":"Permissão de notificações não concedida.");
});
async function start(){
  try{
    await loadContracts();
    if(!state.contracts.some(c=>c.symbol==="BTC_USDT"))throw new Error("BTC_USDT não está disponível na lista de contratos perpétuos.");
    selectContract("BTC_USDT");
    state.timer=setInterval(()=>refresh(),REFRESH_MS);
  }catch(error){
    console.error(error);setStatus("Erro ao conectar: "+error.message);
    if(!state.connectionFailed){state.connectionFailed=true;sendAlert("Falha na conexão",error.message,$("failureAlert").checked)}
    setTimeout(start,15000);
  }
}
start();