import { choicesFor, entries, executive, portoSlug } from './porto-menu.mjs';
import { createOperations, paymentNames } from './kawache-ops.js';

const main = document.querySelector('main');
const porto = document.body.classList.contains('porto');
const kawache = document.body.classList.contains('kawache');
const brandName = kawache ? 'Kawache Hamburgueria' : porto ? 'Boteco Porto Ferreiro' : 'Parada Obrigatória';
const modal = document.querySelector('dialog');
const params = new URLSearchParams(location.search);
const tableToken = params.get('mesa');
const [,section,slug,subpage] = location.pathname.replace(/\/$/,'').split('/');
const staff = section==='admin' || subpage==='admin' || params.has('painel');
const roster = section==='unidades' && !slug;
const statuses = {received:'Recebido',preparing:'Em preparo',ready:'Pronto',
  ...(kawache?{dispatch:'Saiu para entrega'}:{}),delivered:'Entregue'};
const channels = {waiter:'Garçom',table:'QR da mesa',delivery:'Delivery'};
if (kawache) { statuses.cancelled = 'Cancelado'; channels.counter = 'Balcão'; }
const state = {unit:Number(params.get('unit')) || 0,mode:subpage==='delivery' || params.get('modo')==='delivery' ? 'delivery' : 'salon',category:'',cart:new Map(),tab:'Pedidos'};
const unitPath = (unit,page='') => '/unidades/'+unit.slug+(page?'/'+page:'');
const staffPath = (action='') => 'staff'+(action?'/'+action:'')+(slug?'?slug='+encodeURIComponent(slug):'');
const money = new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'});
const brl = cents => money.format(cents/100);
const orderDate = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Recife',dateStyle:'short',timeStyle:'short'});
const dateLabel = value => orderDate.format(new Date(value.replace(' ','T')+'Z'));
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr = escape;
const button = (label,action,extra = '',style = '') => '<button type="button" class="button '+style+'" data-action="'+action+'" '+extra+'>'+escape(label)+'</button>';
const opt = (value,label,selected) => '<option value="'+attr(value)+'" '+(value === selected ? 'selected' : '')+'>'+escape(label)+'</option>';
const checkbox = (name,label,on) => '<label><input type="checkbox" name="'+name+'" '+(on ? 'checked' : '')+'> '+escape(label)+'</label>';
const field = (label,name,value='',other='') => '<label>'+label+'<input name="'+name+'" value="'+attr(value)+'" '+other+'></label>';
const itemPhoto = (item,style='item-photo') => item.image ? '<img class="'+style+'" src="'+attr(item.image)+'" alt="" loading="lazy">' : '';
const lines = (items) => items.map(item => '<div class="line"><span class="item-line">'+itemPhoto(item)+
  '<span>'+item.quantity+' × '+escape(item.name)+'</span></span><strong>'+brl(item.quantity*item.price)+'</strong></div>').join('');
