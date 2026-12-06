import { createServer } from 'node:http';
import { AsyncLocalStorage } from 'node:async_hooks';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { createClient } from '@libsql/client/web';
import { availability, choicesFor, portoMenu, portoSlug } from './public/porto-menu.mjs';
import { kawacheMenu } from './kawache-menu.mjs';

const root = fileURLToPath(new URL('.', import.meta.url));
const porto = process.argv.includes('--porto') || process.env.PORTO_MODE === '1';
const kawache = process.argv.includes('--kawache') || process.env.KAWACHE_MODE === '1';
const kawacheSlug = 'kawache';
const config = key => process.env['KAWACHE_'+key];
const hosted = process.env.VERCEL === '1';
const databaseUrl = kawache ? (config('DATABASE_URL') || process.env.TURSO_DATABASE_URL) : porto ? process.env.PORTO_DATABASE_URL : process.env.TURSO_DATABASE_URL;
const authToken = kawache ? (config('AUTH_TOKEN') || process.env.TURSO_AUTH_TOKEN) : porto ? process.env.PORTO_AUTH_TOKEN : process.env.TURSO_AUTH_TOKEN;
if (hosted && (!databaseUrl || !authToken)) throw Error('Conecte o banco Turso ao projeto.');
const remote = databaseUrl ? createClient({url:databaseUrl,authToken}) : null;
const databasePath = kawache ? config('DB') : porto ? process.env.PORTO_DB : process.env.PARADA_DB;
if (!remote && !databasePath) mkdirSync(join(root,'data'),{recursive:true});
const local = remote ? null : new DatabaseSync(databasePath || join(root,'data',kawache?'kawache.sqlite':porto?'porto-ferreiro.sqlite':'parada.sqlite'));
local?.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
const connection = new AsyncLocalStorage();
let localQueue = Promise.resolve();

