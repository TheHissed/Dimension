{
const $ = (id) => document.getElementById(id), TOP = 10;
const usd = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD'}), short = new Intl.NumberFormat('en-US', {style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 1});
const fmt = (o) => { const f = new Intl.DateTimeFormat('en-US', {timeZone: 'UTC', ...o}); return (d) => f.format(new Date((d.length === 7 ? d + '-01' : d) + 'T00:00:00Z')); };
const longMonth = fmt({month: 'long', year: 'numeric'}), midMonth = fmt({month: 'short', year: 'numeric'}), day = fmt({month: 'short', day: 'numeric'}), fullDay = fmt({month: 'short', day: 'numeric', year: 'numeric'});
const tickMonth = (m) => fmt({month: 'short'})(m) + " '" + m.slice(2, 4), pct = (x) => (x * 100).toFixed(1) + '%';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

let db = null, statements = null, names = {}, icons = {}, namesReady = false, pending = [], tab = 'month', picked = null, asking = false, busy = false;
const opened = new Set();

/* ---- numbers ---- */
let data = {rows: [], months: [], total: null};
const shown = (n) => { const m = names[n] || n; return names[m] || m; };
function compute() {
  // A card payment stops counting once that card's own statement for the month is loaded: its purchases count instead.
  const covered = new Set((statements || []).filter((s) => s.kind === 'card').map((s) => s.issuer + '|' + s.month));
  const rows = (statements || []).flatMap((s) => s.rows.map((r) => {
    const paid = r.unlisted && covered.has(r.unlisted + '|' + r.date.slice(0, 7));
    return {...r, merchant: shown(r.merchant), from: r.merchant, type: paid ? 'transfer' : r.type, unlisted: paid ? '' : r.unlisted || ''};
  })).sort((a, b) => a.date < b.date ? 1 : a.date > b.date ? -1 : 0);
  const tally = (list) => {
    const t = {revenue: 0, expenses: 0, unlisted: 0, cards: new Set(), rows: list}, by = new Map();
    for (const r of list) {
      if (r.type === 'revenue') t.revenue += r.amount;
      if (r.type !== 'expense') continue;
      t.expenses += r.amount;
      if (r.unlisted) { t.unlisted += r.amount; t.cards.add(r.unlisted); continue; }
      const m = by.get(r.merchant) || {merchant: r.merchant, spent: 0, purchases: 0, rows: []};
      m.spent += r.amount; m.rows.push(r); if (r.amount > 0) m.purchases++; by.set(r.merchant, m);
    }
    for (const k of ['revenue', 'expenses', 'unlisted']) t[k] = cents(t[k]);
    t.net = cents(t.revenue - t.expenses);
    t.merchants = [...by.values()].map((m) => ({...m, spent: cents(m.spent)})).filter((m) => m.spent > 0).sort((a, b) => b.spent - a.spent);
    return t;
  };
  const keys = [...new Set(rows.map((r) => r.date.slice(0, 7)))].sort(), said = new Map();
  for (const r of rows) { const s = said.get(r.merchant) || new Set(); s.add(plain(r.from)).add(plain(r.description)); said.set(r.merchant, s); }
  data = {rows, months: keys.map((k) => ({month: k, ...tally(rows.filter((r) => r.date.startsWith(k)))})), total: tally(rows), words: new Map([...said].map(([k, s]) => [k, [...s]]))};
}

/* ---- views ---- */
const words = (n) => data.words?.get(n) || [], choice = (n) => choiceFor(n, icons, words(n)), known = (n) => logoOf(n, words(n)) || autoSymbol(n);
const withIcon = (e, name, small) => { const i = iconEl(name, choice(name), small, words(name)); if (i) e.prepend(i); return e; };
const BLANK = {revenue: 0, expenses: 0, net: 0, unlisted: 0, cards: new Set(), rows: [], merchants: []};
function merchants(box, t, scope) {
  if (!t.merchants.length) return box.replaceChildren(el('p', 's', data.months.length ? 'No expenses recorded.' : 'Your top 10 merchants will be listed here.'));
  box.replaceChildren(...t.merchants.slice(0, TOP).map((m) => {
    const item = el('div', 'item'), row = el('button', 'row'), track = el('span', 'track'), bar = el('i'), list = el('ul', 'lines'), key = scope + '|' + m.merchant;
    row.type = 'button'; bar.style.width = m.spent / t.merchants[0].spent * 100 + '%'; track.append(bar);
    row.append(withIcon(el('span', '', m.merchant), m.merchant), el('span', '', usd.format(m.spent)), track, el('span', 's', `${m.purchases} ${m.purchases === 1 ? 'purchase' : 'purchases'}`), el('span', 's', pct(m.spent / t.expenses)));
    const show = (on) => {
      row.setAttribute('aria-expanded', on); list.hidden = !on;
      list.replaceChildren(...(on ? m.rows : []).map((r) => { const li = el('li'); li.append(el('span', '', (scope === 'all' ? fullDay : day)(r.date)), el('span', '', usd.format(r.amount)), el('span', 's', r.description.replace(/^(POS|Ext) W\/D /, ''))); return li; }));
      if (on) { const li = el('li', 'has'), b = el('button', 'btn quiet', 'Change name or icon'); b.type = 'button'; b.onclick = () => chooseIcon(m.merchant); li.append(b); list.append(li); }
    };
    row.onclick = () => { const on = !opened.has(key); on ? opened.add(key) : opened.delete(key); show(on); };
    show(opened.has(key)); item.append(row, list); return item;
  }));
}
function unlisted(p, t) {
  p.hidden = !(t.unlisted > 0);
  p.textContent = `Expenses include ${usd.format(t.unlisted)} paid to ${[...t.cards].join(' and ')}. Add that card's statement for the same month to count its purchases instead.`;
}
function drawMonth() {
  const i = Math.max(0, data.months.findIndex((m) => m.month === picked)), at = data.months.some((m) => m.month === picked) ? i : data.months.length - 1, m = data.months[at] || BLANK, prev = data.months[at - 1];
  $('picker').disabled = !data.months.length;
  $('picker').replaceChildren(...(data.months.length ? [...data.months].reverse().map((x) => new Option(longMonth(x.month), x.month)) : [new Option('No months yet', '')])); $('picker').value = m.month || '';
  $('m-lead').textContent = m.merchants[0] ? `${m.merchants[0].merchant}, ${Math.round(m.merchants[0].spent / m.expenses * 100)}% of expenses` : 'none';
  for (const k of ['revenue', 'expenses', 'net']) $('m-' + k).textContent = usd.format(m[k]);
  for (const k of ['revenue', 'expenses']) {
    const p = $(`m-${k}-d`);
    if (!prev) { p.textContent = m.month ? 'First month on record' : 'No statements yet'; continue; }
    const c = cents(m[k] - prev[k]);
    p.replaceChildren(el('span', '', (c > 0 ? '+' : '') + usd.format(c)), ' vs ' + longMonth(prev.month));
  }
  unlisted($('m-unlisted'), m); merchants($('m-merchants'), m, m.month);
  $('m-rows').replaceChildren(...m.rows.map((r) => {
    const tr = el('tr'), kind = r.type === 'revenue' ? 'Revenue' : r.type === 'transfer' ? 'Transfer' : r.amount < 0 ? 'Credit' : 'Expense', tone = {Revenue: 'rev', Expense: 'exp'}[kind] || '';
    tr.append(el('td', 'd', day(r.date)), r.type === 'transfer' && !choice(r.merchant) && !known(r.merchant) ? el('td', '', r.merchant) : withIcon(el('td', '', r.merchant), r.merchant, true), el('td', 'd ' + tone, kind), el('td', 'n ' + tone, usd.format(r.amount))); return tr;
  }));
}
function drawAll() {
  const t = data.total || BLANK, ms = data.months;
  $('a-range').textContent = !ms.length ? 'no months yet' : ms.length === 1 ? longMonth(ms[0].month) : `${longMonth(ms[0].month)} to ${longMonth(ms.at(-1).month)}`;
  for (const k of ['revenue', 'expenses', 'net']) $('a-' + k).textContent = usd.format(t[k]);
  $('a-average').textContent = usd.format(t.expenses / (ms.length || 1));
  unlisted($('a-unlisted'), t); merchants($('a-merchants'), t, 'all');
  $('a-rows').replaceChildren(...[...ms].reverse().map((m) => { const tr = el('tr'); tr.append(el('td', 'd', midMonth(m.month)), ...[['revenue', ' rev'], ['expenses', ' exp'], ['net', '']].map(([k, c]) => el('td', 'n' + c, usd.format(m[k])))); return tr; }));
  drawChart();
}
function drawChart() {
  const box = $('chart'), ms = data.months, W = box.clientWidth, H = 260; if (!W) return;
  if (!ms.length) return box.replaceChildren(el('p', 's', 'A column for each month will appear here.'));
  const NS = 'http://www.w3.org/2000/svg', s = (tag, a, text) => { const e = document.createElementNS(NS, tag); for (const k in a) e.setAttribute(k, a[k]); if (text) e.textContent = text; return e; };
  const max = Math.max(1, ...ms.flatMap((m) => [m.revenue, m.expenses])), raw = max / 4, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 2.5, 5, 10].find((k) => k * p >= raw) * p, top = step * Math.ceil(max / step);
  const left = 50, right = W - 12, base = H - 26, y = (v) => base - Math.max(0, v) / top * (base - 10), slot = (right - left) / ms.length, w = Math.max(1, Math.min(28, slot * .35));
  const svg = s('svg', {width: W, height: H, role: 'img', 'aria-label': 'Columns comparing revenue and expenses for each month. The table below has the values.'}), tip = el('div', 'tip'); tip.hidden = true;
  for (let v = 0; v <= top + step / 2; v += step) svg.append(s('line', {x1: left, x2: W, y1: y(v), y2: y(v), style: 'stroke:var(--line)'}), s('text', {x: left - 8, y: y(v), dy: '.32em', 'text-anchor': 'end'}, short.format(v)));
  const every = Math.ceil(ms.length / Math.max(1, Math.floor((right - left) / 58)));
  ms.forEach((m, i) => {
    const mid = left + slot * (i + .5);
    if ((ms.length - 1 - i) % every === 0) svg.append(s('text', {x: mid, y: H - 6, 'text-anchor': 'middle'}, tickMonth(m.month)));
    ['revenue', 'expenses'].forEach((k, j) => { const h = base - y(m[k]), q = Math.min(4, w / 2, h); svg.append(s('path', {d: `M${j ? mid + 1 : mid - 1 - w},${base}v${-(h - q)}q0,${-q} ${q},${-q}h${w - 2 * q}q${q},0 ${q},${q}v${h - q}z`, style: `fill:var(--${j ? 'exp' : 'rev'})`})); });
  });
  ms.forEach((m, i) => {
    const hit = s('rect', {x: left + slot * i, y: 0, width: slot, height: H, fill: 'transparent'});
    hit.onpointerenter = hit.onpointerdown = () => {
      tip.replaceChildren(el('b', '', longMonth(m.month)), el('div', 'rev', 'Revenue ' + usd.format(m.revenue)), el('div', 'exp', 'Expenses ' + usd.format(m.expenses))); tip.hidden = false;
      tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, left + slot * (i + .5) - tip.offsetWidth / 2)) + 'px';
    };
    svg.append(hit);
  });
  svg.onpointerleave = (e) => { if (e.pointerType === 'mouse') tip.hidden = true; };
  box.replaceChildren(svg, tip);
}
let scope = 'month', chosen = null;
function drawCharts() {
  const ms = data.months, all = scope === 'all', m = ms.find((x) => x.month === picked) || ms.at(-1), t = (all ? data.total : m) || {revenue: 0, expenses: 0, unlisted: 0, cards: new Set(), merchants: []};
  $('c-month').setAttribute('aria-pressed', !all); $('c-all').setAttribute('aria-pressed', all);
  $('c-picker').hidden = all; $('c-picker').disabled = !ms.length;
  $('c-picker').replaceChildren(...(ms.length ? [...ms].reverse().map((x) => new Option(longMonth(x.month), x.month)) : [new Option('No months yet', '')])); $('c-picker').value = m?.month || '';
  // The eight biggest merchants of all time keep one color in every period. The rest are gray.
  const color = new Map((data.total?.merchants || []).slice(0, 8).map((x, i) => [x.merchant, `var(--c${i + 1})`]));
  const slices = t.merchants.map((x) => ({name: x.merchant, spent: x.spent, fill: color.get(x.merchant) || 'var(--c0)'}));
  const paid = t.unlisted > 0 ? {name: `${[...t.cards].join(' and ')} card payment`, spent: t.unlisted, fill: 'var(--cx)', paid: true} : null;
  if (paid) slices.push(paid);
  const sum = slices.reduce((a, x) => a + x.spent, 0), share = (x) => pct(x.spent / t.expenses);
  if (!slices.some((x) => x.name === chosen)) chosen = null;
  const NS = 'http://www.w3.org/2000/svg', marks = new Map(), rows = new Map(), at = (a) => `${(100 * Math.sin(a)).toFixed(3)},${(-100 * Math.cos(a)).toFixed(3)}`;
  const choose = (name) => {
    chosen = name; const x = slices.find((y) => y.name === name);
    for (const [k, e] of marks) e.classList.toggle('on', k === name);
    if (x) $('pie').append(marks.get(name)); // last drawn, so its outline is not covered
    for (const [k, e] of rows) e.setAttribute('aria-pressed', k === name);
    $('c-read').replaceChildren(...(x ? [el('b', '', x.name), el('br'), `${usd.format(x.spent)}, ${share(x)} of expenses`] : [slices.length ? el('span', 'exp', `${usd.format(t.expenses)} in expenses`) : 'Your spending will be drawn here once statements are loaded.']));
  };
  let a = 0; $('pie').replaceChildren();
  for (const x of slices) {
    const b = a + x.spent / sum * 2 * Math.PI, whole = slices.length === 1, e = document.createElementNS(NS, whole ? 'circle' : 'path');
    if (whole) e.setAttribute('r', 100); else e.setAttribute('d', `M0,0L${at(a)}A100,100 0 ${b - a > Math.PI ? 1 : 0} 1 ${at(b)}Z`);
    e.style.fill = x.fill; e.onclick = () => choose(chosen === x.name ? null : x.name); marks.set(x.name, e); $('pie').append(e); a = b;
  }
  const gray = slices.filter((x) => x.fill === 'var(--c0)'), item = (fill, name, amount, icon) => { const li = el('li'), i = el('i'), n = el('span', '', name); i.style.background = fill; if (icon) withIcon(n, icon, true); li.append(i, n, el('span', 's', amount)); return li; };
  $('legend').replaceChildren(...slices.filter((x) => !gray.includes(x) && !x.paid).map((x) => item(x.fill, x.name, share(x), x.name)),
    ...(gray.length ? [item('var(--c0)', gray.length === 1 ? gray[0].name : `${gray.length} other merchants, one slice each`, pct(gray.reduce((n, x) => n + x.spent, 0) / t.expenses), gray.length === 1 && gray[0].name)] : []),
    ...(paid ? [item(paid.fill, `${paid.name}, purchases not itemized`, share(paid), paid.name)] : []));
  const list = slices.filter((x) => !x.paid);
  $('bars').replaceChildren(...(list.length ? list.map((x) => {
    const b = el('button', 'bar'), i = el('i'); b.type = 'button'; i.style.width = x.spent / list[0].spent * 100 + '%'; i.style.background = x.fill;
    b.append(withIcon(el('span', '', x.name), x.name), el('span', '', usd.format(x.spent)), i); b.onclick = () => choose(chosen === x.name ? null : x.name); rows.set(x.name, b); return b;
  }) : [el('p', 's', 'A bar for each merchant will appear here.')]));
  choose(chosen);
}
function drawIcons() {
  const all = [...new Set(data.rows.filter((r) => r.type !== 'transfer' && !r.unlisted && !/^Check \d+$/.test(r.merchant)).map((r) => r.merchant))].sort((a, b) => a.localeCompare(b));
  const none = all.filter((n) => !choice(n) && !known(n)), mine = all.filter(choice);
  $('icons').hidden = !all.length;
  $('icons-note').textContent = none.length ? `${none.length} ${none.length === 1 ? 'merchant has' : 'merchants have'} no logo in the app. Tap one to choose its icon or change its name.` : 'Every merchant has been set.';
  const row = (n) => { const b = el('button', 'pickrow'); b.type = 'button'; b.append(iconEl(n, choice(n), false, words(n)) || el('span'), el('span', '', n), el('span', 's', choice(n) === 'none' ? 'No icon' : choice(n) ? 'Change' : 'Choose')); b.onclick = () => chooseIcon(n); return b; };
  $('icons-list').replaceChildren(...none.map(row), ...(mine.length ? [el('p', 's', 'Chosen by you'), ...mine.map(row)] : []));
}
let iconFor = null;
function chooseIcon(name) {
  iconFor = name; $('icon-name').textContent = name; $('icon-rename').value = name; $('icon-now').replaceChildren(iconEl(name, choice(name), false, words(name)) || ''); $('icon-msg').hidden = true; $('icon-emoji').value = '';
  if (!$('icon-grid').childElementCount) {
    $('icon-grid').append(...SYMBOLS.map((s) => { const b = el('button', '', s + '\uFE0F'); b.type = 'button'; b.onclick = () => setIcon('emoji:' + s + '\uFE0F'); return b; }));
    $('icon-logo').append(new Option('Pick a logo', ''), ...Object.entries(LOGOS).sort((a, b) => a[1][0].localeCompare(b[1][0])).map(([k, [n]]) => new Option(n, 'logo:' + k)));
  }
  $('icon-logo').value = ''; $('icon-reset').hidden = !icons[name]; $('icon-none').hidden = choice(name) === 'none'; $('icon-reset').textContent = known(name) ? 'Go back to the logo' : 'Undo my choice';
  $('icon-box').showModal(); $('icon-box').scrollTop = 0;
}
async function setIcon(v) {
  const bad = (t) => { $('icon-msg').textContent = t; $('icon-msg').hidden = false; }, next = {...icons};
  if (v === null) delete next[iconFor]; else if (goodIcon(v)) next[iconFor] = v; else return bad("That can't be used as an icon. Try another one.");
  try { await db.doc('settings/icons').set({map: Object.entries(next).map(([name, icon]) => ({name, icon}))}); $('icon-box').close(); } catch { bad("The icon couldn't be saved. Try again."); }
}
async function rename() {
  const to = $('icon-rename').value.trim(), from = new Set(data.rows.filter((r) => r.merchant === iconFor).map((r) => r.from)), bad = (t) => { $('icon-msg').textContent = t; $('icon-msg').hidden = false; };
  if (!to) return bad('Enter a name.'); if (to === iconFor) return $('icon-box').close();
  const next = {...names}, pics = {...icons}, own = choice(iconFor); delete next[to];
  for (const [k, v] of Object.entries(next)) if (v === iconFor) next[k] = to;
  for (const n of from) if (n === to) delete next[n]; else next[n] = to;
  if (own !== undefined && !Object.hasOwn(pics, to)) pics[to] = own; delete pics[iconFor];
  try { await localPut([['settings/names', {map: Object.entries(next).map(([from, to]) => ({from, to}))}], ['settings/icons', {map: Object.entries(pics).map(([name, icon]) => ({name, icon}))}]]); $('icon-box').close(); } catch { bad("The name couldn't be saved. Try again."); }
}
function drawFiles() {
  drawIcons();
  if (!statements.length) return $('list').replaceChildren(el('p', 's', 'Nothing loaded yet.'));
  $('list').replaceChildren(...[...statements].sort((a, b) => a.month < b.month ? 1 : a.month > b.month ? -1 : a.title < b.title ? -1 : 1).map((s) => {
    const row = el('div', 'stmt'), info = el('div'), b = el('button', 'btn quiet', 'Remove'); b.type = 'button';
    info.append(el('div', '', `${s.title}, ${longMonth(s.month)}`), el('div', 's', `${s.rows.length} transactions`));
    b.onclick = async () => {
      if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = 'Tap again to remove'; setTimeout(() => { b.dataset.sure = ''; b.textContent = 'Remove'; }, 4000); return; }
      b.disabled = true;
      try { await db.doc('statements/' + s.id).delete(); say(`${s.title}, ${longMonth(s.month)} was removed.`); } catch { b.disabled = false; say("That statement couldn't be removed. Try again."); }
    };
    row.append(info, b); return row;
  }));
}
function say(text) { $('msg').textContent = text || ''; $('msg').hidden = !text; }
function draw() {
  const ready = statements !== null, some = ready && data.months.length > 0;
  $('add').disabled = !db || !ready || !namesReady || busy; $('add').textContent = busy ? 'Reading…' : 'Add statements';
  $('add-first').disabled = $('add').disabled; $('wait').hidden = ready; $('empty').hidden = !ready || some;
  for (const [t, id] of [['month', 't-month'], ['all', 't-all'], ['charts', 't-charts'], ['files', 't-files']]) {
    $(t).hidden = !ready || tab !== t; $(id).setAttribute('aria-selected', tab === t); $(id).tabIndex = tab === t ? 0 : -1;
  }
  if (ready) ({month: drawMonth, all: drawAll, charts: drawCharts, files: drawFiles})[tab]();
}

