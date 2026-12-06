export const paymentNames = {pix:'Pix',dinheiro:'Dinheiro',debito:'Cartão de débito',credito:'Cartão de crédito'};
const day = date => new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Recife'}).format(date);
const localDay = timestamp => day(new Date(timestamp.replace(' ','T')+'Z'));
const sum = (rows, value) => rows.reduce((total,row)=>total+value(row),0);
const terminal = order => ['delivered','cancelled'].includes(order.status);

export function createOperations({escape,brl,button,opt,field,dateLabel,channels}) {
  const paymentOptions = (label) => opt('',label)+Object.entries(paymentNames).map(([value,name])=>opt(value,name)).join('');
  const channelNames = {table:'Mesas',waiter:'Mesas',counter:'Balcão',delivery:'Delivery'};
  const channelFilters = {
    both:{label:'Mesas e delivery',channels:['table','waiter','delivery']},
    tables:{label:'Somente mesas',channels:['table','waiter']},
    delivery:{label:'Somente delivery',channels:['delivery']},
    counter:{label:'Somente balcão',channels:['counter']},
    all:{label:'Todos os canais',channels:Object.keys(channelNames)}
  };
  const today = day(new Date());
  const filters = {from:today.slice(0,7)+'-01',to:today,channel:'both'};
  const includesChannel = channel => channelFilters[filters.channel].channels.includes(channel);
  const inRange = timestamp => {
    const date = localDay(timestamp);
    return (!filters.from || date>=filters.from) && (!filters.to || date<=filters.to);
  };
  const line = (label,value) => '<div class="line"><span>'+escape(label)+'</span><strong>'+value+'</strong></div>';
  const metric = (label,value) => '<div><span>'+label+'</span><strong>'+value+'</strong></div>';
  const totals = data => {
    const channelOrders = data.orders.filter(o=>includesChannel(o.channel));
    const orders = channelOrders.filter(o=>inRange(o.created));
    const orderIds = new Set(channelOrders.map(o=>o.id));
    return {
      delivered:orders.filter(o=>o.status==='delivered'),
      open:orders.filter(o=>!terminal(o)),
      cancelled:orders.filter(o=>o.status==='cancelled'),
      receipts:data.receipts.filter(r=>orderIds.has(r.order_id) && inRange(r.created)),
      expenses:filters.channel==='all' ? data.expenses.filter(e=>inRange(e.created)) : []
    };
  };
  return {
    paymentOptions,
    pos(data) {
      return '<form class="panel kawache-pos" data-form="pos"><div class="kawache-pos-layout"><section><h3>Produtos</h3>'+
        field('Buscar no catálogo','search','','type="search" placeholder="Nome ou categoria"')+
        '<div class="kawache-pos-items">'+data.products.filter(p=>p.delivery || p.salon).map(p=>
          '<div class="pos-item line" data-product="'+escape((p.name+' '+p.category).toLowerCase())+'" data-price="'+p.price+'" data-salon="'+p.salon+'" data-delivery="'+p.delivery+'">'+
          '<span>'+escape(p.name)+'<small>'+brl(p.price)+'</small></span>'+
          '<input aria-label="Quantidade de '+escape(p.name)+'" name="p'+p.id+'" value="0" type="number" min="0" max="30"></div>'
        ).join('')+'</div></section><section class="kawache-pos-checkout"><h3>Resumo da venda</h3>'+
        '<label>Canal<select name="channel">'+opt('counter','Balcão')+(data.unit.salon && data.tables.some(t=>t.active)?opt('waiter','Mesa'):'')+
        (data.unit.delivery?opt('delivery','Delivery'):'')+'</select></label>'+
        '<label data-pos-mesa>Mesa<select name="tableId">'+data.tables.filter(t=>t.active).map(t=>opt(t.id,t.label)).join('')+'</select></label>'+
        field('Nome do cliente','customer','','maxlength="80"')+field('Telefone com DDD','phone','','type="tel" maxlength="35"')+
        '<div data-pos-address>'+field('Endereço completo','address','','maxlength="300"')+'</div>'+
        '<label>Pagamento<select name="payment">'+paymentOptions('Receber depois')+'</select></label>'+
        '<label>Observações<textarea name="notes" maxlength="500"></textarea></label>'+
        '<div class="line"><strong>Total</strong><strong class="price" data-pos-total></strong></div>'+
        '<button class="button">Registrar pedido</button><p class="error" role="alert"></p></section></div></form>';
    },
    refreshPos(form, data, resetUnavailable=false) {
      const {channel,search,customer,phone,address}=form.elements;
      const delivery = channel.value==='delivery';
      const table = channel.value==='waiter';
      form.querySelector('[data-pos-mesa]').hidden = !table;
      form.querySelector('[data-pos-address]').hidden = !delivery;
      customer.required = delivery || table;
      phone.required = address.required = delivery;
      let total = delivery ? data.unit.fee : 0;
      for (const row of form.querySelectorAll('.pos-item')) {
        const quantity = row.querySelector('input');
        const available = (delivery?row.dataset.delivery:row.dataset.salon)==='1';
        if (!available && resetUnavailable) quantity.value='0';
        quantity.disabled = !available;
        row.hidden = !available || !row.dataset.product.includes(search.value.toLowerCase().trim());
        if (available) total += Number(quantity.value)*Number(row.dataset.price);
      }
      form.querySelector('[data-pos-total]').textContent = brl(total);
    },
    orderActions(order, data) {
      const receipt = data.receipts.find(r=>r.order_id===order.id);
      const ticket = button('Imprimir ticket','order-print','data-id="'+order.id+'"','outline mini');
      return '<div class="row kawache-order-actions">'+ticket+
        (receipt?'<span class="pill">Pago · '+paymentNames[receipt.method]+'</span>':
          order.status==='cancelled'?'':button('Registrar pagamento','order-payment','data-id="'+order.id+'"','outline mini'))+
        (!receipt && !terminal(order)?button('Cancelar','order-cancel','data-id="'+order.id+'"','outline mini'):'')+'</div>';
    },
    ticket(order) {
      const place = order.table_label ? 'Mesa '+escape(order.table_label) : escape(channels[order.channel]);
      const rows = order.items.map(i=>'<div class="kt-item"><b>'+Number(i.quantity)+'×</b><span>'+escape(i.name)+'</span><em>'+brl(i.quantity*i.price)+'</em></div>').join('');
      return '<div class="kawache-ticket"><header class="kt-head"><b class="kt-brand">KAWACHE</b><small>Hamburgueria artesanal</small></header>'+
        '<p class="kt-no">Pedido #'+order.id+'</p><p class="kt-where">'+place+'</p><p class="kt-meta">'+dateLabel(order.created)+'</p>'+
        '<div class="kt-who"><p>'+escape(order.customer)+(order.phone?' · '+escape(order.phone):'')+'</p>'+(order.address?'<p>'+escape(order.address)+'</p>':'')+'</div>'+
        '<div class="kt-items">'+rows+'</div>'+
        (order.notes?'<p class="kt-notes"><b>OBS:</b> '+escape(order.notes)+'</p>':'')+
        '<div class="kt-totals">'+(order.fee?'<div><span>Entrega</span><span>'+brl(order.fee)+'</span></div>':'')+
        '<div class="kt-total"><span>Total</span><span>'+brl(order.total)+'</span></div></div>'+
        (order.payment_preference?'<p class="kt-meta">Pagamento na entrega · '+escape(paymentNames[order.payment_preference])+'</p>':'')+
        '<p class="kt-foot">Obrigado pela preferência</p>'+
        button('Imprimir ticket','print','','kt-print')+'</div>';
    },
    finance(data) {
      const {delivered,open,cancelled,receipts,expenses}=totals(data);
      const sales = sum(delivered,o=>o.total);
      const fees = sum(delivered,o=>o.fee);
      const received = sum(receipts,r=>r.amount);
      const spent = sum(expenses,e=>e.amount);
      const products = new Map();
      for (const order of delivered) for (const item of order.items) {
        const entry = products.get(item.name) || {quantity:0,value:0};
        entry.quantity += item.quantity;
        entry.value += item.quantity*item.price;
        products.set(item.name,entry);
      }
      const allChannels = filters.channel==='all';
      const visibleChannels = [...new Set(channelFilters[filters.channel].channels.map(channel=>channelNames[channel]))];
      return '<form class="panel kawache-dates" data-form="finance"><label>Canal<select name="channel">'+
        Object.entries(channelFilters).map(([key,{label}])=>opt(key,label,filters.channel)).join('')+'</select></label>'+
        field('De','from',filters.from,'type="date"')+field('Até','to',filters.to,'type="date"')+
        '<button class="button" type="submit">Aplicar filtros</button>'+
        button('Exportar CSV','finance-export','','outline')+'<p class="error" role="alert"></p></form>'+
        '<section class="panel"><h3>Vendas e caixa</h3><div class="grid finance">'+
        metric('Vendas entregues',brl(sales))+metric('Recebimentos',brl(received))+
        (allChannels?metric('Saídas registradas',brl(spent))+metric('Saldo do período',brl(received-spent)):'')+
        metric('Ticket médio',brl(delivered.length?sales/delivered.length:0))+
        metric('Em aberto',brl(sum(open,o=>o.total)))+'</div>'+
        '<p class="subtle">'+delivered.length+' entregues · '+open.length+' em aberto · '+cancelled.length+' cancelados · '+brl(fees)+' em taxas de entrega</p>'+
        '<p class="subtle">Vendas pela data do pedido. Recebimentos pela data do lançamento.'+
        (allChannels?' Saídas pela data do lançamento.':' Selecione Todos os canais para ver as saídas e o saldo geral.')+'</p></section>'+
        '<div class="split"><section class="panel"><h3>Vendas por canal</h3>'+
        visibleChannels.map(label=>line(label,brl(sum(delivered.filter(o=>channelNames[o.channel]===label),o=>o.total)))).join('')+
        '<h3>Recebimentos por forma</h3>'+Object.entries(paymentNames).map(([method,label])=>
          line(label,brl(sum(receipts.filter(r=>r.method===method),r=>r.amount)))).join('')+'</section>'+
        '<section class="panel"><h3>Produtos vendidos</h3>'+
        ([...products].sort((a,b)=>b[1].quantity-a[1].quantity).map(([name,entry])=>
          line(entry.quantity+' × '+name,brl(entry.value))).join('') || '<p>Sem vendas no período.</p>')+'</section></div>'+
        (allChannels?'<div class="split"><form class="panel" data-form="expense"><h3>Registrar saída</h3>'+
        field('Descrição','description','','required maxlength="160"')+
        field('Valor (R$)','amount','','required type="number" min=".01" max="1000000" step=".01"')+
        '<button class="button">Registrar saída</button><p class="error" role="alert"></p></form>'+
        '<section class="panel"><h3>Saídas do período</h3>'+
        (expenses.map(e=>line(dateLabel(e.created)+' · '+e.description,brl(e.amount))).join('') || '<p>Nenhuma saída registrada.</p>')+'</section></div>':'');
    },
    setFinanceFilters({from,to,channel}) {
      if (from && to && from>to) throw new Error('A data inicial deve vir antes da data final.');
      if (!Object.hasOwn(channelFilters,channel)) throw new Error('Selecione um canal válido.');
      Object.assign(filters,{from,to,channel});
    },
    exportFinance(data) {
      const {delivered,open,cancelled,receipts,expenses}=totals(data);
      const rows = [['Tipo','Data (Recife)','Pedido','Descrição','Valor (R$)']];
      const value = cents => (cents/100).toFixed(2).replace('.',',');
      for (const o of [...delivered,...open,...cancelled]) rows.push([o.status==='delivered'?'Venda entregue':o.status==='cancelled'?'Cancelado':'Em aberto',dateLabel(o.created),o.id,channelNames[o.channel] || channels[o.channel],value(o.total)]);
      for (const r of receipts) rows.push(['Recebimento',dateLabel(r.created),r.order_id,paymentNames[r.method],value(r.amount)]);
      for (const e of expenses) rows.push(['Saída',dateLabel(e.created),'',e.description,value(e.amount)]);
      const quote = cell => '"'+String(cell).replace(/^([\s]*[=+@-])/,"'$1").replaceAll('"','""')+'"';
      const url = URL.createObjectURL(new Blob(['\ufeff',rows.map(r=>r.map(quote).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}));
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'kawache-faturamento.csv';
      anchor.click();
      setTimeout(()=>URL.revokeObjectURL(url),1000);
    }
  };
}
