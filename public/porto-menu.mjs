export const portoSlug = 'porto-ferreiro';
export const executive = 'Menu executivo';
export const entries = [
  'Salada Chicão', 'Caldinho de feijão', 'Caldinho de peixe', 'Caldinho de camarão',
  'Bolinho de bacalhau', 'Empada de camarão', 'Empada de palmito', 'Empada de queijo do reino'
];

export function choicesFor(item) {
  if (item.category === executive) return {label:'Entrada',values:entries};
  if (item.category === 'Happy Hour · Comidinhas' && item.name === 'Empada')
    return {label:'Recheio',values:['Queijo do reino','Camarão','Palmito']};
  if (item.category === 'Happy Hour · Comidinhas' && item.name === 'Espetinhos')
    return {label:'Espetinho',values:['Gato siamês','Camarão']};
  if (item.category === 'Happy Hour · Bebidas' && item.name === 'Caipis')
    return {label:'Fruta',values:['Uva','Abacaxi','Limão','Caju']};
  if (item.category === executive+' · Sobremesas' && item.name === 'Sorvete de creme com calda')
    return {label:'Calda',values:['Chocolate','Morango']};
  if (item.category === executive+' · Bebidas' && item.name === 'Água, refrigerante ou suco')
    return {label:'Bebida',values:['Água','Refrigerante','Suco']};
  return null;
}

const line = (section, category, list, fixedPrice) => list.map(([name, price, description = '']) =>
  [name, section === category ? section : section + ' · ' + category, description, (fixedPrice ?? price) * 100]);