/* ---- adding statements ---- */
async function read(file) {
  if (/\.(csv|tsv|txt|ofx|qfx|qbo)$/i.test(file.name) || /csv/.test(file.type)) {
    const text = await file.text(); return /<(OFX|STMTTRN)>/i.test(text) ? parseOfx(text) : parseCsv(text, file.name);
  }
  const lines = await readPdf(file), known = parseKnown(lines);
  if (known) { if (!known.rows.length) throw {say: 'No transactions were found in this statement.'}; return [known]; }
  return parseTruist(lines) || [parseAny(lines)];
}
async function add(files) {
  busy = true; say(''); draw();
  for (const file of files) {
    let found;
    try { found = await read(file); } catch (e) { if (!e?.say) console.error(e); found = [{error: e?.say || "This file couldn't be read."}]; }
    for (const f of found) { const entry = {...f, file: file.name}; if (entry.rows) pending = pending.filter((p) => !p.rows || idFor(p) !== idFor(entry)); pending.push(entry); }
  }
  busy = false; draw(); review();
}
const failing = (p) => p.edited || p.generic ? (p.rows.length && balances(p).ok !== false ? [] : [['Balance', 0, 0]]) : (p.checks || []).filter(([, got, want]) => !(Math.abs(got - want) < 0.005));
let editing = null; // the row whose fields are open, with a function that applies them
const rowKey = (r) => r.date + '|' + Math.abs(r.amount).toFixed(2);