const nextStatus = status => ({received:'preparing',preparing:'ready',ready:'delivered'})[status];
const terminal = status => status==='delivered' || status==='cancelled';
const operations = kawache ? createOperations({escape,brl,button,opt,field,dateLabel,channels}) : null;
function staffView() {
  document.querySelector('#staff-content').innerHTML = staffPage();
  const pos = document.querySelector('[data-form="pos"]');
  if (pos) operations.refreshPos(pos,data);
}
const heading = (tag,title) => '<div><div class="eyebrow">'+escape(tag)+'</div><h2>'+escape(title)+'</h2></div>';
const tracking = {orders:[],selected:null,controller:null};
const trackingStorage = () => (kawache ? 'kawache-tracking:' : porto ? 'porto-tracking:' : 'parada-tracking:')+(tableToken || data.unit.slug+':'+state.mode);
let audioContext, soundEnabled = false, seenUnit, newestOrder = 0;
function playOrderAlert() {
  if (audioContext?.state!=='running') return;
  const now = audioContext.currentTime;
  [660,880,1046].forEach((frequency,index)=>{
    const start = now+index*.13;
    const tone = audioContext.createOscillator();
    const volume = audioContext.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(.001,start);
    volume.gain.exponentialRampToValueAtTime(.15,start+.025);
    volume.gain.exponentialRampToValueAtTime(.001,start+.18);
    tone.connect(volume).connect(audioContext.destination);
    tone.start(start);
    tone.stop(start+.19);
  });
}
function checkNewOrders() {
  const id = data.unit?.id;
  const latest = data.orders?.[0]?.id || 0;
  if (seenUnit===id && latest>newestOrder) {
    if (soundEnabled) playOrderAlert();
    if (porto) notice('Novo pedido #'+latest+' · '+(data.orders[0].table_label ? 'Mesa '+data.orders[0].table_label : channels[data.orders[0].channel]));
  }
  newestOrder = seenUnit===id ? Math.max(newestOrder,latest) : latest;
  seenUnit = id;
}
function animateCart() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  document.querySelector('#top-count').animate(
    [{transform:'scale(.85)'},{transform:'scale(1.42)',offset:.45},{transform:'scale(1)'}],{duration:420,easing:'ease-out'});
  document.querySelector('#cart-summary')?.animate(
    [{translate:'0 12px',opacity:.55},{translate:'0 -6px',opacity:1,offset:.6},{translate:'0 0',opacity:1}],{duration:400,easing:'ease-out'});
}
let data, notifyTimer;
function notice(text) {
  const el = document.querySelector('#notice');
  el.textContent = text;
  clearTimeout(notifyTimer);
  notifyTimer = setTimeout(() => { el.textContent = ''; },3500);
}
async function api(path,input) {
  const res = await fetch('/api/'+path, input === undefined ? {} : {method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(input)});
  const result = await res.json();
  if (!res.ok) throw Object.assign(new Error(result.error),{status:res.status});
  return result;
}
function show(html) {
  modal.setAttribute('aria-labelledby','modal-title');
  modal.innerHTML = '<div class="row bar"><h3 id="modal-title">'+escape(html.title)+'</h3>'+button('Fechar','close','','outline mini')+'</div>'+html.content;
  if (!modal.open) modal.showModal();
}
function updateCount() {
  const count = [...state.cart.values()].reduce((a,b)=>a+b,0);
  document.querySelector('#top-count').textContent = count;
  const summary = document.querySelector('#cart-summary');
  if (!summary) return;
  summary.hidden = !count;
  const subtotal = data.products.reduce((total,product)=>total+product.price*(state.cart.get(product.id)||0),0);
  summary.querySelector('strong').textContent = count+' '+(count===1?'item':'itens')+' · '+brl(subtotal);
}
function unitCards(units,admin=false) {
  return '<div class="grid unit-grid'+(admin?'':' public-units')+'">'+units.map(u=>'<article class="unit-card"><h3>'+escape(u.name)+'</h3>'+
    '<div class="unit-actions">'+(admin?'<a class="button outline mini" href="'+unitPath(u,'admin')+'">Abrir painel</a>':
      (u.salon?'<a class="button outline mini" aria-label="Cardápio de '+attr(u.name)+'" href="'+unitPath(u,'cardapio')+'">Cardápio</a>':'')+
      (u.delivery?'<a class="button mini" aria-label="Delivery de '+attr(u.name)+'" href="'+unitPath(u,'delivery')+'">Delivery</a>':''))+'</div>'+
    '<div class="unit-details">'+(u.address?'<p>'+escape(u.address)+'</p>':'')+(u.hours?'<p class="subtle">'+escape(u.hours)+'</p>':'')+'</div></article>').join('')+'</div>';
}
function mascot() {
  if (kawache || porto || document.querySelector('.walking-mascot')) return;
  const walker = document.createElement('div');
  walker.className = 'walking-mascot';
  walker.innerHTML = '<div class="mascot-speech" role="status" aria-label="Mensagem do mascote"></div><img src="/assets/mascote-recortado.png" alt="" width="94" height="94">';
  document.body.append(walker);
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  let lastScroll = scrollY, step = 0, timer;
  function follow() {
    if (motion.matches) { walker.style.removeProperty('--stride'); walker.classList.remove('walking'); return; }
    const delta = scrollY - lastScroll;
    lastScroll = scrollY;
    if (!delta) return;
    step = (step+Math.abs(delta)/8)%120;
    walker.style.setProperty('--stride',Math.round(step<=60?step:120-step)+'px');
    walker.classList.add('walking');
    clearTimeout(timer);
    timer = setTimeout(()=>walker.classList.remove('walking'),160);
  }
  addEventListener('scroll',follow,{passive:true});
  motion.addEventListener('change',follow);
}
let speechTimer;
function mascotSays(message) {
  const bubble = document.querySelector('.mascot-speech');
  if (!bubble) return;
  bubble.textContent = message;
  clearTimeout(speechTimer);
  speechTimer = setTimeout(()=>{ bubble.textContent = ''; },6500);
}
async function loadMenu() {
  const q = new URLSearchParams({mode:state.mode});
  if (state.unit) q.set('unit',state.unit);
  if (slug) q.set('slug',slug);
  if (tableToken) q.set('mesa',tableToken);
  data = await api('menu?'+q);
  state.unit = data.unit?.id || 0;
}
function landing(units) {
  const stripe = 'BURGER HOUSE ✦ RECIFE, PE ✦ PARADA OBRIGATÓRIA ✦ BURGER HOUSE ✦ RECIFE, PE ✦ PARADA OBRIGATÓRIA ✦';
  const home = '<section class="hero brand-hero"><div class="hero-inner"><div class="hero-copy"><div class="eyebrow">Burger House · Recife, PE</div>'+
    '<h1>PARADA <span>OBRIGATÓRIA</span></h1><p>Escolha onde comer ou de onde pedir seu burger.</p>'+
    '<div class="row"><a class="button" href="#unidades">Escolher unidade</a></div></div>'+
    '<figure class="hero-character"><img fetchpriority="high" src="/assets/mascote-recortado.png" alt="Mascote hambúrguer do Parada Obrigatória"></figure></div></section>'+
    '<div class="stripe" aria-hidden="true">'+Array.from({length:4},()=>'<span>'+stripe+'</span>').join('')+'</div>';
  main.innerHTML = home+'<section id="unidades" class="cream locations-home"><div class="section"><div class="section-head"><h2>Escolha sua unidade</h2></div>'+
    unitCards(units)+'</div></section>';
  document.querySelector('.top-visit').href = '#unidades';
  if (location.hash==='#unidades') document.querySelector('#unidades').scrollIntoView();
}
const bannerLink = (unit,banner) => '/api/banner?slug='+encodeURIComponent(unit.slug)+'&id='+banner.id;
function promotionCarousel() {
  const banners = data.banners || [];
  if (!banners.length) return '';
  state.activeBanner = 0;
  return '<section class="section promo-wrap" aria-label="Promoções da unidade"><div class="promo-carousel">'+
    '<img id="promo-slide" class="promo-banner" src="'+bannerLink(data.unit,banners[0])+'" alt="'+attr(banners[0].alt)+'">'+
    (banners.length>1?'<div class="promo-controls">'+
      button('Anterior','promo-prev','aria-label="Promoção anterior"','outline mini')+
      '<span id="promo-position" role="status">1 de '+banners.length+'</span>'+
      button('Próxima','promo-next','aria-label="Próxima promoção"','outline mini')+'</div>':'')+
    '</div></section>';
}
function advancePromotion(direction) {
  const total = data.banners.length;
  state.activeBanner = (state.activeBanner+direction+total)%total;
  const banner = data.banners[state.activeBanner];
  const image = document.querySelector('#promo-slide');
  image.src = bannerLink(data.unit,banner);
  image.alt = banner.alt;
  document.querySelector('#promo-position').textContent = (state.activeBanner+1)+' de '+total;
}
function kMarquee(phrases) {
  return phrases.concat(phrases).map(p=>'<span>'+p+'</span>').join('');
}
function storefront() {
  const u = data.unit;
  const delivery = state.mode==='delivery' && !tableToken;
  const canOrder = tableToken ? Boolean(u.salon) : delivery && u.delivery;
  const title = delivery?'Delivery':'Cardápio';
  document.title = porto || kawache ? title+' | '+brandName : title+' · '+u.name+' | '+brandName;
  main.innerHTML = '<div class="storefront"><section class="store-hero"><div class="store-hero-inner"><div class="store-intro">'+
    (porto||kawache?'':'<a class="back-units" href="/unidades">Todas as unidades</a>')+'<div class="eyebrow">'+escape(tableToken?'Cardápio · Mesa '+data.table.label:delivery?'Delivery próprio':kawache?'Hamburgueria artesanal · Olinda':'Cardápio do salão')+'</div>'+
    (kawache?'<h1>Kawache <em>Hamburgueria</em></h1><p class="kawache-lead">Smash na chapa, blends de fraldinha e maionese da casa.</p>':porto?'<h1>Boteco <em>Porto Ferreiro</em></h1>':'<h1>'+escape(u.name)+'</h1>')+'<div class="store-facts">'+
    [!tableToken && u.salon ? u.address : '',u.hours,delivery && u.delivery ? 'Entrega '+(u.fee ? brl(u.fee) : 'grátis') : '']
      .filter(Boolean).map(value=>'<span>'+escape(value)+'</span>').join('')+'</div>'+
    (kawache?'<div class="kawache-hero-actions"><a class="button" href="#cardapio">'+(canOrder?'Montar pedido':'Ver cardápio')+'</a>'+
      (!delivery && !tableToken && u.delivery?'<a class="button outline" href="/delivery">Pedir delivery</a>':'')+'</div>'+
      (delivery?'<p class="subtle">Pedido mínimo de R$ 20,00 em produtos.</p>':!tableToken?'<p class="subtle">No salão, escaneie o QR Code da sua mesa para pedir.</p>':''):
    porto?'<div class="porto-hero-actions"><a class="button" href="#cardapio">Explorar cardápio</a>'+
      (!tableToken?'<p class="porto-qr-tip">Para pedir, escaneie o QR Code da sua mesa.</p>':'')+'</div>':'')+
    (!kawache && !porto && !tableToken?'<nav class="store-channels" aria-label="Canal da unidade">'+
      (u.salon?'<a href="'+unitPath(u,'cardapio')+'" '+(!delivery?'aria-current="page"':'')+'>Cardápio</a>':'')+
      (u.delivery?'<a href="'+unitPath(u,'delivery')+'" '+(delivery?'aria-current="page"':'')+'>Delivery</a>':'')+
      (delivery && u.ifood?'<a href="'+attr(u.ifood)+'" target="_blank" rel="noopener">iFood</a>':'')+'</nav>':'')+
    '</div>'+(kawache?'<figure class="store-photo"><img src="/assets/kawache-hero.png" alt="Hambúrguer com abacaxi e queijo grelhados" width="400" height="400" fetchpriority="high"><span class="k-stamp" aria-hidden="true"><svg class="k-stamp-ring" viewBox="0 0 140 140"><defs><path id="k-ring" d="M70,70 m-56,0 a56,56 0 1,1 112,0 a56,56 0 1,1 -112,0"/></defs><text><textPath href="#k-ring">Kawache · Hamburgueria artesanal · Olinda ·</textPath></text></svg><span class="k-stamp-disc">100%<small>na chapa</small></span></span></figure>':
      porto?'<figure class="porto-art"><figcaption>Imagem ilustrativa</figcaption></figure>':'<figure class="store-photo"><img src="/assets/burger-editorial.jpg" alt="" fetchpriority="high"><figcaption>Imagem ilustrativa</figcaption></figure>')+'</div></section>'+
    (kawache?'<div class="k-mq a" aria-hidden="true"><div class="k-mq-row">'+kMarquee(['Smash na chapa','Blend de fraldinha','Maionese da casa','Pão brioche selado','Olinda'])+'</div></div>'+
      '<div class="k-mq b" aria-hidden="true"><div class="k-mq-row">'+kMarquee(['Kawache','Hamburgueria artesanal','Kawache','Hamburgueria artesanal'])+'</div></div>':'')+
    '<section class="section track-area" id="order-tracker" aria-labelledby="tracking-title" hidden></section>'+
    promotionCarousel()+
    '<section class="section catalog" id="cardapio"></section>'+
    (canOrder?'<button id="cart-summary" class="button cart-summary" data-action="open-cart" hidden><span>Ver pedido</span><strong></strong></button>':'')+'</div>';
  document.querySelector('#top-order').hidden = !canOrder;
  document.querySelector('.top-visit').hidden = !document.querySelector('#top-order').hidden;
  renderMenu();
}

