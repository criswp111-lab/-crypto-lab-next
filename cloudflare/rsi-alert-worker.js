const MEXC="https://api.mexc.com/api/v3/klines";
const TIMEFRAMES=[{interval:"5m",seconds:300},{interval:"15m",seconds:900},{interval:"1h",seconds:3600}];
const RSI_LENGTH=14,EMA_LENGTH=50,DEFAULT_SYMBOLS=["BTCUSDT"],MAX_EXTRA_SYMBOLS=2,PAUSE_CANDLES=6,SYMBOLS_KEY="settings:symbols";
function cleanSymbol(v){return String(v||"").toUpperCase().replace(/[^A-Z0-9]/g,"").replace(/USDT$/,"");}
function fullSymbol(v){return cleanSymbol(v)+"USDT";}
function validTicker(v){return /^[A-Z0-9]{2,15}$/.test(cleanSymbol(v));}
function calculateRsiEma(closes){
 if(closes.length<RSI_LENGTH+EMA_LENGTH)return null;
 const changes=closes.slice(1).map((v,i)=>v-closes[i]);
 let gain=changes.slice(0,RSI_LENGTH).reduce((s,v)=>s+Math.max(v,0),0)/RSI_LENGTH;
 let loss=changes.slice(0,RSI_LENGTH).reduce((s,v)=>s+Math.max(-v,0),0)/RSI_LENGTH;
 const values=[],rsi=()=>loss===0?100:gain===0?0:100-100/(1+gain/loss);
 values.push(rsi());
 for(let i=RSI_LENGTH;i<changes.length;i++){gain=(gain*13+Math.max(changes[i],0))/14;loss=(loss*13+Math.max(-changes[i],0))/14;values.push(rsi());}
 const alpha=2/(EMA_LENGTH+1);let ema=values[0];for(let i=1;i<values.length;i++)ema=values[i]*alpha+ema*(1-alpha);
 return{rsi:values.at(-1),ema};
}
async function fetchClosedCandles(symbol,interval,seconds){
 const url=new URL(MEXC);const apiInterval=interval==="1h"?"60m":interval;
 url.search=new URLSearchParams({symbol,interval:apiInterval,limit:"300"}).toString();
 const response=await fetch(url,{headers:{Accept:"application/json"}});
 if(!response.ok)throw new Error("MEXC HTTP "+response.status+" ("+symbol+" "+interval+")");
 const rows=await response.json();if(!Array.isArray(rows))throw new Error("Resposta MEXC inválida");
 const now=Math.floor(Date.now()/1000);
 return rows.filter(r=>Array.isArray(r)&&Number(r[0])>0&&Number(r[0])/1000+seconds<=now)
  .map(r=>({time:Math.floor(Number(r[0])/1000),close:Number(r[4])})).filter(r=>Number.isFinite(r.close));
}
async function sendTelegram(env,message){
 const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/sendMessage",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({chat_id:env.TELEGRAM_CHAT_ID,text:message,disable_web_page_preview:true})});
 const b=await r.json().catch(()=>({}));if(!r.ok||!b.ok)throw new Error("Telegram HTTP "+r.status+": "+(b.description||"sem descrição"));
}
async function getSymbols(env){
 const v=await env.RSI_STATE.get(SYMBOLS_KEY,"json");
 if(!Array.isArray(v)||!v.includes("BTCUSDT"))return DEFAULT_SYMBOLS;
 return [...new Set(v.filter(x=>typeof x==="string"&&/^[A-Z0-9]{2,15}USDT$/.test(x)))].slice(0,3);
}
async function putSymbols(env,s){await env.RSI_STATE.put(SYMBOLS_KEY,JSON.stringify(s));}
function pauseKey(s,t){return"pause:"+s+":"+t;}
async function readPause(env,s,t){return await env.RSI_STATE.get(pauseKey(s,t),"json");}
async function pauseRadar(env,s,t){
 const candles=await fetchClosedCandles(s,t.interval,t.seconds);if(!candles.length)throw new Error("Sem candle fechado disponível para "+s+" "+t.interval);
 await env.RSI_STATE.put(pauseKey(s,t.interval),JSON.stringify({remaining:PAUSE_CANDLES,lastCandleTime:candles.at(-1).time}),{expirationTtl:1209600});
}
async function runRadar(env){
 if(!env.TELEGRAM_BOT_TOKEN||!env.TELEGRAM_CHAT_ID||!env.RSI_STATE)return;
 const symbols=await getSymbols(env);
 for(const symbol of symbols)for(const tf of TIMEFRAMES)try{
  const candles=await fetchClosedCandles(symbol,tf.interval,tf.seconds);if(candles.length<RSI_LENGTH+EMA_LENGTH)continue;
  const latest=candles.at(-1),pause=await readPause(env,symbol,tf.interval);
  if(pause&&Number.isFinite(pause.lastCandleTime)){
   const count=Math.max(0,Math.floor((latest.time-pause.lastCandleTime)/tf.seconds));
   if(count>0){const remaining=Math.max(0,Number(pause.remaining||0)-count);
    if(remaining>0){await env.RSI_STATE.put(pauseKey(symbol,tf.interval),JSON.stringify({remaining,lastCandleTime:latest.time}),{expirationTtl:1209600});continue;}
    await env.RSI_STATE.delete(pauseKey(symbol,tf.interval));
    await sendTelegram(env,"CRYPTO LAB · RADAR REATIVADO\n"+symbol+" · "+tf.interval+"\nPausa concluída após 6 candles fechados.");
   }else continue;
  }else if(pause)continue;
  const values=calculateRsiEma(candles.map(c=>c.close));if(!values)continue;
  for(const c of [{side:"overbought",active:values.rsi>70&&values.ema>57,label:"SOBRECOMPRA"},{side:"oversold",active:values.rsi<30&&values.ema<43,label:"SOBREVENDA"}]){
   if(!c.active)continue;const key="last:"+symbol+":"+tf.interval+":"+c.side;
   if(await env.RSI_STATE.get(key)===String(latest.time))continue;
   await sendTelegram(env,["CRYPTO LAB · RADAR RSI",symbol+" · "+c.label+" · "+tf.interval,"RSI 14: "+values.rsi.toFixed(2),"EMA RSI 50: "+values.ema.toFixed(2),"Fechamento: "+latest.close,"Candle fechado: "+new Date(latest.time*1000).toISOString()].join("\n"));
   await env.RSI_STATE.put(key,String(latest.time),{expirationTtl:1209600});
  }
 }catch(e){console.error("Radar RSI "+symbol+" "+tf.interval+":",e.message);}
}
async function validateSymbol(symbol){
 for(const tf of TIMEFRAMES){const candles=await fetchClosedCandles(symbol,tf.interval,tf.seconds);if(candles.length<RSI_LENGTH+EMA_LENGTH)throw new Error("Histórico insuficiente em "+tf.interval);}
}
async function handleCommand(env,message){
 if(String(message.chat?.id||"")!==String(env.TELEGRAM_CHAT_ID))return;
 const text=String(message.text||"").trim();if(!text.startsWith("/"))return;
 const parts=text.split(/\s+/),cmd=parts[0].split("@")[0].toLowerCase(),args=parts.slice(1);
 if(["/start","/ajuda","/help"].includes(cmd)){await sendTelegram(env,["CRYPTO LAB · COMANDOS","/add MOEDA — adiciona moeda (até 2 extras)","/remover MOEDA — remove moeda extra","/moedas — lista moedas","/status — situação dos radares","/pausar 5m — pausa o período em todas as moedas","/pausar BTC 5m — pausa uma moeda/período","/ativar BTC 5m — reativa manualmente","A pausa vale para sobrecompra e sobrevenda e termina após 6 candles fechados."].join("\n"));return;}
 if(cmd==="/add"){
  if(args.length!==1||!validTicker(args[0])){await sendTelegram(env,"Uso: /add ETH");return;}
  const ticker=cleanSymbol(args[0]);if(ticker==="BTC"){await sendTelegram(env,"BTC já é a moeda principal.");return;}
  const symbol=ticker+"USDT",symbols=await getSymbols(env);
  if(symbols.includes(symbol)){await sendTelegram(env,symbol+" já está sendo monitorada.");return;}
  if(symbols.length>=3){await sendTelegram(env,"Limite atingido: BTC + 2 extras. Use /remover MOEDA.");return;}
  try{await validateSymbol(symbol);symbols.push(symbol);await putSymbols(env,symbols);await sendTelegram(env,"Moeda adicionada: "+symbol+"\nCritérios iguais aos do BTC. Períodos: 5m, 15m e 1h.");}
  catch(e){await sendTelegram(env,"Não consegui adicionar "+symbol+". Verifique se o par spot existe na MEXC e tem histórico em 5m, 15m e 1h.\n"+e.message);}return;
 }
 if(cmd==="/remover"){
  if(args.length!==1||!validTicker(args[0])){await sendTelegram(env,"Uso: /remover ETH");return;}
  const symbol=fullSymbol(args[0]);if(symbol==="BTCUSDT"){await sendTelegram(env,"BTC é a moeda principal e não pode ser removida.");return;}
  const symbols=await getSymbols(env);if(!symbols.includes(symbol)){await sendTelegram(env,symbol+" não está na lista.");return;}
  await putSymbols(env,symbols.filter(x=>x!==symbol));
  for(const tf of TIMEFRAMES){await env.RSI_STATE.delete(pauseKey(symbol,tf.interval));for(const side of["overbought","oversold"])await env.RSI_STATE.delete("last:"+symbol+":"+tf.interval+":"+side);}
  await sendTelegram(env,symbol+" removida do radar.");return;
 }
 if(cmd==="/moedas"){const s=await getSymbols(env);await sendTelegram(env,"CRYPTO LAB · MOEDAS\n"+s.map((x,i)=>(i+1)+". "+x+(i===0?" (principal)":"")).join("\n")+"\nLimite: BTC + 2 extras.");return;}
 if(cmd==="/status"){
  const lines=["CRYPTO LAB · STATUS"];for(const s of await getSymbols(env))for(const tf of TIMEFRAMES){const p=await readPause(env,s,tf.interval);lines.push(s+" "+tf.interval+": "+(p?"PAUSADO ("+p.remaining+" candles restantes)":"ATIVO"));}
  await sendTelegram(env,lines.join("\n"));return;
 }
 if(cmd==="/pausar"||cmd==="/ativar"){
  let targets=[];
  if(args.length===1&&TIMEFRAMES.some(t=>t.interval===args[0].toLowerCase())){const tf=TIMEFRAMES.find(t=>t.interval===args[0].toLowerCase());targets=(await getSymbols(env)).map(symbol=>({symbol,timeframe:tf}));}
  else if(args.length===2&&validTicker(args[0])&&TIMEFRAMES.some(t=>t.interval===args[1].toLowerCase())){
   const symbol=fullSymbol(args[0]),symbols=await getSymbols(env);if(!symbols.includes(symbol)){await sendTelegram(env,symbol+" não está sendo monitorada.");return;}
   targets=[{symbol,timeframe:TIMEFRAMES.find(t=>t.interval===args[1].toLowerCase())}];
  }else{await sendTelegram(env,"Uso: /pausar 5m (todas) ou /pausar BTC 5m. Manual: /ativar BTC 5m.");return;}
  for(const t of targets)if(cmd==="/pausar")await pauseRadar(env,t.symbol,t.timeframe);else await env.RSI_STATE.delete(pauseKey(t.symbol,t.timeframe.interval));
  await sendTelegram(env,cmd==="/pausar"?"Radar pausado: "+targets.map(t=>t.symbol+" "+t.timeframe.interval).join(", ")+"\nSobrecompra e sobrevenda pausadas por 6 candles fechados.":"Radar reativado: "+targets.map(t=>t.symbol+" "+t.timeframe.interval).join(", "));return;
 }
 await sendTelegram(env,"Comando não reconhecido. Envie /ajuda.");
}
export default{
 async fetch(request,env){
  const url=new URL(request.url);
  if(url.pathname==="/health")return Response.json({service:"CRYPTO LAB RSI Radar",status:"online",schedule:"*/5 * * * *",market:"BTCUSDT + até 2 extras",timeframes:["5m","15m","1h"],commands:["add","remover","moedas","status","pausar","ativar"]});
  if(url.pathname==="/setup-webhook"&&request.method==="GET"){
   if(!env.WEBHOOK_SETUP_KEY||url.searchParams.get("key")!==env.WEBHOOK_SETUP_KEY)return new Response("Unauthorized",{status:401});
   if(await env.RSI_STATE.get("webhook:setup-used"))return new Response("Setup already completed",{status:410});
   const r=await fetch("https://api.telegram.org/bot"+env.TELEGRAM_BOT_TOKEN+"/setWebhook",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({url:url.origin+"/telegram",secret_token:env.TELEGRAM_WEBHOOK_SECRET,allowed_updates:["message"],drop_pending_updates:false})});
   const b=await r.json().catch(()=>({}));if(!r.ok||!b.ok)return Response.json({ok:false,description:b.description||"Falha ao configurar webhook"},{status:502});
   await env.RSI_STATE.put("webhook:setup-used","1");
   return Response.json({ok:true,message:"Telegram conectado ao CRYPTO LAB. Envie /ajuda no bot."});
  }
  if(url.pathname==="/telegram"&&request.method==="POST"){
   if(!env.TELEGRAM_WEBHOOK_SECRET||request.headers.get("X-Telegram-Bot-Api-Secret-Token")!==env.TELEGRAM_WEBHOOK_SECRET)return new Response("Unauthorized",{status:401});
   const update=await request.json().catch(()=>null);if(update?.message)try{await handleCommand(env,update.message);}catch(e){console.error("Telegram command:",e.message);}
   return new Response("OK");
  }
  return new Response("Not found",{status:404});
 },
 async scheduled(controller,env,ctx){ctx.waitUntil(runRadar(env).catch(e=>console.error("Radar RSI:",e.message)));}
};