function verdict(p) {
  const out = [], bad = failing(p), add = (cls, text) => out.push(el('p', cls, text));
  if (p.edited || p.generic) {
    const b = balances(p);
    if (!p.rows.length) add('bad', 'There are no transactions left.');
    else if (b.ok) add('', "Matches the statement's own balances.");
    else if (b.found) add('bad', `The statement goes from ${usd.format(b.open)} to ${usd.format(b.close)}, but these transactions lead to ${usd.format(b.got)}. Something is missing or has the wrong type, so check the list below.`);
    else add(p.download ? 's' : 'bad', p.download ? 'A downloaded file has no balances to check against.' : p.generic ? "The statement's opening and closing balances weren't found, so look over the transactions." : 'You changed this by hand, so it is no longer checked against the statement.');
  } else if (bad.length) for (const [label, got, want] of bad) add('bad', Number.isNaN(want) ? `${label}: the statement's own total wasn't found, so this couldn't be checked.` : `${label}: read ${got}, but the statement says ${want}. Something may be missing.`);
  else if (p.checks.length) add('', "Matches the statement's own totals.");
  else add('bad', 'This statement printed no totals to check against, so look over the transactions.');
  const old = statements.find((s) => s.id === idFor(p));
  if (old) {
    const now = new Map(); for (const r of p.rows) now.set(rowKey(r), (now.get(rowKey(r)) || 0) + 1);
    const lost = old.rows.filter((r) => { const n = now.get(rowKey(r)) || 0; now.set(rowKey(r), n - 1); return n < 1; }).length;
    add(lost ? 'bad' : 's', 'Replaces the copy that is already loaded.' + (lost ? ` ${lost} of its transactions ${lost === 1 ? 'is' : 'are'} not in this file and will be removed.` : ''));
  }
  const mine = new Set(p.rows.map(rowKey)), others = [...statements.filter((s) => s.id !== idFor(p)), ...pending.filter((x) => x.rows && x !== p)];
  const twin = mine.size >= 2 && others.find((s) => { const has = new Set(s.rows.map(rowKey)); return [...mine].filter((k) => has.has(k)).length >= mine.size * 0.6; });
  if (twin) add('bad', `Most of these are also in ${twin.title}, ${longMonth(twin.month)}. Keep only one of them, or they will count twice.`);
  return out;
}

