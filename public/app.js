import config from '/config.js';

const byId = (id) => document.getElementById(id);
const client = config.url && config.key ? window.supabase.createClient(config.url, config.key) : null;
let role;
let records = [];
let sessionGeneration = 0;
const accessStatus = byId('accessStatus');
const adminStatus = byId('adminStatus');
const content = byId('adminContent');
const uploadStatus = byId('uploadStatus');
const labels = ['Año', 'Pedido', 'Cliente', 'Segmento', 'Región', 'Estado', 'Categoría',
  'Subcategoría', 'Producto', 'Ventas', 'Cantidad', 'Descuento', 'Utilidad', 'Fecha del pedido'];
const headers = ['Order Date','Order ID','Customer ID','Segment','Region','State','Category',
  'Sub-Category','Product Name','Sales','Quantity','Discount','Profit'];

async function rpc(name, args) {
  const { data, error } = await client.rpc('dashboard_' + name, args);
  if (error) throw error;
  return data;
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(text, handler, status = adminStatus) {
  const button = element('button', text);
  button.type = 'button';
  button.onclick = () => run(button, status, handler);
  return button;
}

async function run(button, status, task) {
  button.disabled = true;
  status.textContent = '';
  try {
    await task();
  } catch (error) {
    status.textContent = error.message || 'La operación no se completó.';
  } finally {
    button.disabled = false;
  }
}

function form(fields, submit, label = 'Guardar') {
  const node = element('form');
  const grid = element('div');
  grid.className = 'admin-fields';
  for (const field of fields) {
    const wrapper = element('label', field.label);
    const input = field.options ? element('select') : element('input');
    input.name = field.name;
    if (field.options) {
      for (const [value, text] of field.options) {
        const option = element('option', text);
        option.value = value;
        input.append(option);
      }
    } else {
      input.type = field.type || 'text';
      if (field.step) input.step = field.step;
      if (field.maxLength) input.maxLength = field.maxLength;
      input.readOnly = Boolean(field.readOnly);
    }
    input.required = !field.optional;
    input.value = field.value ?? '';
    wrapper.append(input);
    grid.append(wrapper);
  }
  const button = element('button', label);
  node.append(grid, button);
  node.onsubmit = (event) => {
    event.preventDefault();
    run(button, adminStatus, () => submit(Object.fromEntries(new FormData(node))));
  };
  return node;
}

async function readRows(archived = false) {
  const results = [];
  let after_id = 0;
  for (;;) {
    const page = await rpc('rows', { after_id, show_archived: archived });
    results.push(...page);
    if (page.length < 500) return results;
    after_id = page.at(-1).id;
  }
}

async function refresh() {
  const generation = sessionGeneration;
  const rows = await readRows();
  if (generation !== sessionGeneration) return;
  records = rows;
  raw = rows.map((row) => row.data);
  valid = raw.filter((row) => row.slice(9, 13).every(Number.isFinite));
  rebuildFilters();
  render();
  updateNarrative();
}

function showLogin(message = '') {
  sessionGeneration++;
  role = null;
  records = [];
  raw = [];
  valid = [];
  current = [];
  byId('app').hidden = true;
  byId('access').hidden = false;
  byId('login').hidden = false;
  byId('password').hidden = true;
  content.replaceChildren();
  rebuildFilters();
  render();
  updateNarrative();
  accessStatus.textContent = message;
}

async function openDashboard() {
  const generation = ++sessionGeneration;
  const permission = await rpc('role');
  if (generation !== sessionGeneration) return;
  role = permission;
  if (!role) {
    await client.auth.signOut();
    showLogin('Esta cuenta no tiene acceso activo al dashboard.');
    return;
  }
  const canEdit = role === 'admin' || role === 'editor';
  byId('administration').hidden = !canEdit;
  byId('uploadPanel').hidden = !canEdit;
  byId('load').hidden = !canEdit;
  document.querySelectorAll('[data-admin]').forEach((node) => { node.hidden = role !== 'admin'; });
  await refresh();
  if (generation !== sessionGeneration) return;
  byId('access').hidden = true;
  byId('app').hidden = false;
}

function showPassword() {
  byId('app').hidden = true;
  byId('access').hidden = false;
  byId('login').hidden = true;
  byId('password').hidden = false;
  accessStatus.textContent = 'Define una contraseña de al menos 10 caracteres.';
}

function parseDate(value) {
  const input = String(value).trim();
  let year, month, day;
  if (/^\d{4}$/.test(input) && +input >= 1900 && +input <= 2200) return [+input, null];
  if (/^\d{4}[-/]\d{1,2}[-/]\d{1,2}$/.test(input)) {
    [year, month, day] = input.split(/[-/]/).map(Number);
  } else if (/^\d{1,2}[-/]\d{1,2}[-/]\d{4}$/.test(input)) {
    [day, month, year] = input.split(/[-/]/).map(Number);
    if (month > 12 && day <= 12) [day, month] = [month, day];
  } else if (/^\d{4,6}(\.\d+)?$/.test(input)) {
    const date = new Date(Date.UTC(1899, 11, 30) + Math.floor(Number(input)) * 86400000);
    year = date.getUTCFullYear();
    month = date.getUTCMonth() + 1;
    day = date.getUTCDate();
  }
  const date = new Date(Date.UTC(year, month - 1, day));
  if (year < 1900 || year > 2200 || date.getUTCFullYear() !== year ||
      date.getUTCMonth() + 1 !== month || date.getUTCDate() !== day) {
    throw Error('Fecha inválida. Usa AAAA-MM-DD.');
  }
  return [year, date.toISOString().slice(0, 10)];
}

function parseNumber(value, index) {
  const rawValue = String(value).trim();
  const percent = index === 11 && rawValue.endsWith('%');
  let text = percent ? rawValue.slice(0, -1).trim() : rawValue;
  if (text.includes(',') && text.includes('.')) {
    text = text.lastIndexOf(',') > text.lastIndexOf('.')
      ? text.replaceAll('.', '').replace(',', '.') : text.replaceAll(',', '');
  } else {
    text = text.replace(',', '.');
  }
  const valueNumber = Number(text) / (percent ? 100 : 1);
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text) || !Number.isFinite(valueNumber) ||
      (index === 10 && (!Number.isInteger(valueNumber) || valueNumber <= 0 || valueNumber > 2147483647)) ||
      (index === 11 && (valueNumber < 0 || valueNumber > 1)) ||
      ([9, 12].includes(index) && Math.abs(valueNumber) >= 1e15)) {
    throw Error(labels[index] + ': valor inválido.');
  }
  return valueNumber;
}

