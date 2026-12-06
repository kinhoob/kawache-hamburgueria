# Kawache Hamburgueria

Instale as dependências com `npm ci`. Execute `npm start` e abra o [cardápio](http://127.0.0.1:3200/), o [delivery](http://127.0.0.1:3200/delivery) ou o [painel](http://127.0.0.1:3200/admin). A demonstração local dispensa senha, inicia seis mesas e usa o banco separado `data/kawache.sqlite`. Os 66 produtos e os preços iniciais vieram do [cardápio público da Kawache](https://instadelivery.com.br/kawachehamb%C3%BArgueria). As fotos dos produtos carregam do catálogo público e podem ser substituídas no painel.

- **Salão.** Em **Mesas**, gere, baixe ou imprima o QR de cada mesa. Pedidos feitos pelo QR chegam à fila com o número da mesa.
- **PDV.** Registre vendas de balcão, mesa e delivery. Você pode registrar o recebimento na hora ou mais tarde pelo próprio pedido.
- **Pedidos.** Acompanhe as filas **Pedidos das mesas**, **Delivery** e **Balcão**, imprima comandas pelo navegador e ative o alerta sonoro da equipe. No delivery, registre o despacho para atualizar o acompanhamento do cliente. O pedido mínimo de delivery é R$ 20 em produtos. Os itens da categoria **Na brasa** começam restritos ao salão.
- **Faturamento.** Selecione o canal e as datas inicial e final no horário de Recife. As vendas usam a data do pedido. Os recebimentos usam a data do lançamento. Selecione **Todos os canais** para ver as saídas gerais e o saldo do caixa. A exportação CSV usa os filtros aplicados.
- **Gestão.** Edite produtos, fotos, preços, disponibilidade por canal, banners, mesas, taxa de entrega e dados da loja.

Para operar fora do computador local, hospede o modo Kawache com Node.js 22.13 ou superior, HTTPS e armazenamento persistente. Configure `KAWACHE_UNIT_PASSWORDS` como um objeto JSON com a chave `kawache` e uma senha de pelo menos 12 caracteres. Use `KAWACHE_PUBLIC_URL` com a origem HTTPS que os clientes abrirão e `KAWACHE_HOST` com a interface de rede do servidor. `KAWACHE_PORT` altera a porta e `KAWACHE_DB` permite escolher o caminho do SQLite. Faça backup regular do banco.

Antes de receber pedidos reais, confirme no painel a taxa de entrega, que começa em R$ 0, revise a disponibilidade dos itens e teste a impressora. O delivery próprio usa endereço informado pelo cliente e despacho pela equipe. Pix, cartão e dinheiro são registros de recebimento. O link do InstaDelivery abre a loja externa e os pedidos desse serviço não são sincronizados. Variações e complementos específicos do catálogo externo podem ser combinados nas observações ou cadastrados como produtos.



## Publicar na Vercel com Turso

Importe este repositório na Vercel e conecte um banco Turso exclusivo da Kawache. A integração fornece `TURSO_DATABASE_URL` e `TURSO_AUTH_TOKEN`. O servidor também aceita `KAWACHE_DATABASE_URL` e `KAWACHE_AUTH_TOKEN` para configuração manual.

Configure `KAWACHE_UNIT_PASSWORDS` como variável sensível e `KAWACHE_PUBLIC_URL` com a origem HTTPS de produção. Use um banco separado para prévias caso elas precisem testar pedidos. Um banco novo recebe o catálogo inicial e seis mesas. O histórico do SQLite local entra apenas por migração explícita.