function editor(p, r, isNew) {
  const box = el('div', 'fix'), field = (label, e, cls) => { const l = el('label', cls, label); l.append(e); box.append(l); return e; }, input = (type, value) => { const i = el('input'); i.type = type; i.value = value; return i; };
  const date = field('Date', input('date', r.date)), amount = field('Amount', input('text', r.amount ? r.amount.toFixed(2) : '')), name = field('Name', input('text', r.merchant), 'wide'), type = el('select');
  amount.inputMode = 'text'; name.maxLength = 60;
  type.append(new Option('Expense', 'expense'), new Option('Revenue', 'revenue'), new Option("Transfer, doesn't count", 'transfer')); type.value = r.type; field('Type', type, 'wide');
  const wrong = el('p', 'bad wide'); wrong.hidden = true;
  const apply = () => {
    const v = Number(amount.value.replace(/[$,\s]/g, '').replace('−', '-')), n = name.value.trim(), d = date.value;
    const why = !/^\d{4}-\d\d-\d\d$/.test(d) ? 'Enter a date.' : !v ? 'Enter an amount, such as 12.50.' : !n ? 'Enter a name.' : '';
    if (why) { wrong.textContent = why; wrong.hidden = false; wrong.scrollIntoView({block: 'center'}); return false; }
    if (isNew || d !== r.date || cents(v) !== r.amount || n !== r.merchant || type.value !== r.type) {
      if (n !== r.merchant || type.value !== r.type) { delete r.unlisted; }
      if (n !== r.merchant) delete r.auto;
      if (type.value === 'transfer' && r.type !== 'transfer' && r.out === undefined) r.out = r.type === 'expense' && r.amount > 0;
      Object.assign(r, {date: d, amount: type.value === 'expense' ? cents(v) : Math.abs(cents(v)), merchant: n, type: type.value}); if (!r.description) r.description = n;
      if (isNew) p.rows.push(r);
      p.rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0); p.edited = true;
    }
    editing = null; return true;
  };
  const acts = el('div', 'acts wide'), done = el('button', 'btn', isNew ? 'Add' : 'Done'), gone = el('button', 'btn quiet', isNew ? 'Cancel' : 'Delete'); done.type = gone.type = 'button';
  done.onclick = () => { if (apply()) review(); };
  gone.onclick = () => { if (!isNew) { p.rows = p.rows.filter((x) => x !== r); p.edited = true; } editing = null; review(); };
  acts.append(done, gone); box.append(el('p', 's wide', 'For a refund, choose Expense and put a minus before the amount.'), wrong, acts); editing.apply = apply; return box;
}