function validateText(value, index) {
  const text = String(value).trim();
  if (!text || text.length > (index === 8 ? 500 : 200)) throw Error(labels[index] + ': campo inválido.');
  return text;
}

function makeRows(input) {
  const heading = input.shift()?.map((value) => String(value ?? '').trim().toLowerCase()) || [];
  const positions = headers.map((name) => heading.indexOf(name.toLowerCase()));
  if (positions.includes(-1)) throw Error('Faltan columnas: ' + headers.filter((_, i) => positions[i] < 0).join(', '));
  const rows = [];
  const errors = [];
  const orderHeaders = new Map();
  for (const [index, cells] of input.entries()) {
    if (!cells.some((value) => String(value ?? '').trim())) continue;
    try {
      const values = positions.map((position) => cells[position] ?? '');
      const [year, date] = parseDate(values[0]);
      const row = [year, ...values.slice(1, 9).map((value, i) => validateText(value, i + 1)),
        ...values.slice(9).map((value, i) => parseNumber(value, i + 9)), date];
      const header = JSON.stringify([year, date, ...row.slice(2, 6)]);
      if (orderHeaders.has(row[1]) && orderHeaders.get(row[1]) !== header) {
        throw Error('El pedido tiene datos generales distintos en el archivo.');
      }
      orderHeaders.set(row[1], header);
      rows.push(row);
    } catch (error) {
      errors.push(`Fila ${index + 2}. ${error.message}`);
    }
  }
  return { rows, errors };
}