export const portoMenu = [
  ...line(executive, executive, [
    ['Salada de salmão'], ['Salada Caesar de frango'], ['Ragu da casa', 0, 'Purê de banana da terra'],
    ['Bife à caçarola', 0, 'Espaguete no próprio molho'], ['Filé ao molho madeira', 0, 'Arroz branco e batatas fritas'],
    ['Filé à parmegiana', 0, 'Espaguete aos quatro queijos'], ['Filé Chateaubriand', 0, 'Arroz à grega e batata palha'],
    ['Ravioli de cabra'], ['Rigatoni à bolonhesa'], ['Frango desossado na brasa', 0, 'Farofa de ovos, arroz branco e vinagrete'],
    ['Linguado ao molho de alcaparras', 0, 'Arroz de cenoura e batatas sauté'],
    ['Linguado cítrico', 0, 'Molho de laranja, arroz de brócolis e batatas sauté'],
    ['Pescada na brasa', 0, 'Arroz de tomate'], ['Arroz de camarão'], ['Língua ao molho madeira', 0, 'Arroz e purê de batatas']
  ], 63),
  ...line(executive, 'Sobremesas', [
    ['Abacaxi com raspas de limão'], ['Pudim de leite'], ['Brigadeiro de colher'], ['Mini cartola'],
    ['Brownie com sorvete de creme'], ['Petit gâteau de doce de leite'],
    ['Sorvete de creme com calda', 0, 'Chocolate ou morango']
  ], 15),
  ...line(executive, 'Bebidas', [
    ['Água, refrigerante ou suco', 10], ['Café', 8], ['Red Bull', 15], ['Vinho em taça', 14], ['Chopp Brahma', 10]
  ]),
  ...line('Sugestões da semana', 'Segunda', [['Arroz de rabada', 39], ['Linguado ao molho de alcaparras', 42]]),
  ...line('Sugestões da semana', 'Terça', [
    ['Filé acebolado', 59, 'Farofa de jerimum'], ['Pescada na brasa', 59, 'Arroz de tomate'], ['Franguinho da vovó', 35]
  ]),
  ...line('Sugestões da semana', 'Quarta', [
    ['Filé à parmegiana', 59, 'Espaguete ao molho de queijo'], ['Frango desossado', 42]
  ]),
  ...line('Sugestões da semana', 'Quinta', [
    ['Rigatoni à bolonhesa', 55], ['Bife à caçarola', 49], ['Filé à milanesa', 54, 'Salada de batata']
  ]),
  ...line('Sugestões da semana', 'Sexta', [
    ['Cozido', 58, 'Serve 1 pessoa'], ['Dobradinha', 66], ['Língua ao molho madeira', 54]
  ]),
  ...line('Happy Hour', 'Comidinhas', [
    ['Caldinho de feijão', 11], ['Empada', 11, 'Queijo do reino, camarão ou palmito'], ['Bolinho de bacalhau', 12],
    ['Coxinha de galinha', 11], ['Pastéis', 34, '9 unidades'], ['Espetinhos', 34, 'Gato siamês ou camarão'],
    ['Filé com parmesão', 37], ['Pastel napolitano', 20], ['Canapé de carne', 59]
  ]),
  ...line('Happy Hour', 'Bebidas', [
    ['Chopp Brahma', 9], ['White Horse', 11], ['Red Label', 12, 'Dose'], ['Spaten', 14, '600 ml'], ['Old Parr', 17, 'Dose'],
    ['Caipis', 18, 'Uva, abacaxi, limão ou caju'], ['Gordon’s Tonic', 18], ['Big Ketel', 45],
    ['Cuervo Margarita', 24, 'Jose Cuervo Silver, licor de laranja, sumo de limão e borda de sal'], ['Carajillo 43 batido', 24]
  ]),
  ...line('Happy Wine', 'Vinhos brancos', [
    ['Rapariga da Quinta Colheita Seleccionada', 89, 'Alentejo, Portugal · Antão Vaz, Roupeiro e Arinto · 13%'],
    ['Esporão Pé Branco', 65, 'Alentejo, Portugal · Antão Vaz, Arinto, Roupeiro e Semillon · 12,5%'],
    ['Tarapacá Reserva Chardonnay', 99, 'Vale de Casablanca · Chardonnay · 12,5%'],
    ['Bacalhôa JP Azeitão Branco', 79, 'Península de Setúbal · Fernão Pires e Moscatel Graúdo · 13%'],
    ['Giacondi Bianco', 89, 'Itália · Trebbiano, Catarratto e Chardonnay · 11,5%'],
    ['Casal Mendes', 79, 'Beiras · Azal, Pederna, Trajadura e Loureiro · 10%'],
    ['Duas Quintas Branco · Ramos Pinto', 175, 'Douro · Rabigato, Viosinho e Arinto · 13,5%']
  ]),
  ...line('Happy Wine', 'Vinhos tintos', [
    ['Rapariga da Quinta Select', 69, 'Alentejo, Portugal · Aragonês, Syrah e Touriga Nacional · 13,5%'],
    ['Esporão Pé Tinto', 69, 'Alentejo, Portugal · Moreto, Castelão e Trincadeira · 13%'],
    ['Alta Vista Monte Lindo Malbec', 85, 'Mendoza, Argentina · Malbec · 13,5%'],
    ['Tarapacá Reserva Cabernet Sauvignon', 99, 'Vale do Maipo · Cabernet Sauvignon · 13,9%'],
    ['Bacalhôa JP Azeitão Tinto', 79, 'Península de Setúbal · Syrah · 13%'],
    ['Duas Quintas Tinto · Ramos Pinto', 175, 'Douro · Touriga Nacional, Touriga Franca e Tinta Barroca · 13,5%']
  ])
];

const days = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
const recifeTime = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/Recife', weekday:'short', hour:'numeric', hourCycle:'h23'
});

export function availability(category, now = new Date()) {
  const [section, group] = category.split(' · ');
  if (!['Happy Hour', 'Happy Wine', 'Sugestões da semana'].includes(section)) return '';
  const parts = Object.fromEntries(recifeTime.formatToParts(now).map(({type,value})=>[type,value]));
  if (section === 'Sugestões da semana') {
    return group === days[['Sun','Mon','Tue','Wed','Thu','Fri','Sat'].indexOf(parts.weekday)] ? '' : 'Disponível na '+group.toLowerCase();
  }
  return ['Mon','Tue','Wed','Thu'].includes(parts.weekday) && Number(parts.hour)>=15 && Number(parts.hour)<19
    ? '' : 'Segunda a quinta, das 15h às 19h';
}