function entryCard(p) {
  const c = el('div', 'card'), drop = el('button', 'btn quiet', 'Leave out'); drop.type = 'button';
  drop.disabled = asking; drop.onclick = () => { pending = pending.filter((x) => x !== p); if (editing?.p === p) editing = null; review(); };
  const acts = el('div', 'acts'); acts.append(drop);
  if (!p.rows) { c.append(el('h2', '', p.file)); if (p.error) c.append(el('p', 'bad', p.error)); c.append(acts); return c; }
  const sum = (t) => usd.format(cents(p.rows.filter((r) => r.type === t).reduce((s, r) => s + r.amount, 0))), head = el('h2', '', `${p.title}, ${longMonth(p.month)}`), notes = el('div');
  notes.append(...verdict(p));
  const line = el('p', '', `${p.rows.length} ${p.rows.length === 1 ? 'transaction' : 'transactions'}. `);
  line.append(el('span', 'rev', 'Revenue ' + sum('revenue')), ', ', el('span', 'exp', 'expenses ' + sum('expense')), '.'); c.append(head, line, notes);
  if (p.generic) {
    const box = el('div', 'fix'), title = el('input'), month = el('input'), kind = el('select'), refresh = () => { head.textContent = `${p.title}, ${longMonth(p.month)}`; notes.replaceChildren(...verdict(p)); };
    title.type = 'text'; title.maxLength = 60; title.value = p.title; month.type = 'month'; month.value = p.month;
    title.oninput = () => { if (title.value.trim()) { p.title = title.value.trim(); refresh(); } };
    month.onchange = () => {
      if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(month.value)) return void (month.value = p.month);
      p.month = month.value;
      if (!p.sure) { const [y, m] = p.month.split('-').map(Number); for (const r of p.rows) r.date = `${y - (+r.date.slice(5, 7) > m ? 1 : 0)}${r.date.slice(4)}`; return review(); } // the statement printed no year
      refresh();
    };
    kind.append(new Option('Bank account', 'bank'), new Option('Credit card', 'card')); kind.value = p.kind;
    kind.onchange = () => { p.kind = kind.value; review(); };
    for (const [label, e, cls] of [['Name of this account', title, 'wide'], ['Statement month', month], ['Kind', kind]]) { const l = el('label', cls, label); l.append(e); box.append(l); }
    if (!p.sure) box.append(el('p', 'bad wide', "The statement's date wasn't found, so check the month."));
    c.append(box);
  }
  const d = el('details'), ul = el('ul', 'lines'), more = el('button', 'btn quiet', 'Add a transaction'); more.type = 'button';
  d.open = p.open ??= failing(p).length > 0 || (p.generic && !p.download && !balances(p).found); d.ontoggle = () => { p.open = d.open; };
  d.append(el('summary', '', 'See or fix the transactions'), ul);
  const openRow = (r, isNew) => { if (editing?.apply && !editing.apply()) return; editing = {p, r, isNew}; p.open = true; review(); };
  ul.append(...p.rows.map((r) => {
    const li = el('li', 'has'); if (editing?.r === r) { li.append(editor(p, r)); return li; }
    const b = el('button', 'edit'); b.type = 'button'; b.onclick = () => openRow(r);
    b.append(el('span', '', `${day(r.date)}, ${r.merchant}`), el('span', r.type === 'revenue' ? 'rev' : r.type === 'expense' && r.amount > 0 ? 'exp' : '', usd.format(r.amount)), el('span', 's', `${r.type}: ${r.description}`)); li.append(b); return li;
  }));
  if (editing?.p === p && editing.isNew) { const li = el('li', 'has'); li.append(editor(p, editing.r, true)); ul.append(li); }
  more.onclick = () => openRow({date: p.rows.at(-1)?.date || p.month + '-01', merchant: '', type: 'expense', amount: 0, description: ''}, true);
  d.append(more); c.append(d, acts); return c;
}