async function previewFile(file) {
  if (file.size > 25_000_000) throw Error('El archivo supera 25 MB.');
  let input;
  if (/\.xlsx$/i.test(file.name)) input = await xlsxRows(await file.arrayBuffer());
  else if (/\.csv$/i.test(file.name)) input = csvRows(await file.text());
  else throw Error('Selecciona un archivo XLSX o CSV.');
  const { rows, errors } = makeRows(input);
  content.replaceChildren(element('h3', 'Vista previa de importación'));
  if (errors.length) {
    const list = element('ul');
    errors.slice(0, 30).forEach((error) => list.append(element('li', error)));
    content.append(element('p', `${errors.length} filas con errores. Corrige el archivo y vuelve a cargarlo.`), list);
    return;
  }
  if (!rows.length || rows.length > 15000) throw Error('La carga debe contener entre 1 y 15.000 líneas.');
  const codes = [...new Set(rows.map((row) => row[1]))];
  const existing = new Set();
  for (let i = 0; i < codes.length; i += 500) {
    const matches = await rpc('existing', { codes: codes.slice(i, i + 500) });
    matches.forEach((code) => existing.add(code));
  }
  const batch_id = crypto.randomUUID();
  const newLineCount = rows.filter((row) => !existing.has(row[1])).length;
  const preview = element('ul');
  rows.slice(0, 12).forEach((row) => preview.append(element('li',
    `${row[1]} · ${row[8]} · ${row[9]} u.m. · ${existing.has(row[1]) ? 'Revisión' : 'Nuevo'}`)));
  content.append(element('p', `${file.name} · ${newLineCount} líneas de pedidos nuevos · ${existing.size} pedidos existentes para revisión.`),
    preview, action('Confirmar carga', async () => {
      const result = await rpc('import', { batch_id, filename: file.name.slice(0, 255), row_data: rows });
      content.replaceChildren();
      uploadStatus.textContent = `${result.lines} líneas guardadas y ${result.pending} pedidos pendientes de revisión.`;
      await refresh();
    }), action('Cancelar', () => content.replaceChildren()));
}

function editLine(record) {
  const data = record ? [...record.data, record.order_date] : [];
  const indexes = [1, 2, 3, 4, 5, 13, 0, 6, 7, 8, 9, 10, 11, 12];
  const fields = indexes.map((index) => ({
    name: String(index), label: labels[index], value: data[index], optional: index === 13 || index === 0,
    type: index === 13 ? 'date' : 'text', maxLength: index === 8 ? 500 : 200,
    readOnly: Boolean(record && (index <= 5 || index === 13)),
  }));
  content.replaceChildren(element('h3', record ? 'Editar línea' : 'Registrar línea'), form(fields, async (values) => {
    const [year, date] = parseDate(values[13] || values[0]);
    const row = [year];
    for (let index = 1; index < 9; index++) row.push(validateText(values[index], index));
    for (let index = 9; index < 13; index++) row.push(parseNumber(values[index], index));
    row.push(date);
    await rpc('save_line', { row_data: row, line_id: record?.id ?? null, expected_version: record?.line_version ?? null });
    adminStatus.textContent = 'Línea guardada.';
    content.replaceChildren();
    await refresh();
  }));
}

function editOrder(record) {
  const data = [...record.data, record.order_date];
  const fields = [2, 3, 4, 5, 13, 0].map((index) => ({
    name: String(index), label: labels[index], value: data[index],
    optional: index === 13 || index === 0, type: index === 13 ? 'date' : 'text', maxLength: 200,
  }));
  content.replaceChildren(element('h3', 'Editar pedido ' + data[1]), form(fields, async (values) => {
    const [year, date] = parseDate(values[13] || values[0]);
    data[0] = year;
    data[13] = date;
    for (let index = 2; index <= 5; index++) data[index] = validateText(values[index], index);
    await rpc('edit_order', { order_code: data[1], expected_version: record.order_version, row_data: data });
    adminStatus.textContent = 'Pedido actualizado.';
    await refresh();
    await showOrders();
  }));
}

