let state = null, coin = "BTC", side = "buy", chartType = "candle", timeframe = "1H", activeTab = "orders";
let marketChart = null, candleSeries = null, lineSeries = null;
// тут міняється на бекенд і авторизацію
// авторизація пока просто картинка, без fetch и сохранень
const AUTH_BACKEND_CONFIG = { enabled: false, registerEndpoint: null, loginEndpoint: null };
const $ = id => document.getElementById(id);
const fmt = (n, d=2) => Number(n || 0).toLocaleString("en-US", {minimumFractionDigits:d, maximumFractionDigits:d});
async function api(url, options={}) {
  const response = await fetch(url, {headers:{"Content-Type":"application/json"}, ...options});
  const data = await response.json();
  if (!response.ok) throw new Error(data.error || "Помилка сервера");
  return data;
}
function notify(message) { const el=$("toast"); el.textContent=message; el.classList.add("show"); setTimeout(()=>el.classList.remove("show"),2600); }
function currentPrice(){ return state.prices[coin]; }
function renderTicker(){
  const keys=["BTC","ETH","SOL"];
  let html=keys.map(k=>`<div class="tick"><span>${k}/USDT</span><strong>${fmt(state.prices[k],state.coins[k].decimals)}</strong> <small class="${state.coins[k].change>=0?'up':'down'}">${state.coins[k].change>=0?'+':''}${state.coins[k].change.toFixed(2)}%</small></div>`).join("");
  html+=`<div class="tick"><span>24h High</span><strong>${fmt(currentPrice()*1.035)}</strong></div><div class="tick"><span>24h Low</span><strong>${fmt(currentPrice()*.972)}</strong></div><div class="tick"><span>24h Vol</span><strong>1.42B USDT</strong></div>`;
  $("ticker").innerHTML=html;
}
function renderBook(){
  const p=currentPrice(); let asks="",bids="";
  for(let i=7;i>=1;i--){let q=Math.random()*.22+.02; asks+=`<div class="book-row"><span class="down">${fmt(p*(1+i*.00025),state.coins[coin].decimals)}</span><span>${fmt(q,3)}</span><span>${fmt(q*p)}</span></div>`;}
  for(let i=1;i<=7;i++){let q=Math.random()*.22+.02; bids+=`<div class="book-row"><span class="up">${fmt(p*(1-i*.00025),state.coins[coin].decimals)}</span><span>${fmt(q,3)}</span><span>${fmt(q*p)}</span></div>`;}
  $("asks").innerHTML=asks; $("bids").innerHTML=bids; $("bookPrice").textContent=fmt(p,state.coins[coin].decimals)+" USDT";
}
function timeframeSeconds(){ return ({"1H":3600,"4H":14400,"1D":86400,"1W":604800})[timeframe] || 3600; }
function buildCandles(raw){
  const seconds=timeframeSeconds();
  // тут склеюємо свічки в нужний таймфрейм
  const grouped=new Map();
  raw.forEach(c=>{const bucket=Math.floor(c.time/seconds)*seconds;let g=grouped.get(bucket);
    if(!g) grouped.set(bucket,{time:bucket,open:c.open,high:c.high,low:c.low,close:c.close});
    else {g.high=Math.max(g.high,c.high);g.low=Math.min(g.low,c.low);g.close=c.close;}
  });
  return [...grouped.values()];
}
function removeTradingViewLink(host){
  host.querySelectorAll('a[href*="tradingview.com"], #tv-attr-logo').forEach(link=>link.remove());
  if(!host.dataset.noTradingViewLink){
    host.dataset.noTradingViewLink="true";
    new MutationObserver(()=>host.querySelectorAll('a[href*="tradingview.com"], #tv-attr-logo').forEach(link=>link.remove())).observe(host,{childList:true,subtree:true});
  }
}
function renderChart(){
  const host=$("marketChart");
  if(!marketChart){
    marketChart=LightweightCharts.createChart(host,{
      width:host.clientWidth,height:host.clientHeight,
      layout:{background:{type:"solid",color:getComputedStyle(document.body).getPropertyValue("--panel").trim()},textColor:getComputedStyle(document.body).getPropertyValue("--muted").trim()},
      grid:{vertLines:{color:"rgba(130,147,165,.10)"},horzLines:{color:"rgba(130,147,165,.10)"}},
      rightPriceScale:{borderColor:"rgba(130,147,165,.25)"},timeScale:{borderColor:"rgba(130,147,165,.25)",timeVisible:true,secondsVisible:false},
      crosshair:{mode:LightweightCharts.CrosshairMode.Normal},handleScroll:true,handleScale:true
    });
    candleSeries=marketChart.addCandlestickSeries({upColor:"#28bd83",downColor:"#e05261",borderUpColor:"#28bd83",borderDownColor:"#e05261",wickUpColor:"#28bd83",wickDownColor:"#e05261",priceLineVisible:true});
    lineSeries=marketChart.addLineSeries({color:"#40b7d8",lineWidth:2,priceLineVisible:true});
    marketChart.subscribeCrosshairMove(param=>{
      if(!param || !param.time) return;
      const bar=param.seriesData.get(candleSeries);
      if(bar) $("chartPrice").textContent=`${coin}/USDT · O ${fmt(bar.open,state.coins[coin].decimals)} · H ${fmt(bar.high,state.coins[coin].decimals)} · L ${fmt(bar.low,state.coins[coin].decimals)} · C ${fmt(bar.close,state.coins[coin].decimals)} · ${timeframe}`;
    });
    removeTradingViewLink(host);
    new ResizeObserver(()=>marketChart && marketChart.applyOptions({width:host.clientWidth,height:host.clientHeight})).observe(host);
  }
  marketChart.applyOptions({layout:{background:{type:"solid",color:getComputedStyle(document.body).getPropertyValue("--panel").trim()},textColor:getComputedStyle(document.body).getPropertyValue("--muted").trim()}});
  const candles=buildCandles(state.candle_history[coin]);
  candleSeries.setData(candles);
  lineSeries.setData(candles.map(c=>({time:c.time,value:c.close})));
  candleSeries.applyOptions({visible:chartType==="candle"});
  lineSeries.applyOptions({visible:chartType==="line"});
  marketChart.timeScale().fitContent();
  const last=candles[candles.length-1];
  $("chartPrice").textContent=`${coin}/USDT · O ${fmt(last.open,state.coins[coin].decimals)} · H ${fmt(last.high,state.coins[coin].decimals)} · L ${fmt(last.low,state.coins[coin].decimals)} · C ${fmt(last.close,state.coins[coin].decimals)} · ${timeframe}`;
}
function renderForm(){
  $("chartTitle").textContent=coin+"/USDT · "+state.coins[coin].name;
  $("coinUnit").textContent=coin;
  $("priceInput").value=currentPrice();
  $("submitOrder").textContent=(side==="buy"?"КУПИТИ ":"ПРОДАТИ ")+coin;
  $("submitOrder").classList.toggle("sell-submit",side==="sell");
  $("available").textContent=side==="buy"?fmt(state.balances.USDT)+" USDT":fmt(state.balances[coin],6)+" "+coin;
  calculate();
}
function calculate(){
  const price=Number($("priceInput").value)||0, amount=Number($("amountInput").value)||0, total=price*amount;
  $("total").textContent=fmt(total)+" USDT"; $("fee").textContent=fmt(total*.001)+" USDT";
}
function renderTable(){
  const host=$("tableContent");
  if(activeTab==="assets"){
    host.innerHTML=`<table><thead><tr><th>Актив</th><th>Баланс</th><th>Орієнтовна вартість</th></tr></thead><tbody>${Object.entries(state.balances).map(([k,v])=>`<tr><td><b>${k}</b></td><td>${fmt(v,k==="USDT"?2:6)}</td><td>${fmt(k==="USDT"?v:v*(state.prices[k]||0))} USDT</td></tr>`).join("")}</tbody></table>`;return;
  }
  const rows=activeTab==="history"?state.history:state.orders;
  if(!rows.length){host.innerHTML='<div class="empty">Поки що немає записів</div>';return;}
  host.innerHTML=`<table><thead><tr><th>Дата / час</th><th>Пара</th><th>Сторона</th><th>Тип</th><th>Ціна</th><th>Кількість</th><th>Сума</th><th>Статус</th>${activeTab==="orders"?"<th>Дія</th>":""}</tr></thead><tbody>${[...rows].reverse().map(r=>`<tr><td>${r.time}</td><td>${r.coin}/USDT</td><td class="${r.side==="buy"?"up":"down"}">${r.side==="buy"?"Купівля":"Продаж"}</td><td>${r.type==="market"?"Маркет":"Ліміт"}</td><td>${fmt(r.price)}</td><td>${fmt(r.amount,6)}</td><td>${fmt(r.total)} USDT</td><td>${r.status}</td>${activeTab==="orders"&&r.status==="Відкритий"?`<td><button class="cancel" data-cancel="${r.id}">Скасувати</button></td>`:activeTab==="orders"?"<td>—</td>":""}</tr>`).join("")}</tbody></table>`;
  host.querySelectorAll("[data-cancel]").forEach(b=>b.onclick=async()=>{try{await api("/api/cancel/"+b.dataset.cancel,{method:"POST"});await refresh();notify("Ордер скасовано");}catch(e){notify(e.message);}});
}
async function refresh(){
  state=await api("/api/state");
  $("walletBalance").textContent=fmt(state.balances.USDT)+" USDT";
  renderTicker();renderBook();renderForm();renderChart();renderTable();
}
async function tick(){
  try{await api("/api/tick",{method:"POST"});state=await api("/api/state");$("walletBalance").textContent=fmt(state.balances.USDT)+" USDT";renderTicker();renderBook();if(document.activeElement!==$("priceInput"))$("priceInput").value=currentPrice();renderChart();calculate();}catch(e){console.error(e);}
}
async function submitOrder(){
  try{
    const result=await api("/api/order",{method:"POST",body:JSON.stringify({coin,side,type:$("orderType").value,price:Number($("priceInput").value),amount:Number($("amountInput").value)})});
    $("amountInput").value="";await refresh();notify(result.message);
  }catch(e){notify(e.message);}
}
function setSide(value){side=value;$("buyTab").classList.toggle("active",side==="buy");$("sellTab").classList.toggle("active",side==="sell");renderForm();}
function setCoin(value){coin=value;$("amountInput").value="";renderTicker();renderBook();renderForm();renderChart();}
async function init(){
  state=await api("/api/state");
  $("coinSelect").innerHTML=Object.entries(state.coins).map(([k,v])=>`<option value="${k}">${k} · ${v.name}</option>`).join("");
  $("coinSelect").value=coin;
  $("coinSelect").onchange=e=>setCoin(e.target.value);
  $("themeBtn").onclick=()=>{document.body.classList.toggle("light");renderChart();};
  $("helpBtn").onclick=()=>$("helpModal").classList.add("show");
  $("closeHelp").onclick=()=>$("helpModal").classList.remove("show");
  $("buyTab").onclick=()=>setSide("buy");$("sellTab").onclick=()=>setSide("sell");
  $("priceInput").oninput=calculate;$("amountInput").oninput=calculate;$("submitOrder").onclick=submitOrder;
  document.querySelectorAll("[data-chart]").forEach(b=>b.onclick=()=>{chartType=b.dataset.chart;document.querySelectorAll("[data-chart]").forEach(x=>x.classList.toggle("active",x===b));renderChart();});
  document.querySelectorAll("[data-tf]").forEach(b=>b.onclick=()=>{timeframe=b.dataset.tf;document.querySelectorAll("[data-tf]").forEach(x=>x.classList.toggle("active",x===b));renderChart();});
  document.querySelectorAll("[data-percent]").forEach(b=>b.onclick=()=>{let fraction=Number(b.dataset.percent)/100,p=Number($("priceInput").value)||currentPrice(),max=side==="buy"?state.balances.USDT/(p*1.001):state.balances[coin];$("amountInput").value=(max*fraction).toFixed(6);calculate();});
  document.querySelectorAll("[data-tab]").forEach(b=>b.onclick=()=>{activeTab=b.dataset.tab;document.querySelectorAll("[data-tab]").forEach(x=>x.classList.toggle("active",x===b));renderTable();});
  // тут авторизація на фронті, пароль не шлем і не сохраняєм
  let authMode="register";
  const setAuthMode=mode=>{authMode=mode;document.querySelectorAll("[data-auth-tab]").forEach(x=>x.classList.toggle("active",x.dataset.authTab===mode));
    $("authTitle").textContent=mode==="register"?"Створити акаунт":"З поверненням!";
    $("nameField").hidden=mode!=="register";$("confirmField").hidden=mode!=="register";
    $("authSubmit").textContent=mode==="register"?"Створити акаунт":"Увійти";$("authError").textContent="";};
  document.querySelectorAll("[data-auth-tab]").forEach(b=>b.onclick=()=>setAuthMode(b.dataset.authTab));
  $("authForm").addEventListener("submit",e=>{e.preventDefault();$("authError").textContent="";
    const email=$("authEmail").value.trim(),password=$("authPassword").value;
    if(!email||!$("authEmail").checkValidity()){ $("authError").textContent="Введи коректну електронну пошту.";return; }
    if(password.length<8){ $("authError").textContent="Пароль має містити щонайменше 8 символів.";return; }
    if(authMode==="register"&&$("authPassword").value!==$("authConfirm").value){ $("authError").textContent="Паролі не збігаються.";return; }
    $("authError").textContent="Це лише макет форми. Підключення реєстрації налаштовується бекенд-розробником.";
  });
  const closeAuth=()=>$("authModal").classList.remove("show");
  $("authClose").onclick=closeAuth;$("demoContinue").onclick=closeAuth;
  $("authModal").addEventListener("click",e=>{if(e.target===$("authModal"))closeAuth();});
  setAuthMode("register");
  await refresh();
  // тут при вході сразу вспливає реєстрація
  $("authModal").classList.add("show");
  setInterval(tick,3000);
}
init().catch(e=>notify("Не вдалося підключитися до сервера: "+e.message));