function review() {
  const box = $('review'); box.hidden = !pending.length; if (!pending.length) editing = null;
  const known = new Set((statements || []).flatMap((s) => s.rows.map((r) => r.merchant)));
  const good = pending.filter((p) => p.rows), cards = pending.map(entryCard);
  const fresh = [...new Map(good.flatMap((p) => p.rows.filter((r) => r.auto && r.type !== 'transfer' && !known.has(r.merchant) && !names[r.merchant]).map((r) => [r.merchant, r.description])))];
  if (fresh.length) {
    const c = el('div', 'card'), grid = el('div', 'names');
    c.append(el('h2', '', 'New names'), el('p', 's', 'Change any that look odd. Give two the same name to group them.'), grid);
    fresh.forEach(([name, desc], i) => { const l = el('label', '', desc), inp = el('input'); inp.type = 'text'; inp.id = 'name-' + i; inp.maxLength = 60; inp.value = draft[name] ?? name; inp.oninput = () => { draft[name] = inp.value; }; l.append(inp); grid.append(l); });
    cards.push(c);
  }
  const acts = el('div', 'acts');
  if (good.length) {
    const b = el('button', 'btn', good.some((p) => failing(p).length) ? 'Save anyway' : good.length === 1 ? 'Save statement' : `Save ${good.length} statements`); b.type = 'button'; b.disabled = asking || good.some((p) => !p.rows.length);
    b.onclick = () => {
      if (editing?.apply) { if (editing.apply()) review(); return; } // finish the open row first, so the totals can be seen again
      if (new Set(good.map(idFor)).size < good.length) return say('Two of these have the same name and month. Rename one, or leave it out.');
      save(good, fresh.map(([n]) => n), b);
    };
    acts.append(b);
  }
  const no = el('button', 'btn quiet', 'Cancel'); no.type = 'button'; no.disabled = asking; no.onclick = () => { pending = []; draft = {}; review(); }; acts.append(no);
  box.replaceChildren(...cards, acts);
}
let draft = {};
async function save(list, fresh, button) {
  button.disabled = true; button.textContent = 'Saving…';
  try {
    const next = {...names}; for (const n of fresh) { const v = (draft[n] ?? n).trim(); if (v && v !== n) next[n] = v; }
    if (JSON.stringify(next) !== JSON.stringify(names)) await db.doc('settings/names').set({map: Object.entries(next).map(([from, to]) => ({from, to}))});
    for (const p of list) {
      await db.doc('statements/' + idFor(p)).set({title: p.title, issuer: p.issuer || p.title, kind: p.kind, month: p.month, addedAt: new Date().toISOString(),
        rows: p.rows.map(({date, merchant, type, amount, description, unlisted, auto}) => ({date, merchant, type, amount, description, ...(unlisted ? {unlisted} : {}), ...(auto ? {auto} : {})}))});
      pending = pending.filter((x) => x !== p);
    }
    draft = {}; picked = list.map((p) => p.month).sort().at(-1); tab = 'month'; opened.clear();
    say(list.length === 1 ? `${list[0].title}, ${longMonth(list[0].month)} was added.` : `${list.length} statements were added.`); draw();
  } catch (e) { say(e?.code === 'quota_exceeded' ? 'The app is out of storage, so the rest was not saved.' : "Saving didn't finish. What's still listed below was not saved. Try again."); }
  review();
}