async function execute(query,args,method) {
  const active = connection.getStore();
  if (remote) {
    const result = await (active || remote).execute({sql:query,args});
    if (method==='all') return result.rows;
    if (method==='get') return result.rows[0];
    return {changes:result.rowsAffected,lastInsertRowid:result.lastInsertRowid===undefined?undefined:Number(result.lastInsertRowid)};
  }
  if (!active) {
    let pending;
    do { pending = localQueue; await pending; } while (pending!==localQueue);
  }
  return local.prepare(query)[method](...args);
}
const sql = query => ({
  all:(...args)=>execute(query,args,'all'),
  get:(...args)=>execute(query,args,'get'),
  run:(...args)=>execute(query,args,'run')
});
async function exec(query) {
  if (remote) return (connection.getStore() || remote).executeMultiple(query);
  return local.exec(query);
}
async function transaction(work) {
  if (remote) {
    const tx = await remote.transaction('write');
    try { const result = await connection.run(tx,work); await tx.commit(); return result; }
    finally { tx.close(); }
  }
  const queued = localQueue;
  let release;
  localQueue = new Promise(resolve=>{release=resolve;});
  await queued;
  try {
    local.exec('BEGIN IMMEDIATE');
    try { const result = await connection.run(true,work); local.exec('COMMIT'); return result; }
    catch (error) { local.exec('ROLLBACK'); throw error; }
  } finally { release(); }
}
await transaction(async () => {
await exec(`
  CREATE TABLE IF NOT EXISTS settings (name TEXT PRIMARY KEY, value TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS units (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, address TEXT NOT NULL DEFAULT '',
    hours TEXT NOT NULL DEFAULT '', delivery INTEGER NOT NULL DEFAULT 1,
    fee INTEGER NOT NULL DEFAULT 0, ifood TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS products (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL, description TEXT NOT NULL, image TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS unit_banners (
    id INTEGER PRIMARY KEY, unit INTEGER NOT NULL REFERENCES units(id), mime TEXT NOT NULL, image BLOB NOT NULL, alt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS product_images (
    id TEXT PRIMARY KEY, mime TEXT NOT NULL, image BLOB NOT NULL
  );
  CREATE TABLE IF NOT EXISTS listings (
    unit INTEGER REFERENCES units(id), product INTEGER REFERENCES products(id), price INTEGER NOT NULL,
    salon INTEGER NOT NULL, delivery INTEGER NOT NULL, PRIMARY KEY(unit,product)
  );
  CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY, unit INTEGER NOT NULL REFERENCES units(id), label TEXT NOT NULL,
    token TEXT NOT NULL UNIQUE, active INTEGER NOT NULL DEFAULT 1, UNIQUE(unit,label)
  );
  CREATE TABLE IF NOT EXISTS orders (
    id INTEGER PRIMARY KEY, token TEXT NOT NULL UNIQUE, unit INTEGER NOT NULL REFERENCES units(id),
    table_id INTEGER REFERENCES tables(id), channel TEXT NOT NULL, customer TEXT NOT NULL, address TEXT NOT NULL,
    phone TEXT NOT NULL, notes TEXT NOT NULL, total INTEGER NOT NULL, fee INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'received', created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS order_items (
    order_id INTEGER REFERENCES orders(id), product INTEGER REFERENCES products(id), name TEXT NOT NULL,
    price INTEGER NOT NULL, quantity INTEGER NOT NULL, PRIMARY KEY(order_id, product)
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY, order_id INTEGER NOT NULL REFERENCES orders(id), status TEXT NOT NULL, time TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );
  CREATE TABLE IF NOT EXISTS staff_sessions (id TEXT PRIMARY KEY, unit INTEGER REFERENCES units(id), expires INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS staff_login_limits (address TEXT PRIMARY KEY, count INTEGER NOT NULL, until INTEGER NOT NULL);
`);
});
const token = () => randomBytes(18).toString('base64url');
const kawacheAddress = 'Rua Pará, 104 · Jardim Brasil I · Olinda, PE';
const kawacheHours = 'Seg 17h45–23h55 · Ter/Qua 17h45–23h32 · Qui 17h–23h32 · Sex/Sáb 17h40–00h02 · Dom 17h30–00h02';
const locations = kawache ? [[kawacheSlug,'Kawache Hamburgueria',kawacheAddress,kawacheHours,1,1]] : porto ? [[portoSlug,'Boteco Porto Ferreiro','','',1,0]] : [
  ['gracas','Graças','Rua Cardeal Arco Verde, 315','Todos os dias · 16h30 às 23h30',1,1],
  ['boa-viagem','Boa Viagem','Rua Tenente João Cícero, em frente ao nº 400','Terça a domingo · 16h30 às 23h30',1,0],
  ['casa-forte','Casa Forte','Estrada das Ubaias, 456','Todos os dias · 16h30 às 23h30',1,1],
  ['zona-sul','Delivery Zona Sul','','Todos os dias · 16h30 às 23h30',0,1]
];
const slugify = name => name.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
await transaction(async () => {
  if (!(await sql("SELECT name FROM pragma_table_info('unit_banners') WHERE name='id'").get())) {
    await exec(`
      ALTER TABLE unit_banners RENAME TO single_unit_banners;
      CREATE TABLE unit_banners (
        id INTEGER PRIMARY KEY, unit INTEGER NOT NULL REFERENCES units(id), mime TEXT NOT NULL, image BLOB NOT NULL, alt TEXT NOT NULL
      );
      INSERT INTO unit_banners (unit,mime,image,alt) SELECT unit,mime,image,alt FROM single_unit_banners;
      DROP TABLE single_unit_banners;
    `);
  }
  if (!(await sql("SELECT name FROM pragma_table_info('units') WHERE name='slug'").get())) {
    await exec("ALTER TABLE units ADD COLUMN slug TEXT; ALTER TABLE units ADD COLUMN salon INTEGER NOT NULL DEFAULT 1;");
    for (const {id,name} of (await sql('SELECT id,name FROM units').all())) {
      const known = locations.find(row => row[1]===name);
      (await sql('UPDATE units SET slug=? WHERE id=?').run(known?.[0] || (slugify(name) || 'unidade')+'-'+id,id));
    }
    await exec('CREATE UNIQUE INDEX units_slug ON units(slug)');
  }
  if (!(await sql("SELECT name FROM pragma_table_info('listings') WHERE name='name'").get())) {
    await exec('ALTER TABLE listings ADD COLUMN name TEXT; ALTER TABLE listings ADD COLUMN category TEXT; ALTER TABLE listings ADD COLUMN description TEXT; ALTER TABLE listings ADD COLUMN image TEXT;');
  }
  if (!(await sql("SELECT name FROM pragma_table_info('order_items') WHERE name='image'").get())) {
    await exec("ALTER TABLE order_items ADD COLUMN image TEXT NOT NULL DEFAULT ''");
  }
  if (kawache) {
    if (!(await sql("SELECT name FROM pragma_table_info('orders') WHERE name='payment_preference'").get())) {
      await exec("ALTER TABLE orders ADD COLUMN payment_preference TEXT NOT NULL DEFAULT ''");
    }
    await exec(`
    CREATE TABLE IF NOT EXISTS kawache_receipts (
      order_id INTEGER PRIMARY KEY REFERENCES orders(id),
      method TEXT NOT NULL, amount INTEGER NOT NULL,
      created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    CREATE TABLE IF NOT EXISTS kawache_expenses (
      id INTEGER PRIMARY KEY, unit INTEGER NOT NULL REFERENCES units(id),
      description TEXT NOT NULL, amount INTEGER NOT NULL,
      created TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    `);
  }
});
if (!(await sql('SELECT id FROM units LIMIT 1').get()) && (kawache || porto || process.env.PARADA_SEED !== '0')) {
  await transaction(async () => {
    if ((await sql('SELECT id FROM units LIMIT 1').get())) return;
    (await sql("INSERT INTO settings VALUES ('demo','1')").run());
    for (const [slug,name,address,hours,salon,delivery] of locations) {
      const unit = (await sql('INSERT INTO units (slug,name,address,hours,salon,delivery,fee) VALUES (?,?,?,?,?,?,?)').run(slug,name,address,hours,salon,delivery,!kawache && delivery ? 700 : 0)).lastInsertRowid;
      for (let n = 1; salon && n <= 6; n++) (await sql('INSERT INTO tables (unit,label,token) VALUES (?,?,?)').run(unit, String(n).padStart(2, '0'), token()));
    }
    for (const [name, category, description, price, image=''] of (kawache ? kawacheMenu : porto ? portoMenu : [
      ['Parada da Casa', 'Burgers', 'Pão brioche, carne na chapa, cheddar e molho da casa.', 2890],
      ['Bacon na Chapa', 'Burgers', 'Carne na chapa, bacon crocante, cheddar e cebola.', 3290],
      ['Duplo da Parada', 'Burgers', 'Duas carnes na chapa, queijo derretido e picles.', 3890],
      ['Batata crocante', 'Acompanhamentos', 'Porção de batatas fritas.', 1590],
      ['Refrigerante', 'Bebidas', 'Lata de 350 ml.', 690]
    ])) {
      const product = (await sql('INSERT INTO products (name,category,description,image) VALUES (?,?,?,?)').run(name,category,description,image)).lastInsertRowid;
      (await sql('INSERT INTO listings (unit,product,price,salon,delivery) SELECT id,?,?,salon,delivery*? FROM units').run(product,price,Number(!kawache || category!=='Na brasa')));
    }
  });
}
if (kawache) {
  await sql("UPDATE units SET address=?,hours=? WHERE slug=? AND address='Olinda, PE' AND hours='17h40 às 00h02'")
    .run(kawacheAddress,kawacheHours,kawacheSlug);
}
if (!kawache && !porto && (await sql("SELECT value FROM settings WHERE name='demo'").get()) && !(await sql("SELECT value FROM settings WHERE name='locations-v2'").get())) {
  await transaction(async () => {
    if ((await sql("SELECT value FROM settings WHERE name='locations-v2'").get())) return;
    for (const [slug,name,address,hours,salon,delivery] of locations) {
      const unit = (await sql('SELECT * FROM units WHERE slug=?').get(slug));
      if (unit && !unit.address && unit.hours==='16h30 às 23h30') {
        (await sql('UPDATE units SET address=?,hours=?,salon=?,delivery=? WHERE id=?').run(address,hours,salon,delivery,unit.id));
      }
      if (!unit && slug==='zona-sul') {
        const id = (await sql('INSERT INTO units (slug,name,address,hours,salon,delivery,fee) VALUES (?,?,?,?,?,?,700)').run(slug,name,address,hours,salon,delivery)).lastInsertRowid;
        const source = (await sql("SELECT id FROM units WHERE slug='gracas'").get());
        if (source) (await sql('INSERT INTO listings (unit,product,price,salon,delivery) SELECT ?,product,price,0,1 FROM listings WHERE unit=? AND delivery=1').run(id,source.id));
      }
    }
    (await sql("INSERT INTO settings VALUES ('locations-v2','1')").run());
  });
}
const managerPassword = kawache ? undefined : porto ? process.env.PORTO_ADMIN_PASSWORD : process.env.PARADA_ADMIN_PASSWORD;
const credentials = new Map(Object.entries(JSON.parse((kawache ? config('UNIT_PASSWORDS') : porto ? process.env.PORTO_UNIT_PASSWORDS : process.env.PARADA_UNIT_PASSWORDS) || '{}')));
const passwords = [...credentials.values(),...(managerPassword?[managerPassword]:[])];
if (passwords.some(p=>typeof p!=='string' || p.length<12 || p.length>256 || p.trim()!==p) || new Set(passwords).size!==passwords.length) {
  throw Error('Defina senhas distintas, de 12 a 256 caracteres, sem espaços nas extremidades.');
}
const orderStreams = new Map();
const steps = ['received','preparing','ready','delivered'];
const deliverySteps = ['received','preparing','ready','dispatch','delivered'];
const host = (kawache ? config('HOST') : porto ? process.env.PORTO_HOST : process.env.PARADA_HOST) || '127.0.0.1';
const publicUrl = kawache ? config('PUBLIC_URL') : porto ? process.env.PORTO_PUBLIC_URL : process.env.PARADA_PUBLIC_URL;
const loopback = ['127.0.0.1','localhost','::1'].includes(host);
const demoAccess = !hosted && !passwords.length && loopback && !publicUrl && !!(await sql("SELECT value FROM settings WHERE name='demo'").get());
if (!passwords.length && (hosted || !loopback || publicUrl)) throw Error('Defina as senhas administrativas antes de expor o servidor.');
const check = (valid, message, status = 400) => { if (!valid) throw Object.assign(new Error(message), { status }); };
const clean = (value, max = 200) => typeof value === 'string' ? value.trim().slice(0,max) : '';
const integer = (value, min, max) => { const n = Number(value); check(Number.isInteger(n) && n >= min && n <= max, 'Valor numérico inválido.'); return n; };
const required = (value, label, max) => { const t = clean(value,max); check(t, 'Preencha ' + label + '.'); return t; };
const paymentMethods = new Set(['pix','dinheiro','debito','credito']);
async function recordPayment(orderId, method, amount) {
  check(paymentMethods.has(method),'Selecione uma forma de pagamento.');
  check((await sql('INSERT OR IGNORE INTO kawache_receipts (order_id,method,amount) VALUES (?,?,?)').run(orderId,method,amount)).changes,
    'O pagamento já foi registrado.',409);
}
function link(value, ifood = false) {
  const raw = clean(value,1000);
  if (!raw) return '';
  let url;
  try { url = new URL(raw); } catch { check(false,'Informe um link HTTPS válido.'); }
  check(url.protocol === 'https:' && (!ifood || /(^|\.)ifood\.com\.br$/.test(url.hostname)), 'Informe um link HTTPS válido.');
  return url.href;
}
async function body(req, limit=64000) {
  let data = '';
  for await (const chunk of req) { data += chunk; check(data.length <= limit, 'Conteúdo muito grande.', 413); }
  try { const result = JSON.parse(data); check(result && typeof result === 'object','Dados inválidos.'); return result; }
  catch { check(false,'Dados inválidos.'); }
}
const units = async () => (await sql('SELECT * FROM units ORDER BY id').all());
const unitBySlug = async slug => (await sql('SELECT * FROM units WHERE slug=?').get(slug));
const bannersFor = async unit => (await sql('SELECT id,alt FROM unit_banners WHERE unit=? ORDER BY id').all(unit));
function isRasterImage(mime, bytes) {
  if (mime==='image/png') return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  if (mime==='image/jpeg') return bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex'));
  return mime==='image/webp' && bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP';
}
function uploadedImage(value) {
  const image = typeof value==='string' && value.match(/^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/);
  check(image,'Selecione uma imagem JPG, PNG ou WebP.');
  const mime = image[1];
  const bytes = Buffer.from(image[2],'base64');
  check(bytes.length<=2*1024*1024,'A imagem deve ter até 2 MB.',413);
  check(isRasterImage(mime,bytes),'O conteúdo da imagem não corresponde ao formato selecionado.');
  return {mime,bytes};
}
const listings = async (unit) => (await sql(`SELECT p.id, COALESCE(l.name,p.name) AS name,COALESCE(l.category,p.category) AS category,
  COALESCE(l.description,p.description) AS description,COALESCE(l.image,p.image) AS image,l.price,l.salon,l.delivery
  FROM listings l JOIN products p ON p.id=l.product WHERE l.unit=? ORDER BY p.id`).all(unit));