async function archive(record, wholeOrder, archived) {
  const name = wholeOrder ? record.data[1] : record.data[8];
  if (!confirm(`${archived ? 'Archivar' : 'Restaurar'} ${name}?`)) return;
  await rpc('archive', {
    order_code: record.data[1], line_id: wholeOrder ? null : record.id,
    expected_version: wholeOrder ? record.order_version : record.line_version, archive_value: archived,
  });
  await refresh();
  await showOrders();
  adminStatus.textContent = archived ? 'Registro archivado.' : 'Registro restaurado.';
}

async function showOrders() {
  const rows = role === 'admin' ? await readRows(true) : records;
  const search = element('input');
  search.placeholder = 'Buscar por pedido, cliente o producto';
  search.setAttribute('aria-label', search.placeholder);
  const list = element('div');
  const show = () => {
    const groups = new Map();
    const query = search.value.trim().toLowerCase();
    for (const record of rows) {
      if (![record.data[1], record.data[2], record.data[8]].some((value) => value.toLowerCase().includes(query))) continue;
      if (!groups.has(record.data[1])) groups.set(record.data[1], []);
      groups.get(record.data[1]).push(record);
    }
    list.replaceChildren(element('p', `${groups.size} pedidos · hasta 40 visibles`));
    for (const [code, lines] of [...groups].slice(0, 40)) {
      const first = lines[0];
      const group = element('details');
      group.append(element('summary', `${code} · ${first.order_date || first.data[0]}${first.order_archived ? ' · archivado' : ''}`));
      if (!first.order_archived) group.append(action('Editar pedido', () => editOrder(first)));
      if (role === 'admin') group.append(action(first.order_archived ? 'Restaurar pedido' : 'Archivar pedido',
        () => archive(first, true, !first.order_archived)));
      const items = element('ul');
      for (const record of lines) {
        const line = element('li', `${record.data[8]} · ${record.data[9] ?? 'Importe faltante'}${record.line_archived ? ' · archivada' : ''}`);
        if (!first.order_archived && !record.line_archived) line.append(action('Editar línea', () => editLine(record)));
        if (!first.order_archived && role === 'admin') line.append(action(record.line_archived ? 'Restaurar línea' : 'Archivar línea',
          () => archive(record, false, !record.line_archived)));
        items.append(line);
      }
      group.append(items);
      list.append(group);
    }
  };
  search.oninput = show;
  content.replaceChildren(element('h3', 'Pedidos y líneas'), search, list);
  show();
}

async function showReviews() {
  const pending = await rpc('reviews');
  content.replaceChildren(element('h3', 'Pedidos pendientes de revisión'));
  if (!pending.length) content.append(element('p', 'No hay pedidos pendientes.'));
  for (const review of pending) {
    const block = element('details');
    block.append(element('summary', `${review.order_code} · ${review.rows.length} líneas · ${review.filename}`));
    const list = element('ul');
    review.rows.forEach((row) => list.append(element('li',
      `${row[8]} · Venta ${row[9]} · Cantidad ${row[10]} · Descuento ${row[11]} · Utilidad ${row[12]}`)));
    const existing = element('ul');
    records.filter((record) => record.data[1] === review.order_code).forEach(({ data: row }) => existing.append(element('li',
      `${row[8]} · Venta ${row[9]} · Cantidad ${row[10]} · Descuento ${row[11]} · Utilidad ${row[12]}`)));
    async function resolve(add_lines) {
      if (!confirm(add_lines ? '¿Confirmas que estas líneas son adicionales y no duplicadas?' : '¿Descartar este pedido de la carga?')) return;
      await rpc('review', { batch_id: review.import_id, code: review.order_code, add_lines });
      await refresh();
      await showReviews();
    }
    block.append(element('h4', 'Líneas activas en Supabase'), existing, element('h4', 'Líneas del archivo'), list,
      action('Añadir líneas', () => resolve(true)), action('Descartar', () => resolve(false)));
    content.append(block);
  }
}