/* ---- backup ---- */
const lastBackup = () => { let d; try { d = localStorage.getItem('backup'); } catch {} $('last-backup').textContent = d ? 'Last backup: ' + fullDay(d) : 'No backup saved yet.'; };
$('export').onclick = async () => {
  const now = new Date(), stamp = `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
  const file = new File([JSON.stringify({app: 'spending', version: 1, docs: await localDocs()})], `dimension-backup-${stamp}.json`, {type: 'application/json'});
  try {
    if (navigator.canShare?.({files: [file]})) await navigator.share({files: [file]});
    else { const a = el('a'), url = URL.createObjectURL(file); a.href = url; a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(url), 60000); }
    try { localStorage.setItem('backup', stamp); } catch {} lastBackup();
  } catch (e) { if (e?.name !== 'AbortError') say("The backup couldn't be saved. Try again."); }
};
$('import').onclick = $('import-2').onclick = () => $('backup-file').click();
$('backup-file').onchange = () => { const f = $('backup-file').files[0]; $('backup-file').value = ''; if (f) (isPdf(f) ? add([f]) : load(f)); };
const isPdf = (f) => !/\.json$/i.test(f.name) && f.type !== 'application/json';
async function load(f) {
  const okRow = (r) => /^\d{4}-\d\d-\d\d$/.test(r?.date) && typeof r.merchant === 'string' && typeof r.description === 'string' && Number.isFinite(r.amount) && ['expense', 'revenue', 'transfer'].includes(r.type);
  let docs;
  try {
    const d = JSON.parse(await f.text()); if (d?.app !== 'spending') throw 0;
    docs = Object.entries(d.docs).filter(([k]) => /^statements\/[a-z0-9-]+$/.test(k) || k === 'settings/names' || k === 'settings/icons');
    if (!docs.length || !docs.every(([k, v]) => k.startsWith('settings/') ? Array.isArray(v.map) : /^\d{4}-\d\d$/.test(v.month) && typeof v.title === 'string' && Array.isArray(v.rows) && v.rows.every(okRow))) throw 0;
  } catch { return say("That file isn't a Dimension backup, so nothing was changed."); }
  try {
    const mine = Object.entries(names).map(([from, to]) => ({from, to}));
    const put = (o) => Object.entries(o).map(([name, icon]) => ({name, icon}));
    await localPut(docs.map(([k, v]) => [k, k === 'settings/icons' ? {map: put({...icons, ...Object.fromEntries(v.map.filter((x) => typeof x?.name === 'string' && goodIcon(x.icon)).map((x) => [x.name, x.icon]))})} : k === 'settings/names' ? {map: [...mine.filter((m) => !v.map.some((x) => x.from === m.from)), ...v.map]} : v]));
    const n = docs.filter(([k]) => !k.startsWith('settings/')).length; say(n ? `${n} ${n === 1 ? 'statement was' : 'statements were'} loaded. Any already here with the same month were replaced.` : 'Your icons and names were loaded. Your statements were not changed.');
  } catch { say("The file couldn't be loaded, so nothing was changed."); }
}
lastBackup();

/* ---- start ---- */
$('icon-close').onclick = () => $('icon-box').close();
$('icon-reset').onclick = () => setIcon(null);
$('icon-save').onclick = rename;
$('icon-none').onclick = () => setIcon('none');
$('icon-use').onclick = () => { const s = [...new Intl.Segmenter().segment($('icon-emoji').value.trim())].slice(0, 2).map((x) => x.segment).join(''); if (s) setIcon('emoji:' + s); };
$('icon-logo').onchange = () => { if ($('icon-logo').value) setIcon($('icon-logo').value); };
$('icon-photo').onclick = () => $('icon-file').click();
$('icon-file').onchange = async () => { const f = $('icon-file').files[0]; $('icon-file').value = ''; if (f) setIcon(await photoIcon(f).catch(() => '')); };
$('add').onclick = () => $('file').click();
$('file').onchange = () => { const f = [...$('file').files]; $('file').value = ''; const other = f.filter((x) => /\.json$/i.test(x.name)), pdfs = f.filter((x) => !other.includes(x));
  (async () => { for (const x of other) await load(x); if (pdfs.length) await add(pdfs); })(); };
$('add-first').onclick = () => $('file').click();
window.appBusy = () => busy || pending.length > 0 || $('icon-box').open;
$('picker').onchange = () => { picked = $('picker').value; drawMonth(); };
$('c-picker').onchange = () => { picked = $('c-picker').value; drawCharts(); };
$('c-month').onclick = () => { scope = 'month'; drawCharts(); };
$('c-all').onclick = () => { scope = 'all'; drawCharts(); };
const order = ['month', 'all', 'charts', 'files'], tabId = {month: 't-month', all: 't-all', charts: 't-charts', files: 't-files'};
order.forEach((t, i) => {
  $(tabId[t]).onclick = () => { tab = t; draw(); };
  $(tabId[t]).onkeydown = (e) => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (d) { tab = order[(i + d + 4) % 4]; draw(); $(tabId[tab]).focus(); } };
});
let width = 0; const ro = new ResizeObserver(() => { const w = $('chart').clientWidth; if (w && w !== width) { width = w; drawChart(); } }); ro.observe($('chart'));

const start = async (s) => {
  if (s) { ({tab = 'month', picked = null, pending = [], draft = {}} = s); }
  draw();
  db = await window.claude?.use?.('db') ?? null;
  if (!db) { $('wait').textContent = 'This device is not letting the app store data. Private browsing may be on.'; return; }
  const slow = setTimeout(() => say("Your statements can't be reached right now. Still trying."), 10000);
  const lost = () => { clearTimeout(slow); db = null; $('wait').textContent = 'Your statements could not be loaded.'; say('The connection to your statements was lost. Close the app and open it again.'); draw(); };
  db.collection('statements').onSnapshot((q) => {
    if (!q.metadata.fromCache) { clearTimeout(slow); if ($('msg').textContent.startsWith("Your statements can't be reached")) say(''); }
    if (q.metadata.fromCache && q.empty) return;
    statements = q.docs.map((d) => ({id: d.id, ...d.data()})).filter((d) => Array.isArray(d.rows)); compute(); draw(); if (pending.length && !$('review').childElementCount) review();
  }, lost);
  db.doc('settings/icons').onSnapshot((d) => { icons = Object.fromEntries((d.data()?.map || []).map((x) => [x.name, x.icon])); draw(); }, lost);
  db.doc('settings/names').onSnapshot((d) => {
    if (d.metadata.fromCache && !d.exists) return;
    if (!d.metadata.fromCache) namesReady = true;
    names = Object.fromEntries((d.data()?.map || []).map((x) => [x.from, x.to])); compute(); draw();
  }, lost);
};
const hot = window.claude?.hot;
hot?.snapshot?.(() => ({tab, picked, pending, draft}));
hot?.ready ? hot.ready(start) : start(hot?.data);
}