function productAddButton(item) {
  if ((!tableToken && state.mode!=='delivery') || item.unavailable) return '';
  return button(state.cart.has(item.id)?'Adicionar mais':'Adicionar','add',
    'data-id="'+item.id+'" aria-label="Adicionar '+attr(item.name)+'"','mini product-add');
}
function productCard(item) {
  const image = item.image?'<img loading="lazy" decoding="async" class="product-img" alt="" src="'+attr(item.image)+'">':'';
  const photo = kawache && image?'<button type="button" class="kawache-photo-button" data-action="product-photo" data-id="'+item.id+
    '" aria-label="Ampliar foto de '+attr(item.name)+'">'+image+'</button>':image;
  return '<article class="card menu-product">'+
    photo+
    '<div class="card-body"><h3>'+escape(item.name)+'</h3>'+(item.description?'<p>'+escape(item.description)+'</p>':'')+
    '<div class="row"><span class="price">'+brl(item.price)+'</span>'+productAddButton(item)+'</div></div></article>';
}
function openProductPhoto(item) {
  show({title:item.name,content:
    '<figure class="kawache-photo-view"><img alt="'+attr(item.name)+'" src="'+attr(item.image)+'">'+
    '<figcaption hidden>Foto indisponível no momento.</figcaption></figure>'+
    (item.description?'<p class="kawache-photo-description">'+escape(item.description)+'</p>':'')+
    '<div class="row bar kawache-photo-details"><strong class="price">'+brl(item.price)+'</strong>'+productAddButton(item)+'</div>'});
}
const portoGroups = [executive,'Sugestões da semana','Happy Hour','Happy Wine'];
const groupOf = category => category.split(' · ')[0];
function portoCatalog() {
  const groups = [...new Set([...portoGroups,...data.products.map(item=>groupOf(item.category))])];
  const current = groups.includes(state.category) ? state.category : executive;
  state.category = current;
  const products = data.products.filter(item=>groupOf(item.category)===current);
  const categories = [...new Set(products.map(item=>item.category))];
  const happy = ['Happy Hour','Happy Wine'].includes(current);
  document.querySelector('#cardapio').innerHTML =
    '<nav class="category-filter" aria-label="Seções do cardápio">'+groups.map(group=>
      button(group,'category','data-cat="'+attr(group)+'" aria-pressed="'+(current===group)+'"','outline')).join('')+'</nav>'+
    '<div class="section-head porto-heading"><h2>'+escape(current)+'</h2>'+
      (current===executive?'<p>Entrada + prato principal <strong>R$ 63</strong></p>':happy?'<p>Segunda a quinta, das 15h às 19h</p>':'')+'</div>'+
    (current===executive?'<details class="porto-entries"><summary>Ver opções de entrada</summary><p>'+entries.map(escape).join(' · ')+'</p></details>':'')+
    (happy && products[0]?.unavailable?'<p class="porto-hours">Pedidos desta promoção disponíveis no horário indicado.</p>':'')+
    (categories.length ? categories.map(category=>{
      const items = products.filter(item=>item.category===category);
      const label = category===executive ? 'Pratos principais' : category.split(' · ').slice(1).join(' · ') || category;
      return '<section class="menu-group"><h3>'+escape(label)+'</h3><div class="grid product-grid">'+
        items.map(productCard).join('')+'</div></section>';
    }).join('') : '<p>O cardápio está em atualização.</p>')+
    (current===executive?'<p class="porto-hours">Doce caseiro sob consulta com a equipe.</p>':'');
}
function renderMenu() {
  if (porto) return portoCatalog();
  const categories = [...new Set(data.products.map(item=>item.category))];
  if (!categories.includes(state.category)) state.category = '';
  const visibleCategories = state.category ? [state.category] : categories;
  document.querySelector('#cardapio').innerHTML =
    '<div class="section-head"><h2>'+ (kawache && state.mode==='delivery' ? 'Escolha seu pedido' : 'Cardápio')+'</h2></div>'+
    (kawache && categories.length?'<label class="kawache-search">Buscar no cardápio<input id="menu-search" type="search" placeholder="Nome ou ingrediente" value="'+attr(state.search)+'"></label>':'')+
    (data.demo?'<p class="demo">Itens e preços de demonstração.</p>':'')+
    (categories.length?'<div class="category-filter" role="group" aria-label="Categorias">'+
      ['',...categories].map(cat=>button(cat||'Todos','category','data-cat="'+attr(cat)+'" aria-pressed="'+(cat===state.category)+'"','outline mini')).join('')+
      '</div>':'')+
    (!visibleCategories.length ? '<p>'+ (!data.unit[state.mode] ? (state.mode==='delivery'?'Delivery indisponível nesta unidade.':'Esta unidade atende somente por delivery.') : 'O cardápio está em atualização.')+'</p>' :
      visibleCategories.map(cat=>'<section class="menu-group"><h3>'+escape(cat)+'</h3><div class="grid product-grid">'+
        data.products.filter(item=>item.category===cat).map(productCard).join('')+'</div></section>').join(''))+
    (kawache && categories.length?'<p id="menu-empty" hidden>Nenhum produto encontrado.</p>':'');
  if (kawache && categories.length) filterKawacheMenu(state.search || '');
}
function filterKawacheMenu(search) {
  const normalized = value=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().trim();
  const query = normalized(search);
  let matches = 0;
  for (const group of document.querySelectorAll('#cardapio .menu-group')) {
    let visible = 0;
    for (const card of group.querySelectorAll('.menu-product')) {
      card.hidden = !normalized(card.querySelector('.card-body').textContent).includes(query);
      if (!card.hidden) visible++;
    }
    group.hidden = !visible;
    matches += visible;
  }
  document.querySelector('#menu-empty').hidden = matches>0;
}
function choiceField(item,required=false) {
  const options = porto && choicesFor(item);
  if (!options) return '';
  return '<label class="porto-choice">'+escape(options.label)+(required?' (para todas as unidades deste item)':'')+
    '<select name="choice'+item.id+'" '+(required?'required':'')+'>'+opt('','Selecione')+
    options.values.map(value=>opt(value,value)).join('')+'</select></label>';
}
function cart() {
  if (!state.cart.size && tracking.selected) {
    document.querySelector('#order-tracker').scrollIntoView();
    return;
  }
  if (!state.cart.size) return show({title:'Meu pedido',content:'<p>Seu carrinho está vazio.</p>'});
  const delivery = !tableToken && state.mode==='delivery';
  const products = data.products.filter(p=>state.cart.has(p.id));
  const fee = delivery ? data.unit.fee : 0;
  const total = products.reduce((sum,p)=>sum+p.price*state.cart.get(p.id),fee);
  show({title:'Meu pedido',content:'<form class="stack" data-form="checkout"><p class="subtle">'+escape(data.unit.name)+(tableToken?' · Mesa '+escape(data.table.label):' · Delivery')+'</p>'+
    '<div>'+products.map(p=>'<div class="line"><div class="item-line">'+itemPhoto(p)+'<div><strong>'+escape(p.name)+'</strong><br>'+brl(p.price*state.cart.get(p.id))+'</div></div><div class="row">'+
      button('−','minus','data-id="'+p.id+'" aria-label="Remover uma unidade de '+attr(p.name)+'"','outline icon')+state.cart.get(p.id)+
      button('+','plus','data-id="'+p.id+'" aria-label="Adicionar uma unidade de '+attr(p.name)+'"','outline icon')+'</div></div>'+choiceField(p,true)).join('')+'</div>'+
    field('Seu nome','customer','','required maxlength="80"')+
    field('Telefone com DDD','phone','','required type="tel" autocomplete="tel" maxlength="35"')+
    (delivery?field('Endereço completo com bairro','address','','required maxlength="300"'):'')+
    (kawache && delivery?'<label>Forma de pagamento na entrega<select name="paymentPreference" required>'+
      operations.paymentOptions('Selecione')+'</select></label>':'')+
    '<label>Observações<textarea name="notes" rows="2" maxlength="500"></textarea></label>'+
    (delivery?'<div class="row bar"><span>Taxa de entrega</span>'+brl(fee)+'</div>':'')+
    (kawache && delivery && total-fee<2000?'<p class="subtle">Adicione '+brl(2000-total+fee)+' em produtos para atingir o pedido mínimo.</p>':'')+
    '<div class="row bar"><strong>Total</strong><strong class="price">'+brl(total)+'</strong></div><button class="button">Enviar pedido</button><p class="error" role="alert"></p></form>'});
}
function renderTracking(order, message='') {
  const box = document.querySelector('#order-tracker');
  box.hidden = false;
  const focusPicker = document.activeElement?.id==='tracking-select';
  const focusDetails = document.activeElement?.matches('#order-tracker summary');
  const showDetails = box.querySelector('details')?.open;
  const picker = tracking.orders.length>1 ? '<label>Pedido<select id="tracking-select">'+
    tracking.orders.map(item=>opt(item.id,'Pedido #'+item.id,tracking.selected.id)).join('')+'</select></label>' : '';
  const header = '<div class="track-header"><div><div class="eyebrow">Pedido #'+tracking.selected.id+'</div><h2 id="tracking-title">Seu pedido</h2></div>'+picker+'</div>';
  if (!order) {
    box.innerHTML = '<article class="tracking-card">'+header+'<p role="status">'+escape(message)+'</p></article>';
    if (focusPicker) box.querySelector('#tracking-select')?.focus();
    return;
  }
  const statusList = Object.entries(statuses).filter(([id])=>
    (id!=='dispatch' || order.channel==='delivery') && (id!=='cancelled' || order.status==='cancelled')
  ).map(([id,label])=>{
    const event = order.events.find(e=>e.status===id);
    return '<li class="'+(event?'done':'')+'" '+(id===order.status?'aria-current="step"':'')+'>'+label+
      (event?'<small>'+dateLabel(event.time)+'</small>':'')+'</li>';
  }).join('');
  box.innerHTML = '<article class="tracking-card">'+header+'<p class="subtle">'+escape(order.customer)+' · '+escape(order.unit)+
    (order.table?' · Mesa '+escape(order.table):' · '+channels[order.channel])+' · '+dateLabel(order.created)+'</p>'+
    '<p role="status" class="tracking-state">'+statuses[order.status]+(message?' · '+escape(message):'')+'</p><ol class="steps">'+statusList+'</ol>'+
    '<details'+(showDetails?' open':'')+'><summary>Itens e total · '+brl(order.total)+'</summary>'+lines(order.items)+
    (order.fee?'<div class="line"><span>Entrega</span>'+brl(order.fee)+'</div>':'')+'</details></article>';
  if (focusPicker) box.querySelector('#tracking-select')?.focus();
  if (focusDetails) box.querySelector('summary')?.focus();
}
async function watchOrder(entry, initial=null) {
  tracking.controller?.abort();
  const controller = new AbortController();
  tracking.controller = controller;
  tracking.selected = entry;
  let latest = initial;
  renderTracking(latest,'Conectando ao pedido…');
  const credentials = {headers:{Authorization:'Bearer '+entry.token},signal:controller.signal,cache:'no-store'};
  while (!controller.signal.aborted) {
    const stream = new AbortController();
    let inactivity = setTimeout(()=>stream.abort(),6000);
    try {
      const response = await fetch('/api/order-status',{...credentials,signal:AbortSignal.any([controller.signal,stream.signal])});
      if (controller.signal.aborted) return;
      if (response.ok && response.headers.get('Content-Type')?.includes('application/json')) {
        latest = await response.json();
        if (controller.signal.aborted) return;
        renderTracking(latest);
        if (terminal(latest.status)) return;
        await new Promise(resolve=>setTimeout(resolve,1800));
        continue;
      }
      if (!response.ok || !response.body || !response.headers.get('Content-Type')?.includes('application/x-ndjson')) {
        await response.body?.cancel();
        throw new Error('Conexão indisponível');
      }
      const reader = response.body.pipeThrough(new TextDecoderStream()).getReader();
      let pending = '';
      try {
        while (!controller.signal.aborted) {
          const {done,value} = await reader.read();
          if (done || controller.signal.aborted) break;
          clearTimeout(inactivity);
          inactivity = setTimeout(()=>stream.abort(),26000);
          const rows = (pending+value).split('\n');
          pending = rows.pop();
          for (const row of rows) {
            if (!row) continue;
            latest = JSON.parse(row);
            renderTracking(latest);
            if (terminal(latest.status)) return;
          }
        }
      } finally { await reader.cancel().catch(()=>{}); }
    } catch {
      if (controller.signal.aborted) return;
    } finally { clearTimeout(inactivity); }
    if (controller.signal.aborted) return;
    try {
      const snapshot = await fetch('/api/order-status?format=json',credentials);
      if (snapshot.ok) {
        latest = await snapshot.json();
        if (controller.signal.aborted) return;
        renderTracking(latest);
        if (terminal(latest.status)) return;
      } else if (snapshot.status===404 && !latest) {
        renderTracking(null,'Este pedido não foi encontrado nesta prévia. Se ela foi reiniciada, a equipe pode confirmar o pedido.');
        return;
      } else renderTracking(latest,'Reconectando…');
    } catch {
      if (controller.signal.aborted) return;
      renderTracking(latest,'Reconectando…');
    }
    await new Promise(resolve=>setTimeout(resolve,1800));
  }
}
function orderScope() {
  if (state.tab==='Delivery') return data.orders.filter(o=>o.channel==='delivery');
  if (state.tab==='Balcão') return data.orders.filter(o=>o.channel==='counter');
  return data.orders.filter(o=>(!kawache || o.channel==='table' || o.channel==='waiter') &&
    (!state.tableFilter || o.table_id===state.tableFilter));
}
const orderTabs = ['Pedidos','Delivery',...(kawache?['Balcão']:[])];
function orderCounts() {
  const counts = Object.fromEntries(Object.keys(statuses).map(status=>[status,0]));
  for (const order of orderScope()) counts[order.status]++;
  return counts;
}
function orderFilters() {
  const counts = orderCounts();
  return '<div class="row bar admin-filter-label"><strong>Etapas do pedido</strong>'+
    button('Ver todos','order-filter','data-status="" aria-pressed="'+(!state.orderFilter)+'"','outline mini')+'</div>'+
    '<div class="admin-stages" role="group" aria-label="Filtrar por status">'+
    Object.entries(statuses).map(([status,label])=>'<button type="button" data-action="order-filter" data-status="'+status+'" aria-pressed="'+
      (state.orderFilter===status)+'"><span class="stage-dot '+status+'"></span><span>'+label+'</span><strong data-count="'+status+'">'+counts[status]+'</strong></button>').join('')+
    '</div>';
}
function updateOrderFilters() {
  const counts = orderCounts();
  document.querySelectorAll('[data-count]').forEach(el=>{el.textContent=counts[el.dataset.count];});
}
function orders() {
  const queue = orderScope().filter(order=>!state.orderFilter || order.status===state.orderFilter)
    .sort((a,b) => Number(terminal(a.status))-Number(terminal(b.status)) ||
      Number(b.status==='received')-Number(a.status==='received'));
  return '<div class="order-list">'+(queue.length?queue.map(o=>{
    const next = kawache && o.channel==='delivery' && o.status==='ready' ? 'dispatch' :
      o.status==='dispatch' ? 'delivered' : nextStatus(o.status);
    const action = {preparing:'Iniciar preparo',ready:'Marcar como pronto',dispatch:'Despachar entrega',delivered:'Marcar como entregue'}[next];
    return '<article class="panel admin-order"><div class="row bar"><div><span class="order-number">Pedido #'+o.id+'</span><h3>'+escape(o.customer)+'</h3></div><span class="pill '+o.status+'">'+statuses[o.status]+'</span></div>'+
      '<p class="subtle">'+channels[o.channel]+(o.table_label?' · Mesa '+escape(o.table_label):'')+
      ' · <time datetime="'+attr(o.created.replace(' ','T')+'Z')+'">'+dateLabel(o.created)+'</time></p>'+
      '<p>Telefone '+(o.phone?'<a class="order-phone" href="tel:'+attr(o.phone.replace(/[^+\d]/g,''))+'">'+escape(o.phone)+'</a>':'indisponível')+'</p>'+
      (o.address?'<p>Endereço '+escape(o.address)+'</p>':'')+(o.notes?'<p>Observações: '+escape(o.notes)+'</p>':'')+
      (kawache && o.payment_preference?'<p>Pagamento na entrega · '+escape(paymentNames[o.payment_preference])+'</p>':'')+
      '<div class="admin-order-items">'+lines(o.items)+'</div><div class="row bar"><strong class="price">'+brl(o.total)+'</strong>'+
      (next?button(action,'status','data-id="'+o.id+'" data-status="'+next+'"','mini'):'')+'</div>'+
      (kawache?operations.orderActions(o,data):'')+'</article>';
  }).join(''):'<div class="admin-empty"><strong>Nenhum pedido '+(state.orderFilter?'nesta etapa':'para esta seleção')+'</strong>'+
    (state.orderFilter?'':'<p>Os pedidos entram aqui assim que são enviados.</p>')+'</div>')+'</div>';
}
function unitForm(u = {}) {
  return '<form class="panel" data-form="unit"><input type="hidden" name="id" value="'+(u.id||'')+'">'+
    field('Nome','name',u.name,'required')+field('Endereço','address',u.address)+field('Horário','hours',u.hours)+
    field('Taxa de entrega (R$)','fee',(u.fee||0)/100,'type="number" min="0" step="0.01" required')+
    (kawache?'':field('Link iFood','ifood',u.ifood,'type="url"'))+
    '<div class="checkboxes">'+checkbox('salon','Atendimento no salão',u.salon)+checkbox('delivery','Ativar delivery próprio',u.delivery)+'</div><button class="button">Salvar unidade</button><p class="error" role="alert"></p></form>';
}
function bannerForm() {
  const banners = data.banners || [];
  return '<div class="stack"><form class="panel" data-form="banner"><h3>Adicionar banner</h3>'+
    '<label>Imagem do banner<input type="file" name="image" accept="image/jpeg,image/png,image/webp" required></label>'+
    field('Descrição da promoção','alt','','required maxlength="220"')+
    '<p class="subtle">JPG, PNG ou WebP de até 2 MB. Use uma imagem horizontal para divulgar a promoção no início do cardápio.</p>'+
    '<button class="button">Publicar banner</button><p class="error" role="alert"></p></form>'+
    (banners.length?'<section class="panel"><h3>Banners publicados</h3>'+banners.map(banner=>'<article class="promo-entry">'+
      '<img class="promo-banner" src="'+bannerLink(data.unit,banner)+'" alt="" loading="lazy"><div class="row bar"><span>'+escape(banner.alt)+'</span>'+
      button('Remover','remove-banner','data-id="'+banner.id+'" aria-label="Remover banner: '+attr(banner.alt)+'"','outline mini')+'</div></article>').join('')+'</section>':'')+
    '</div>';
}
function productsForm() {
  const p = state.editProduct ? data.catalog.find(product=>product.id===state.editProduct) : null;
  const listing = p && data.products.find(item=>item.id===p.id);
  return '<div class="split"><div class="panel"><h3>Catálogo</h3>'+button('Cadastrar produto','product','data-id="0"','outline mini')+
    data.catalog.map(item=>'<div class="line"><span class="item-line">'+itemPhoto(item)+'<span>'+escape(item.name)+' · '+brl(item.price)+'</span></span>'+button('Editar','product','data-id="'+item.id+'"','outline mini')+'</div>').join('')+'</div>'+
    '<form class="panel" data-form="product"><h3>'+(p?'Editar produto':'Cadastrar produto')+'</h3>'+
    '<p class="subtle">As alterações valem somente para '+escape(data.unit.name)+'.</p>'+
    '<input type="hidden" name="id" value="'+(p?.id||'')+'">'+field('Nome','name',p?.name,'required')+field('Categoria','category',p?.category,'required')+
    field('Descrição','description',p?.description)+itemPhoto(p || {},'product-photo-preview')+
    '<label>Foto do produto <span class="subtle">JPG, PNG ou WebP de até 2 MB</span><input type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label>'+
    (p?.image?'<div class="checkboxes">'+checkbox('removePhoto','Remover foto atual',false)+'</div>':'')+
    field('Preço nesta unidade (R$)','price',listing?listing.price/100:'','required type="number" min="0.01" step="0.01"')+
    '<div class="checkboxes">'+(data.unit.salon?checkbox('salon','Salão',listing?.salon ?? true):'')+checkbox('delivery','Delivery',listing?.delivery ?? !data.unit.salon)+'</div>'+
    '<button class="button">Salvar produto</button><p class="error" role="alert"></p></form></div>';
}
async function readImage(file) {
  if (!file?.size) return undefined;
  if (file.size>2*1024*1024) throw new Error('A imagem deve ter até 2 MB.');
  return new Promise((resolve,reject)=>{
    const reader = new FileReader();
    reader.onload = ()=>resolve(reader.result);
    reader.onerror = ()=>reject(new Error('Não foi possível ler a imagem.'));
    reader.readAsDataURL(file);
  });
}
function staffContent() {
  if (!data.unit) return '<div class="stack">'+unitCards(data.units,true)+(data.manager?'<div class="stack compact"><h3>Nova unidade</h3>'+unitForm()+'</div>':'')+'</div>';
  if (state.tab==='Configurações') return '<div class="compact">'+unitForm(data.unit)+'</div>';
  if (state.tab==='Promoções') return '<div class="compact">'+bannerForm()+'</div>';
  if (orderTabs.includes(state.tab)) {
    const filter = state.tab==='Pedidos' && data.tables.length ? '<label class="table-filter">Filtrar por mesa<select id="table-filter">'+
      opt(0,kawache?'Todas as mesas':'Todos os pedidos',state.tableFilter||0)+data.tables.map(t=>opt(t.id,'Mesa '+t.label,state.tableFilter)).join('')+'</select></label>' : '';
    return orderFilters()+filter+'<div id="staff-orders" class="order-results">'+orders()+'</div>';
  }
  if (state.tab==='Cardápio') return productsForm();
  if (kawache && state.tab==='PDV') return operations.pos(data);
  if (kawache && state.tab==='Faturamento') return operations.finance(data);
  if (state.tab==='Mesas') return '<div class="split"><form class="panel" data-form="table"><h3>Cadastrar mesa</h3>'+field('Número ou nome','label','','required maxlength="35"')+
    '<button class="button">Cadastrar mesa</button><p class="error" role="alert"></p></form><div class="panel"><h3>Mesas cadastradas</h3>'+
    data.tables.map(t=>'<div class="line"><span>Mesa '+escape(t.label)+'</span><div class="row">'+(t.active?button('QR Code','qr','data-id="'+t.id+'"','mini'):'')+
    button(t.active?'Desativar':'Ativar','table-toggle','data-id="'+t.id+'"','outline mini')+'</div></div>').join('')+'</div></div>';
  if (state.tab==='Garçom') return !data.tables.some(t=>t.active) ? '<p>Cadastre uma mesa ativa para lançar um pedido.</p>' :
    '<form class="panel compact" data-form="waiter"><label>Mesa<select name="tableId">'+data.tables.filter(t=>t.active).map(t=>opt(t.id,t.label)).join('')+'</select></label>'+
    field('Nome do cliente','customer','','required maxlength="80"')+field('Telefone com DDD','phone','','required type="tel" maxlength="35"')+'<h3>Itens do salão</h3>'+
    data.products.filter(p=>p.salon && !p.unavailable).map(p=>field(escape(p.name)+' · '+brl(p.price),'p'+p.id,0,'type="number" min="0" max="30"')+choiceField(p)).join('')+
    '<label>Observações<textarea name="notes" maxlength="500"></textarea></label><button class="button">Lançar pedido</button><p class="error" role="alert"></p></form>';
  const delivered = data.orders.filter(order=>order.status==='delivered');
  const sum = orders => orders.reduce((total,order)=>total+order.total,0);
  return '<section class="panel"><p class="subtle">Valores de todo o período. Os totais de pedidos entregues incluem as taxas de entrega.</p>'+
    '<div class="grid finance"><div><span>Pedidos entregues</span><strong>'+brl(sum(delivered))+'</strong></div>'+
    '<div><span>Delivery entregue</span><strong>'+brl(sum(delivered.filter(o=>o.channel==='delivery')))+'</strong></div>'+
    '<div><span>Pedidos em aberto</span><strong>'+brl(sum(data.orders.filter(o=>o.status!=='delivered')))+'</strong></div></div>'+
    '<h3>Itens pedidos</h3>'+(data.stats.length?data.stats.map(s=>'<div class="line"><strong>'+escape(s.name)+'</strong><span>'+s.quantity+' un.</span><span>'+brl(s.value)+'</span></div>').join(''):'<p>Os itens aparecem aqui quando houver pedidos.</p>')+'</section>';
}
const staffSections = {
  Pedidos:[kawache?'Pedidos das mesas':'Pedidos','Filtre a fila por etapa ou mesa.'],
  Delivery:['Pedidos de delivery','Acompanhe as entregas desta unidade.'],
  Balcão:['Pedidos de balcão','Acompanhe as vendas de balcão registradas no PDV.'],
  Garçom:['Lançar pedido','Selecione a mesa e registre os itens consumidos.'],
  PDV:['Ponto de venda','Registre pedidos de balcão, mesa e delivery.'],
  Mesas:['Mesas e QR Codes','Cadastre as mesas e acesse o QR Code de cada uma.'],
  Cardápio:['Cardápio','Edite os itens, as fotos, os preços e a disponibilidade.'],
  Promoções:['Banners promocionais','Publique os banners que aparecem no início do cardápio e do delivery.'],
  Faturamento:['Faturamento',kawache?'Acompanhe vendas, recebimentos e saídas por período.':'Consulte os valores dos pedidos entregues e em aberto.'],
  Configurações:['Configurações','Edite endereço, horário, canais de atendimento e taxa de entrega.']
};
function staffNavigation(groups) {
  return '<nav class="admin-nav" aria-label="Funções da unidade">'+groups.map(([label,tabs])=>
    '<div class="admin-nav-group"><p>'+label+'</p>'+tabs.map(tab=>button(tab==='Garçom'?'Lançar pedido':kawache && tab==='Pedidos'?'Pedidos das mesas':tab,'tab',
      'data-tab="'+tab+'" aria-pressed="'+(tab===state.tab)+'"','outline')).join('')+'</div>').join('')+'</nav>';
}
function staffPage() {
  const [title,description] = staffSections[state.tab];
  return '<header class="admin-section-head"><h2>'+title+'</h2><p>'+description+'</p></header>'+staffContent();
}
function staffHero(tag,title,actions='') {
  if (porto || kawache) {
    return '<section class="admin-hero"><div class="section admin-hero-inner"><div><div class="eyebrow">'+escape(tag)+'</div>'+
      '<h1>'+escape(title)+'</h1></div>'+(actions?'<div class="row">'+actions+'</div>':'')+'</div></section>';
  }
  return '<section class="admin-hero"><div class="section admin-hero-inner"><div><div class="eyebrow">'+escape(tag)+'</div>'+
    '<h1>'+escape(title)+'</h1>'+(actions?'<div class="row">'+actions+'</div>':'')+
    '</div><img src="/assets/mascote-recortado.png" alt="" width="180" height="180"></div></section>';
}
async function refreshStaff(soft=false) {
  data = await api(staffPath());
  if (data.unit && !slug) { location.replace(unitPath(data.unit,'admin')); return; }
  state.unit = data.unit?.id || 0;
  checkNewOrders();
  if (soft) {
    const board = document.querySelector('#staff-orders');
    if (board) updateOrderFilters();
    if (board && data.unit && !board.contains(document.activeElement) && !modal.open) board.innerHTML = orders();
    return;
  }
  const groups = data.unit ? [
    ['Atendimento',['Pedidos',...(kawache || data.unit.delivery?['Delivery']:[]),...(kawache?['Balcão','PDV']:[]),...(data.unit.salon?(kawache?['Mesas']:['Garçom','Mesas']):[])]],
    ['Loja',['Cardápio','Promoções']],
    ['Gestão',['Faturamento','Configurações']]
  ] : [];
  const tabs = groups.flatMap(([,items])=>items);
  if (data.unit && !tabs.includes(state.tab)) state.tab = 'Pedidos';
  const actions = (data.unit?'<a class="button outline mini" href="'+unitPath(data.unit,data.unit.salon?'cardapio':'delivery')+'">Ver página pública</a>':'')+
    (data.unit?button(soundEnabled?'Desativar alerta sonoro':'Ativar alerta sonoro','sound','aria-pressed="'+soundEnabled+'"','outline mini'):'')+
    button('Sair','logout','','outline mini');
  main.innerHTML = staffHero(data.unit?'Painel da unidade':'Administração',data.unit?.name || 'Painéis das unidades',actions)+
    '<div class="section admin-content'+(data.unit?' admin-layout':'')+'">'+staffNavigation(groups)+
    '<section id="staff-content" class="admin-workspace">'+(data.unit?staffPage():staffContent())+'</section></div>';
}
async function login() {
  const [{units},{demoAccess}] = await Promise.all([api('units'),api('session-info')]);
  const unit = units.find(u=>u.slug===slug);
  main.innerHTML = staffHero('Acesso da equipe',unit?.name || 'Painéis das unidades')+'<section class="section admin-content'+(porto?' porto-login':'')+'">'+
    (!slug?'<div class="stack">'+unitCards(units,true)+'<h3>Acesso da rede</h3>':'')+
    '<form class="panel compact" data-form="login">'+(kawache?'<img class="admin-login-logo" src="/assets/kawache-logo.png" alt="Kawache Hamburgueria">':'')+field('Senha','password','','required type="password" autocomplete="current-password"')+
    '<div class="row"><button class="button">Entrar</button>'+(demoAccess?button('Entrar na demonstração','demo','','outline'):'')+'</div><p class="error" role="alert"></p></form>'+
    (!slug?'</div>':'')+'</section>';
}
document.addEventListener('click',async event=>{
  const target = event.target.closest('button[data-action], #top-order');
  if (!target) return;
  const {action,id,cat,tab,status} = target.dataset;
  try {
    if (target.id==='top-order' || action==='open-cart') {
      cart();
    }
    if (action==='close') modal.close();
    if (action==='product-photo') {
      const item = data.products.find(product=>product.id===Number(id));
      if (item?.image) openProductPhoto(item);
    }
    if (action==='category') {
      state.category=cat;
      renderMenu();
      [...main.querySelectorAll('#cardapio button[data-cat]')].find(button=>button.dataset.cat===cat)?.focus();
    }
    if (action==='demo') { await api('login',{slug,demo:true}); await refreshStaff(); }
    if (action==='logout') { await api('logout',{}); soundEnabled=false; seenUnit=undefined; await login(); }
    if (action==='sound') {
      if (!soundEnabled) {
        audioContext ||= new AudioContext();
        await audioContext.resume();
        soundEnabled = true;
        playOrderAlert();
      } else soundEnabled = false;
      target.textContent = soundEnabled?'Desativar alerta sonoro':'Ativar alerta sonoro';
      target.setAttribute('aria-pressed',String(soundEnabled));
    }
    if (action==='remove-banner') {
      await api(staffPath('banner'),{remove:true,id:Number(id)}); await refreshStaff(); notice('Banner removido.');
    }
    if (action==='promo-prev' || action==='promo-next') advancePromotion(action==='promo-next'?1:-1);
    if (['add','plus','minus'].includes(action)) {
      const key = Number(id);
      const draft = modal.querySelector('[data-form=checkout]') ? new FormData(modal.querySelector('[data-form=checkout]')) : null;
      const count = (state.cart.get(key)||0)+(action==='minus'?-1:1);
      if (count>0) state.cart.set(key,Math.min(count,30)); else state.cart.delete(key);
      updateCount();
      if (action==='add') {
        target.textContent = 'Adicionar mais';
        if (count<=30) animateCart();
        const item = data.products.find(product=>product.id===key);
        if (porto || kawache) notice(count>30?'Limite de 30 unidades por item.':item.name+' adicionado ao pedido.');
        else mascotSays(count>30?'Esse item já chegou ao limite de 30 unidades.':item.name+' foi pra sua sacola!');
      }
      else {
        cart();
        if (draft) for (const [name,value] of draft) {
          const field = modal.querySelector('[name="'+name+'"]');
          if (field) field.value=value;
        }
        modal.querySelector('[data-action="'+action+'"][data-id="'+id+'"]')?.focus();
      }
    }
    if (action==='tab') {
      state.tab=tab; state.orderFilter='';
      staffView();
      main.querySelectorAll('[data-tab]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.tab===tab)));
    }
    if (action==='order-filter') {
      state.orderFilter = state.orderFilter===status ? '' : status;
      main.querySelectorAll('[data-action="order-filter"]').forEach(b=>b.setAttribute('aria-pressed',String(b.dataset.status===state.orderFilter)));
      document.querySelector('#staff-orders').innerHTML=orders();
    }
    if (action==='product') {
      state.editProduct=Number(id);
      document.querySelector('#staff-content').innerHTML=staffPage();
      document.querySelector('[data-form="product"] input[name="name"]').focus();
    }
    if (action==='status') {
      target.disabled = true;
      try { await api(staffPath('status'),{id:Number(id),status}); await refreshStaff(); }
      finally { target.disabled = false; }
    }
    if (action==='qr') {
      const table = data.tables.find(t=>t.id===Number(id));
      const qr = '/api/'+staffPath('qr')+'&id='+table.id;
      show({title:data.unit.name+' · Mesa '+table.label,content:'<div class="stack"><img class="qr" alt="QR Code da mesa '+attr(table.label)+'" src="'+qr+'">'+
        '<a class="button outline" href="'+unitPath(data.unit,'cardapio')+'?mesa='+encodeURIComponent(table.token)+'" target="_blank" rel="noopener">Abrir cardápio da mesa</a>'+
        '<a class="button outline" download href="'+qr+'">Baixar QR Code</a>'+button('Imprimir','print')+'</div>'});
    }
    if (action==='print') window.print();
    if (kawache && action==='order-print') {
      const order = data.orders.find(o=>o.id===Number(id));
      show({title:'Kawache · Pedido #'+order.id,content:operations.ticket(order)});
    }
    if (kawache && action==='order-payment') {
      show({title:'Pagamento · Pedido #'+id,content:'<form data-form="payment"><input type="hidden" name="id" value="'+Number(id)+'">'+
        '<label>Forma<select required name="method">'+operations.paymentOptions('Selecione')+'</select></label>'+
        '<button class="button">Confirmar recebimento</button><p class="error" role="alert"></p></form>'});
    }
    if (kawache && action==='order-cancel') {
      show({title:'Cancelar pedido #'+id,content:'<form data-form="cancel"><input type="hidden" name="id" value="'+Number(id)+'">'+
        '<p>O pedido sairá da fila de preparo.</p><button class="button">Confirmar cancelamento</button><p class="error" role="alert"></p></form>'});
    }
    if (kawache && action==='finance-export') operations.exportFinance(data);
    if (action==='table-toggle') {
      const table = data.tables.find(t=>t.id===Number(id));
      await api(staffPath('table'),{label:table.label,active:!table.active}); await refreshStaff();
    }
  } catch (error) { notice(error.message); }
});
if (kawache) document.addEventListener('error',event=>{
  const image = event.target;
  if (!(image instanceof HTMLImageElement)) return;
  if (image.matches('.kawache-photo-view img')) {
    image.hidden = true;
    image.nextElementSibling.hidden = false;
  } else if (image.matches('.kawache-photo-button img')) {
    image.hidden = true;
  }
},true);
if (kawache) document.addEventListener('input',event=>{
  if (event.target.id==='menu-search') {
    state.search = event.target.value;
    filterKawacheMenu(state.search);
  }
  const form = event.target.closest('[data-form="pos"]');
  if (form) operations.refreshPos(form,data,event.target.name==='channel');
});
document.addEventListener('change',event=>{
  if (event.target.id==='tracking-select') {
    const item = tracking.orders.find(order=>order.id===Number(event.target.value));
    if (item) void watchOrder(item);
    return;
  }
  if (event.target.id!=='table-filter') return;
  state.tableFilter = Number(event.target.value);
  updateOrderFilters();
  document.querySelector('#staff-orders').innerHTML = orders();
});
document.addEventListener('submit',async event=>{
  const form = event.target;
  if (!form.dataset.form) return;
  event.preventDefault();
  const kind = form.dataset.form, submit = form.querySelector('button:not([type=button])');
  const input = Object.fromEntries(new FormData(form));
  const errorText = form.querySelector('.error');
  submit.disabled = true; errorText.textContent = '';
  try {
    if (kind==='login') { await api('login',{...input,slug}); await refreshStaff(); }
    if (kind==='checkout') {
      const result = await api('orders',{...input,unit:state.unit,channel:tableToken?'table':'delivery',tableToken,
        items:[...state.cart].map(([id,quantity])=>({id,quantity,choice:input['choice'+id]}))});
      const entry = {id:result.id,token:result.trackingToken || result.token};
      tracking.orders.unshift(entry);
      try { sessionStorage.setItem(trackingStorage(),JSON.stringify(tracking.orders)); } catch {}
      state.cart.clear();
      updateCount();
      renderMenu();
      modal.close();
      void watchOrder(entry,result);
      document.querySelector('#order-tracker').scrollIntoView();
      (kawache?notice:mascotSays)('Pedido #'+result.id+' recebido! Acompanhe o preparo aqui no cardápio.');
    }
    if (kind==='waiter') {
      const items = data.products.filter(p=>Number(input['p'+p.id])>0).map(p=>({id:p.id,quantity:Number(input['p'+p.id]),choice:input['choice'+p.id]}));
      const result = await api(staffPath('order'),{...input,items});
      state.tab='Pedidos'; await refreshStaff(); notice('Pedido #'+result.id+' recebido.');
    }
    if (kind==='pos') {
      const items = data.products.filter(p=>Number(input['p'+p.id])>0).map(p=>({id:p.id,quantity:Number(input['p'+p.id])}));
      const result = await api(staffPath('order'),{...input,items});
      state.tab=({delivery:'Delivery',counter:'Balcão',waiter:'Pedidos'})[result.channel];
      state.tableFilter=0; state.orderFilter='';
      await refreshStaff(); notice('Pedido #'+result.id+' registrado.');
      const printed = kawache && data.orders.find(o=>o.id===result.id);
      if (printed) show({title:'Kawache · Pedido #'+printed.id,content:operations.ticket(printed)});
    }
    if (kind==='payment' || kind==='cancel') {
      await api(staffPath(kind==='cancel'?'status':'payment'),{...input,status:'cancelled'});
      modal.close(); await refreshStaff();
      notice(kind==='cancel'?'Pedido cancelado.':'Recebimento registrado.');
    }
    if (kind==='finance') {
      operations.setFinanceFilters(input);
      await refreshStaff();
      document.querySelector('[data-form="finance"] button[type="submit"]')?.focus();
    }
    if (kind==='expense') {
      await api(staffPath('expense'),{description:input.description,amount:Math.round(Number(input.amount)*100)});
      await refreshStaff(); notice('Saída registrada.');
    }
    if (kind==='unit') { await api(staffPath('unit'),{...input,fee:Math.round(Number(input.fee)*100),salon:!!input.salon,delivery:!!input.delivery}); await refreshStaff(); notice('Unidade salva.'); }
    if (kind==='table') { await api(staffPath('table'),input); await refreshStaff(); notice('Mesa cadastrada.'); }
    if (kind==='banner') {
      const image = await readImage(input.image);
      await api(staffPath('banner'),{image,alt:input.alt}); await refreshStaff(); notice('Banner publicado.');
    }
    if (kind==='product') {
      const photo = await readImage(input.photo);
      await api(staffPath('product'),{...input,photo,removePhoto:!!input.removePhoto,price:Math.round(Number(input.price)*100),salon:!!input.salon,delivery:!!input.delivery});
      await refreshStaff(); notice('Produto salvo.');
    }
  } catch(error) { errorText.textContent = error.message; }
  finally { submit.disabled = false; }
});
async function start() {
  if (porto && !slug && !tableToken && !state.unit && (!section || roster || staff)) {
    location.replace(unitPath({slug:portoSlug},staff?'admin':'cardapio')+location.hash);
    return;
  }
  if (staff) document.body.classList.add('admin-page');
  if (staff) {
    try { await refreshStaff(); } catch(error) { if ([401,403].includes(error.status)) await login(); else throw error; }
    setInterval(()=>{ if (slug && (porto || soundEnabled || orderTabs.includes(state.tab)) && document.querySelector('#staff-content')) refreshStaff(true).catch(()=>{}); },2200);
  } else if (slug || tableToken || state.unit) {
    await loadMenu();
    if (!subpage && !tableToken) { location.replace(unitPath(data.unit,data.unit.salon?'cardapio':'delivery')); return; }
    storefront();
    try { tracking.orders = JSON.parse(sessionStorage.getItem(trackingStorage()) || '[]'); } catch {}
    if (tracking.orders.length) void watchOrder(tracking.orders[0]);
    if (!porto) mascot();
  } else {
    const {units} = await api('units');
    if (roster) {
      document.title = 'Unidades | Parada Obrigatória';
      main.innerHTML = '<div class="cream locations-page"><section class="section"><div class="section-head">'+heading('Recife, PE','Escolha sua unidade')+'</div>'+unitCards(units)+'</section></div>';
    } else landing(units);
    mascot();
  }
}
start().catch(error=>{ main.innerHTML='<section class="section compact"><p class="error">'+escape(error.message)+'</p><a class="button outline" href="/">Voltar ao início</a></section>'; });