async function showMembers() {
  const members = await rpc('members');
  const roles = [['admin', 'Administrador'], ['editor', 'Editor'], ['viewer', 'Consulta']];
  const fields = [
    { name: 'email', label: 'Correo', type: 'email' },
    { name: 'role', label: 'Perfil', options: roles, value: 'viewer' },
  ];
  content.replaceChildren(element('h3', `Usuarios · ${members.filter((member) => member.active).length} de 10 activos`),
    form(fields, async ({ email, role }) => {
      await rpc('member', { email_value: email, role_value: role, active_value: true });
      await showMembers();
    }, 'Guardar acceso'));
  const list = element('ul');
  for (const member of members) {
    const item = element('li', `${member.email} · ${roles.find(([value]) => value === member.role)[1]} · ${member.active ? 'Activo' : 'Inactivo'}`);
    item.append(action(member.active ? 'Desactivar' : 'Activar', async () => {
      await rpc('member', { email_value: member.email, role_value: member.role, active_value: !member.active });
      await showMembers();
    }));
    if (member.active) item.append(action('Generar enlace de invitación', async () => {
      const { data: { session } } = await client.auth.getSession();
      const response = await fetch(config.url + '/functions/v1/dashboard-invite', {
        method: 'POST',
        headers: { apikey: config.key, Authorization: 'Bearer ' + session.access_token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: member.email }),
      });
      const data = await response.json();
      if (!response.ok) throw Error(data.error || 'No se generó la invitación.');
      const field = element('input');
      field.readOnly = true;
      field.value = data.link;
      field.setAttribute('aria-label', 'Enlace privado de invitación');
      item.append(field);
      field.select();
      adminStatus.textContent = 'Comparte este enlace privado con la persona invitada.';
    }));
    list.append(item);
  }
  content.append(list);
}

const catalogs = {
  customers: ['Clientes', [['code','Identificador'],['segment','Segmento']]],
  segments: ['Segmentos', [['name','Nombre']]],
  regions: ['Regiones', [['name','Nombre']]],
  locations: ['Ubicaciones', [['region','Región'],['state','Estado']]],
  categories: ['Categorías', [['name','Nombre']]],
  subcategories: ['Subcategorías', [['category','Categoría'],['name','Nombre']]],
  products: ['Productos', [['subcategory_id','Subcategoría'],['name','Nombre']]],
};
async function getCatalog(kind) {
  const results = [];
  for (let page_start = 0; ; page_start += 500) {
    const page = await rpc('catalogs', { kind, page_start });
    results.push(...page);
    if (page.length < 500) return results;
  }
}

async function showCatalog(kind = 'customers') {
  const [label, columns] = catalogs[kind];
  const refs = { segment: 'segments', region: 'regions', category: 'categories', subcategory_id: 'subcategories' };
  const parentOptions = {};
  for (const [key] of columns) {
    if (!refs[key]) continue;
    const values = await getCatalog(refs[key]);
    parentOptions[key] = [['', 'Selecciona'], ...values.map((value) => [value.id ?? value.name,
      value.category ? `${value.category} · ${value.name}` : value.name])];
  }
  const entries = await getCatalog(kind);
  const selector = element('select');
  selector.setAttribute('aria-label', 'Catálogo');
  for (const [key, [name]] of Object.entries(catalogs)) {
    const option = element('option', name);
    option.value = key;
    selector.append(option);
  }
  selector.value = kind;
  selector.onchange = () => run(selector, adminStatus, () => showCatalog(selector.value));
  const editor = element('div');
  function edit(previous) {
    editor.replaceChildren(form(columns.map(([key, name]) => ({
      name: key, label: name, options: parentOptions[key], value: previous?.[key], maxLength: kind === 'products' ? 500 : 200,
    })), async (entry) => {
      for (const key of Object.keys(entry)) entry[key] = entry[key].trim();
      await rpc('save_catalog', { kind, previous, entry });
      await refresh();
      await showCatalog(kind);
      adminStatus.textContent = 'Catálogo actualizado.';
    }));
  }
  const search = element('input');
  search.placeholder = 'Buscar en ' + label.toLowerCase();
  search.setAttribute('aria-label', search.placeholder);
  const list = element('ul');
  function display() {
    list.replaceChildren();
    const matching = entries.filter((entry) => columns.some(([key]) =>
      String(entry[key]).toLowerCase().includes(search.value.trim().toLowerCase())));
    for (const entry of matching.slice(0, 60)) {
      const item = element('li', columns.map(([key]) =>
        parentOptions[key]?.find(([value]) => value === entry[key])?.[1] ?? entry[key]).join(' · '));
      item.append(action('Editar', () => edit(entry)));
      list.append(item);
    }
  }
  search.oninput = display;
  content.replaceChildren(element('h3', 'Catálogos'), selector, action('Agregar', () => edit(null)), editor, search, list);
  display();
}