const tableByToken = async (key) => (await sql('SELECT * FROM tables WHERE token=? AND active=1').get(key));
const orderItems = async (id) => (await sql('SELECT name,price,quantity,image FROM order_items WHERE order_id=? ORDER BY product').all(id));
async function publicOrder(order) {
  check(order,'Pedido não encontrado.',404);
  const unit = (await sql('SELECT name FROM units WHERE id=?').get(order.unit));
  const table = order.table_id ? (await sql('SELECT label FROM tables WHERE id=?').get(order.table_id)) : null;
  return {
    id: order.id, status: order.status, total: order.total, fee: order.fee, channel: order.channel,
    customer: order.customer, unit: unit.name, table: table?.label ?? null, created: order.created, items: await orderItems(order.id),
    events: (await sql('SELECT status,time FROM events WHERE order_id=? ORDER BY id').all(order.id))
  };
}
async function streamOrder(res, order) {
  const snapshot = await publicOrder(order);
  res.writeHead(200,{'Content-Type':'application/x-ndjson','Cache-Control':'no-store, no-transform','X-Accel-Buffering':'no'});
  res.write(JSON.stringify(snapshot)+'\n');
  if (['delivered','cancelled'].includes(order.status)) { res.end(); return; }
  const listeners = orderStreams.get(order.id) || new Set();
  orderStreams.set(order.id,listeners);
  listeners.add(res);
  const heartbeat = setInterval(() => res.write('\n'),20000);
  res.on('close',() => {
    clearInterval(heartbeat);
    listeners.delete(res);
    if (!listeners.size) orderStreams.delete(order.id);
  });
}
async function publishOrder(id) {
  const listeners = orderStreams.get(id);
  if (!listeners?.size) return;
  const order = (await sql('SELECT * FROM orders WHERE id=?').get(id));
  const message = JSON.stringify(await publicOrder(order))+'\n';
  for (const response of listeners) {
    if (['delivered','cancelled'].includes(order.status)) response.end(message);
    else response.write(message);
  }
}
async function createOrder(input, staffUnit) {
  return await transaction(async () => {
    const channel = staffUnit ? (kawache && input.channel ? input.channel : 'waiter') : input.channel;
    check((staffUnit ? (kawache ? ['waiter','counter','delivery'] : ['waiter']) : ['table','delivery']).includes(channel), 'Canal inválido.');
    const table = channel === 'table' ? await tableByToken(clean(input.tableToken,100)) :
      channel === 'waiter' ? (await sql('SELECT * FROM tables WHERE id=? AND unit=? AND active=1').get(integer(input.tableId,1,1e9),staffUnit)) : null;
    check(['delivery','counter'].includes(channel) || table, 'Mesa indisponível.');
    const unit = (await sql('SELECT * FROM units WHERE id=?').get(table ? table.unit : staffUnit || integer(input.unit,1,1e9)));
    check(unit && (channel === 'delivery' ? unit.delivery : unit.salon), 'Unidade ou canal indisponível.');
    const customer = channel==='counter' ? clean(input.customer,80) || 'Balcão' : required(input.customer,'o nome',80);
    const address = channel === 'delivery' ? required(input.address,'o endereço',300) : '';
    const phone = kawache && staffUnit && channel!=='delivery' ? clean(input.phone,35) : required(input.phone,'o telefone',35);
    const digits = phone.replace(/\D/g,'');
    check(!phone || (/^\+?[\d ().-]+$/.test(phone) && /^(?:\d{10,11}|55\d{10,11})$/.test(digits)), 'Informe um telefone com DDD.');
    check(Array.isArray(input.items) && input.items.length > 0 && input.items.length <= 50,'Selecione os itens.');
    const available = new Map((await listings(unit.id)).filter(item => channel === 'delivery' ? item.delivery : item.salon).map(item => [item.id,item]));
    const selected = new Map();
    let total = channel === 'delivery' ? unit.fee : 0;
    for (const line of input.items) {
      check(line && typeof line === 'object','Item inválido.');
      const id = integer(line.id,1,1e9);
      const item = available.get(id);
      check(item && !selected.has(id),'Um dos itens está indisponível ou duplicado.');
      const quantity = integer(line.quantity,1,30);
      if (porto) {
        const unavailable = availability(item.category);
        check(!unavailable,item.name+' · '+unavailable,409);
        const options = choicesFor(item);
        check(!options || options.values.includes(line.choice), 'Selecione '+(options?.label.toLowerCase() || '')+' para '+item.name+'.');
        if (options) item.name += ' · '+line.choice;
      }
      selected.set(id,{...item,quantity});
      total += item.price * quantity;
    }
    if (kawache && channel==='delivery') check(total-unit.fee>=2000,'Pedido mínimo de R$ 20,00 em produtos para delivery.');
    const preference = kawache ? clean(input.paymentPreference,20) : '';
    check(!preference || paymentMethods.has(preference),'Forma de pagamento inválida.');
    const key = token();
    const {lastInsertRowid:id} = await sql('INSERT INTO orders (token,unit,table_id,channel,customer,address,phone,notes,total,fee) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .run(key,unit.id,table?.id ?? null,channel,customer,address,phone,clean(input.notes,500),total,channel === 'delivery' ? unit.fee : 0);
    for (const item of selected.values()) await sql('INSERT INTO order_items (order_id,product,name,price,quantity,image) VALUES (?,?,?,?,?,?)')
      .run(id,item.id,item.name,item.price,item.quantity,item.image);
    (await sql("INSERT INTO events (order_id,status) VALUES (?,'received')").run(id));
    if (preference) await sql('UPDATE orders SET payment_preference=? WHERE id=?').run(preference,id);
    if (kawache && staffUnit && input.payment) await recordPayment(id,input.payment,total);
    return {...await publicOrder(await sql('SELECT * FROM orders WHERE id=?').get(id)),trackingToken:key};
  });
}
const staticFiles = {
  '/': ['index.html','text/html; charset=utf-8'], '/app.js':['app.js','text/javascript; charset=utf-8'],
  '/porto-menu.mjs':['porto-menu.mjs','text/javascript; charset=utf-8'],
  '/porto.css':['porto.css','text/css; charset=utf-8'],
  '/kawache.css':['kawache.css','text/css; charset=utf-8'],
  '/kawache-ops.js':['kawache-ops.js','text/javascript; charset=utf-8'],
  '/assets/kawache-logo.png':['assets/kawache-logo.png','image/png'],
  '/assets/kawache-hero.png':['assets/kawache-hero.png','image/png'],
  '/assets/porto-logo.png':['assets/porto-logo.png','image/png'],
  '/assets/porto-editorial.jpg':['assets/porto-editorial.jpg','image/jpeg'],
  '/style.css':['style.css','text/css; charset=utf-8'], '/assets/logo.png':['assets/logo.png','image/png'],
  '/assets/mascote-recortado.png':['assets/mascote-recortado.png','image/png'],
  '/assets/burger-editorial.jpg':['assets/burger-editorial.jpg','image/jpeg']
};
function respond(res, data, type = 'application/json; charset=utf-8', headers = {}) {
  res.writeHead(200, {'Content-Type':type,'Cache-Control':'no-store',...headers});
  res.end(type.startsWith('application/json') ? JSON.stringify(data) : data);
}
const cookieName = kawache ? 'kawache_session' : 'parada_session';
function sessionId(req) {
  return req.headers.cookie?.match(new RegExp('(?:^|; )'+cookieName+'=([A-Za-z0-9_-]+)'))?.[1];
}
const matches = (input,value) => {
  if (!value) return false;
  const expected = Buffer.from(value);
  return input.length === expected.length && timingSafeEqual(input,expected);
};
export async function handleRequest(req,res) {
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Frame-Options','DENY');
  try {
    const url = new URL(req.url,'http://localhost');
    const {pathname:path,searchParams:q} = url;
    const get = req.method === 'GET', post = req.method === 'POST';
    if (!get && req.headers.origin) {
      const expected = publicUrl ? new URL(publicUrl).host : req.headers.host;
      check(new URL(req.headers.origin).host === expected,'Origem inválida.',403);
    }
    if (kawache && get && ['/','/admin','/delivery'].includes(path)) {
      res.writeHead(302,{Location:'/unidades/kawache/'+({'/':'cardapio','/admin':'admin','/delivery':'delivery'}[path])+url.search});
      return res.end();
    }
    const isPage = /^\/(?:unidades(?:\/[a-z0-9-]+(?:\/(?:cardapio|delivery|admin))?)?|admin)\/?$/.test(path);
    if (get && (isPage || Object.hasOwn(staticFiles,path))) {
      const [file,type] = (kawache || porto) && (isPage || path === '/') ? [kawache?'kawache.html':'porto.html',staticFiles['/'][1]] : staticFiles[isPage ? '/' : path];
      return respond(res,readFileSync(join(root,'public',file)),type);
    }
    if (get && path === '/api/units') return respond(res,{units:await units()});
    if (get && /^\/api\/item-image\/[a-f0-9]{64}$/.test(path)) {
      const photo = (await sql('SELECT mime,image FROM product_images WHERE id=?').get(path.split('/').at(-1)));
      check(photo,'Foto não encontrada.',404);
      return respond(res,Buffer.from(photo.image),photo.mime,{'Cache-Control':'public, max-age=31536000, immutable'});
    }
    if (get && path === '/api/banner') {
      const unit = await unitBySlug(q.get('slug') || '');
      const id = q.has('id') ? integer(q.get('id'),1,Number.MAX_SAFE_INTEGER) : null;
      const banner = unit && (id ? (await sql('SELECT mime,image FROM unit_banners WHERE unit=? AND id=?').get(unit.id,id)) :
        (await sql('SELECT mime,image FROM unit_banners WHERE unit=? ORDER BY id LIMIT 1').get(unit.id)));
      check(banner,'Banner não encontrado.',404);
      return respond(res,Buffer.from(banner.image),banner.mime);
    }
    if (get && path === '/api/menu') {
      const table = q.has('mesa') ? await tableByToken(q.get('mesa')) : null;
      check(!q.has('mesa') || table,'QR Code de mesa indisponível.',404);
      if (table && q.has('slug')) check((await unitBySlug(q.get('slug')))?.id===table.unit,'Esta mesa pertence a outra unidade.',404);
      const unit = table ? await sql('SELECT * FROM units WHERE id=?').get(table.unit) : q.has('slug') ? await unitBySlug(q.get('slug')) :
        q.has('unit') ? await sql('SELECT * FROM units WHERE id=?').get(Number(q.get('unit'))) : (await units())[0];
      check(unit,'Unidade não encontrada.',404);
      const channel = q.get('mode') === 'delivery' && !table ? 'delivery' : 'salon';
      const products = unit[channel] ? (await listings(unit.id)).filter(item => item[channel]) : [];
      if (porto) for (const item of products) item.unavailable = availability(item.category);
      const demo = !kawache && !porto && !!(await sql("SELECT value FROM settings WHERE name='demo'").get());
      return respond(res,{unit,table:table ? {label:table.label} : null,products,demo,banners:await bannersFor(unit.id)});
    }
    if (post && path === '/api/orders') return respond(res,await createOrder(await body(req),false));
    if (get && path === '/api/order-status') {
      const key = req.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{24})$/)?.[1];
      const order = key && (await sql('SELECT * FROM orders WHERE token=?').get(key));
      check(order,'Pedido não encontrado.',404);
      if (hosted || q.get('format')==='json') return respond(res,await publicOrder(order));
      return await streamOrder(res,order);
    }
    if (get && path === '/api/session-info') return respond(res,{demoAccess});
    if (post && path === '/api/logout') {
      await sql('DELETE FROM staff_sessions WHERE id=?').run(sessionId(req) || '');
      return respond(res,{ok:true},undefined,{'Set-Cookie':cookieName+'=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0'});
    }
    if (post && path === '/api/login') {
      const input = await body(req);
      const slug = clean(input.slug,100);
      const unit = slug ? await unitBySlug(slug) : null;
      const received = Buffer.from(clean(input.password,256));
      const demo = demoAccess && input.demo === true;
      const address = hosted ? String(req.headers['x-vercel-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0] :
        req.socket?.remoteAddress || 'local';
      const now = Date.now();
      const limit = await sql('SELECT count FROM staff_login_limits WHERE address=? AND until>?').get(address,now);
      check(demo || (limit?.count || 0)<10,'Muitas tentativas. Aguarde um minuto.',429);
      if ((slug && !unit) || !(demo || matches(received,slug ? credentials.get(slug) : managerPassword))) {
        await sql(`INSERT INTO staff_login_limits VALUES (?,1,?) ON CONFLICT(address) DO UPDATE SET
          count=CASE WHEN until<=? THEN 1 ELSE count+1 END,
          until=CASE WHEN until<=? THEN excluded.until ELSE until END`).run(address,now+60000,now,now);
        check(false,'Acesso inválido para este painel.',401);
      }
      const key = token();
      await transaction(async () => {
        await sql('DELETE FROM staff_sessions WHERE expires<=? OR id=?').run(now,sessionId(req) || '');
        await sql('INSERT INTO staff_sessions VALUES (?,?,?)').run(key,unit?.id ?? null,now+8*3600000);
        await sql('DELETE FROM staff_login_limits WHERE until<=?').run(now);
      });
      const secure = hosted || publicUrl?.startsWith('https:') ? '; Secure' : '';
      return respond(res,{ok:true},undefined,{'Set-Cookie':cookieName+'='+key+'; HttpOnly; SameSite=Lax; Path=/; Max-Age=28800'+secure});
    }
    check(path.startsWith('/api/staff'), 'Página não encontrada.',404);
    const session = await sql('SELECT unit,expires FROM staff_sessions WHERE id=?').get(sessionId(req) || '');
    check(session?.expires>Date.now(),'Entre para acessar o painel.',401);
    const manager = session.unit === null;
    const unit = q.has('slug') ? await unitBySlug(q.get('slug')) : session.unit ? await sql('SELECT * FROM units WHERE id=?').get(session.unit) : null;
    if (q.has('slug')) check(unit,'Unidade não encontrada.',404);
    check(manager || unit?.id===session.unit,'Entre com o acesso desta unidade.',403);
    if (get && path === '/api/staff') {
      if (!unit) return respond(res,{units:await units(),manager});
      const tables = (await sql('SELECT * FROM tables WHERE unit=? ORDER BY label').all(unit.id));
      const rows = await sql(`SELECT o.id,o.table_id,o.channel,o.customer,o.address,o.phone,o.notes,o.total,o.fee,o.status,o.created,t.label AS table_label
        ${kawache?',o.payment_preference':''}
        FROM orders o LEFT JOIN tables t ON t.id=o.table_id WHERE o.unit=? ORDER BY o.id DESC`).all(unit.id);
      const items = await sql(`SELECT i.order_id,i.name,i.price,i.quantity,i.image FROM order_items i
        JOIN orders o ON o.id=i.order_id WHERE o.unit=? ORDER BY i.product`).all(unit.id);
      const byOrder = Map.groupBy(items,item=>item.order_id);
      const orders = rows.map(order=>({...order,items:byOrder.get(order.id)||[]}));
      const stats = (await sql("SELECT i.product, MAX(i.name) AS name,SUM(i.quantity) AS quantity,SUM(i.quantity*i.price) AS value FROM order_items i JOIN orders o ON o.id=i.order_id WHERE o.unit=? GROUP BY i.product ORDER BY quantity DESC").all(unit.id));
      const products = await listings(unit.id);
      if (porto) for (const item of products) item.unavailable = availability(item.category);
      const finance = kawache ? {
        receipts:await sql('SELECT r.* FROM kawache_receipts r JOIN orders o ON o.id=r.order_id WHERE o.unit=? ORDER BY r.created DESC').all(unit.id),
        expenses:await sql('SELECT * FROM kawache_expenses WHERE unit=? ORDER BY id DESC').all(unit.id)
      } : {};
      return respond(res,{unit,tables,orders,stats,products,catalog:products,manager,banners:await bannersFor(unit.id),...finance});
    }
    if (post && path === '/api/staff/unit') {
      const input = await body(req);
      const name = required(input.name,'o nome da unidade',80);
      const values = [name,clean(input.address,240),clean(input.hours,120),Number(input.salon === true),
        Number(input.delivery === true),integer(input.fee,0,100000),link(input.ifood,true)];
      check(input.salon || input.delivery,'Selecione pelo menos um canal.');
      if (unit) (await sql('UPDATE units SET name=?,address=?,hours=?,salon=?,delivery=?,fee=?,ifood=? WHERE id=?').run(...values,unit.id));
      else {
        const slug = slugify(name);
        check(slug,'Informe um nome com letras ou números.');
        (await sql('INSERT INTO units (slug,name,address,hours,salon,delivery,fee,ifood) VALUES (?,?,?,?,?,?,?,?)').run(slug,...values));
      }
      return respond(res,{ok:true});
    }
    check(unit,'Selecione a unidade.',400);
    if (post && path === '/api/staff/banner') {
      const input = await body(req,2900000);
      if (input.remove===true) {
        const id = integer(input.id,1,Number.MAX_SAFE_INTEGER);
        check((await sql('DELETE FROM unit_banners WHERE unit=? AND id=?').run(unit.id,id)).changes,'Banner não encontrado nesta unidade.',404);
      } else {
        const {mime,bytes} = uploadedImage(input.image);
        await sql('INSERT INTO unit_banners (unit,mime,image,alt) VALUES (?,?,?,?)')
          .run(unit.id,mime,bytes,required(input.alt,'a descrição da promoção',220));
      }
      return respond(res,{ok:true});
    }
    if (get && path === '/api/staff/qr') {
      const table = (await sql('SELECT * FROM tables WHERE id=? AND unit=? AND active=1').get(Number(q.get('id')),unit.id));
      check(table,'Mesa indisponível.',404);
      const base = publicUrl || (hosted ? 'https://' : 'http://') + req.headers.host;
      const target = new URL('/unidades/'+unit.slug+'/cardapio',base);
      target.searchParams.set('mesa',table.token);
      return respond(res,await QRCode.toString(target.href,{type:'svg',margin:4}),'image/svg+xml');
    }
    if (post && path === '/api/staff/order') return respond(res,await createOrder(await body(req),unit.id));
    if (kawache && post && path === '/api/staff/payment') {
      const input = await body(req);
      await transaction(async () => {
        const order = await sql('SELECT id,total,status FROM orders WHERE id=? AND unit=?').get(integer(input.id,1,1e9),unit.id);
        check(order && order.status!=='cancelled','Pedido indisponível.',404);
        await recordPayment(order.id,input.method,order.total);
      });
      return respond(res,{ok:true});
    }
    if (kawache && post && path === '/api/staff/expense') {
      const input = await body(req);
      await sql('INSERT INTO kawache_expenses (unit,description,amount) VALUES (?,?,?)')
        .run(unit.id,required(input.description,'a descrição',160),integer(input.amount,1,100000000));
      return respond(res,{ok:true});
    }
    if (post && path === '/api/staff/status') {
      const input = await body(req);
      const id = integer(input.id,1,1e9);
      await transaction(async () => {
        const order = (await sql('SELECT status,channel FROM orders WHERE id=? AND unit=?').get(id,unit.id));
        check(order,'Pedido não encontrado.',404);
        const flow = kawache && order.channel==='delivery' ? deliverySteps : steps;
        const index = flow.indexOf(order.status);
        const cancelling = kawache && input.status==='cancelled' && index>=0 && order.status!=='delivered';
        if (cancelling) check(!(await sql('SELECT order_id FROM kawache_receipts WHERE order_id=?').get(id)), 'Pedido com pagamento registrado. Confira o recebimento antes de cancelar.',409);
        const next = cancelling ? 'cancelled' : index>=0 ? flow[index+1] : undefined;
        check(next && next === input.status,'O pedido já mudou de etapa.',409);
        (await sql('UPDATE orders SET status=? WHERE id=?').run(next,id));
        (await sql('INSERT INTO events (order_id,status) VALUES (?,?)').run(id,next));
      });
      if (!hosted) await publishOrder(id);
      return respond(res,{ok:true});
    }
    if (post && path === '/api/staff/table') {
      const input = await body(req);
      check(unit.salon,'Atendimento no salão indisponível.');
      const label = required(input.label,'o número ou nome da mesa',35);
      await sql('INSERT INTO tables (unit,label,token,active) VALUES (?,?,?,?) ON CONFLICT(unit,label) DO UPDATE SET active=excluded.active')
        .run(unit.id,label,token(),Number(input.active !== false));
      return respond(res,{ok:true});
    }
    if (post && path === '/api/staff/product') {
      const input = await body(req,2900000);
      await transaction(async () => {
        let id = input.id ? integer(input.id,1,1e9) : null;
        const previous = id ? (await listings(unit.id)).find(item=>item.id===id) : null;
        if (id) check(previous,'Produto não encontrado nesta unidade.',404);
        let image = previous?.image || '';
        if (input.photo) {
          const {mime,bytes} = uploadedImage(input.photo);
          const hash = createHash('sha256').update(bytes).digest('hex');
          (await sql('INSERT OR IGNORE INTO product_images VALUES (?,?,?)').run(hash,mime,bytes));
          image = '/api/item-image/'+hash;
        } else if (input.removePhoto===true) image = '';
        else if (input.image!==undefined) image = link(input.image);
        const values = [required(input.name,'o nome do item',90),required(input.category,'a categoria',60),clean(input.description,350),image];
        if (!id) id = (await sql('INSERT INTO products (name,category,description,image) VALUES (?,?,?,?)').run(...values)).lastInsertRowid;
        await sql(`INSERT INTO listings (unit,product,price,salon,delivery,name,category,description,image) VALUES (?,?,?,?,?,?,?,?,?)
          ON CONFLICT(unit,product) DO UPDATE SET price=excluded.price,salon=excluded.salon,delivery=excluded.delivery,
          name=excluded.name,category=excluded.category,description=excluded.description,image=excluded.image`)
          .run(unit.id,id,integer(input.price,1,1000000),Number(input.salon === true),Number(input.delivery === true),...values);
      });
      return respond(res,{ok:true});
    }
    check(false,'Página não encontrada.',404);
  } catch (error) {
    const constraint = error.errcode === 2067 || error.errcode === 1555;
    const status = error.status || (constraint ? 409 : 500);
    if (status === 500) console.error(error);
    res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
    res.end(JSON.stringify({error:status === 500 ? 'Falha interna. Tente novamente.' : constraint ? 'Já existe um cadastro com esse nome.' : error.message}));
  }
}

if (process.argv[1] && root && fileURLToPath(import.meta.url) === process.argv[1]) {
  const port = Number(kawache ? config('PORT') || 3200 : porto ? process.env.PORTO_PORT || 3100 : process.env.PORT || 3000);
  createServer(handleRequest).listen(port,host,() => console.log((kawache ? 'Kawache Hamburgueria' : porto ? 'Boteco Porto Ferreiro' : 'Parada Obrigatória') + ' • http://' + host + ':' + port));
}