async function showAudit(beforeId = null) {
  const entries = await rpc('audit', { before_id: beforeId });
  if (beforeId === null) content.replaceChildren(element('h3', 'Historial de cambios'));
  for (const event of entries) {
    const item = element('details');
    const date = new Intl.DateTimeFormat('es-CO', { dateStyle: 'short', timeStyle: 'short' }).format(new Date(event.event_at));
    item.append(element('summary', `${date} · ${event.actor_email || 'Migración o servicio'} · ${event.entity} · ${event.operation}`));
    item.append(element('pre', JSON.stringify({ anterior: event.before_value, posterior: event.after_value }, null, 2)));
    content.append(item);
  }
  if (entries.length === 100) {
    const more = action('Ver cambios anteriores', async () => {
      await showAudit(entries.at(-1).id);
      more.remove();
    });
    content.append(more);
  }
}

byId('print').onclick = () => window.print();
for (const [id, handler] of Object.entries({
  newLine: () => editLine(null), showOrders, showReviews, showMembers, showCatalog: () => showCatalog(), showAudit,
})) {
  const button = byId(id);
  button.onclick = () => run(button, adminStatus, handler);
}
byId('load').onclick = () => byId('file').click();
byId('file').onchange = async (event) => {
  const file = event.target.files[0];
  if (file) await run(byId('load'), uploadStatus, () => previewFile(file));
  event.target.value = '';
};

async function initialize() {
  if (!client) {
    showLogin('La conexión con Supabase aún no está configurada.');
    return;
  }
  byId('logout').onclick = () => run(byId('logout'), adminStatus, async () => {
    const { error } = await client.auth.signOut();
    if (error) throw error;
    showLogin();
  });
  byId('login').onsubmit = (event) => {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.target));
    run(event.submitter, accessStatus, async () => {
      const { error } = await client.auth.signInWithPassword(values);
      if (error) throw Error('Revisa tu correo y contraseña.');
      event.target.reset();
      await openDashboard();
    });
  };
  byId('recover').onclick = () => run(byId('recover'), accessStatus, async () => {
    const email = byId('login').elements.email;
    if (!email.reportValidity()) return;
    const { error } = await client.auth.resetPasswordForEmail(email.value, { redirectTo: location.origin });
    if (error) throw error;
    accessStatus.textContent = 'Si el correo tiene acceso, recibirá instrucciones de recuperación.';
  });
  byId('password').onsubmit = (event) => {
    event.preventDefault();
    const password = new FormData(event.target).get('password');
    run(event.submitter, accessStatus, async () => {
      const { error } = await client.auth.updateUser({ password });
      if (error) throw error;
      event.target.reset();
      await openDashboard();
    });
  };
  const params = new URLSearchParams(location.search);
  const fragment = new URLSearchParams(location.hash.slice(1));
  const type = params.get('type') || fragment.get('type');
  const token_hash = params.get('token_hash');
  if (token_hash && ['invite', 'recovery'].includes(type)) {
    history.replaceState(null, '', '/');
    const { error } = await client.auth.verifyOtp({ token_hash, type });
    if (error) throw error;
    showPassword();
    return;
  }
  const { data: { session }, error } = await client.auth.getSession();
  if (error) throw error;
  if (session && ['invite', 'recovery'].includes(type)) {
    showPassword();
  } else if (session) {
    await openDashboard();
  }
  client.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') showLogin();
  });
}

initialize().catch((error) => showLogin(error.message));
