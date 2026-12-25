// Reads statements from banks the app has no exact layout for, plus CSV and OFX/QFX downloads. Everything runs on the device.
// The guesses about signs and columns are kept only if they add up to the statement's own balances, and the person can fix any row.
const ISSUERS = [[/EASTMAN CREDIT UNION|\bECU\b/i, 'ECU'], [/CAPITAL ONE/i, 'Capital One'], [/BANK OF AMERICA/i, 'Bank of America'], [/WELLS FARGO/i, 'Wells Fargo'], [/AMERICAN EXPRESS|\bAMEX\b/i, 'American Express'],
  [/\bDISCOVER\b/i, 'Discover'], [/J\.?P\.? ?MORGAN|\bCHASE\b/i, 'Chase'], [/CITIBANK|\bCITI\b|CITICARDS/i, 'Citi'], [/U\.?S\.? BANK/i, 'U.S. Bank'], [/\bPNC\b/i, 'PNC'], [/TRUIST/i, 'Truist'], [/TD BANK/i, 'TD Bank'],
  [/NAVY FEDERAL/i, 'Navy Federal'], [/\bUSAA\b/i, 'USAA'], [/\bALLY\b/i, 'Ally'], [/SYNCHRONY|SYNCB/i, 'Synchrony'], [/BARCLAY/i, 'Barclays'], [/GOLDMAN SACHS|APPLE ?CARD/i, 'Apple Card'], [/FIFTH THIRD/i, 'Fifth Third'],
  [/REGIONS BANK/i, 'Regions'], [/\bCHIME\b/i, 'Chime'], [/\bSOFI\b/i, 'SoFi'], [/CHARLES SCHWAB/i, 'Schwab'], [/FIDELITY/i, 'Fidelity'], [/HUNTINGTON/i, 'Huntington'], [/CITIZENS BANK/i, 'Citizens'], [/M&T BANK/i, 'M&T Bank']];
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MONEY = /^[-+−–]?\(?[-+−–]?\$?[-−–]?(?:\d{1,3}(?:,\d{3})+|\d*)\.\d{2}\)?(?:-|−|CR|DR)?$/i;
const isMoney = (s) => MONEY.test(s) && /\d/.test(s);
const moneyOf = (s) => { const v = Number(s.replace(/[^\d.]/g, '')); return {v, neg: /[-−–(]/.test(s) || /CR$/i.test(s), plus: /^\+/.test(s)}; };
const monthNo = (s) => { const m = String(s).toLowerCase().match(/^([a-z]{3,9})\.?$/); if (!m) return 0; const i = MONTHS.indexOf(m[1].slice(0, 3)); return i >= 0 && (m[1].length === 3 || ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'sept', 'september', 'october', 'november', 'december'].includes(m[1])) ? i + 1 : 0; };
const okDay = (m, d) => m >= 1 && m <= 12 && d >= 1 && d <= 31;
const fullYear = (y) => y == null ? null : +y < 100 ? 2000 + +y : +y;
const iso = (y, m, d) => `${y}-${pad(m)}-${pad(d)}`;

// A date at token i: {m, d, y, n} where n is how many tokens it used.
function dateAt(tok, i, dmy) {
  const s = (tok[i]?.s || '').replace(/[*†‡,]+$/, ''); let m;
  if ((m = s.match(/^(\d{4})-(\d\d)-(\d\d)$/))) return okDay(+m[2], +m[3]) ? {y: +m[1], m: +m[2], d: +m[3], n: 1} : null;
  if ((m = s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{4}|\d{2}))?$/))) { const [a, b] = dmy ? [+m[2], +m[1]] : [+m[1], +m[2]]; return okDay(a, b) ? {m: a, d: b, y: fullYear(m[3]), n: 1} : null; }
  const next = (tok[i + 1]?.s || '').replace(/[*,]+$/, ''), year = (k) => /^20\d\d$/.test(tok[k]?.s || '') ? +tok[k].s : null;
  if (monthNo(s) && /^\d{1,2}$/.test(next) && okDay(monthNo(s), +next)) { const y = year(i + 2); return {m: monthNo(s), d: +next, y, n: y ? 3 : 2}; }
  if (/^\d{1,2}$/.test(s) && monthNo(next) && okDay(monthNo(next), +s)) { const y = year(i + 2); return {m: monthNo(next), d: +s, y, n: y ? 3 : 2}; }
  if ((m = s.match(/^([A-Za-z]{3})(\d{1,2})$/)) && monthNo(m[1]) && okDay(monthNo(m[1]), +m[2])) return {m: monthNo(m[1]), d: +m[2], y: null, n: 1};
  return null;
}

function tokensOf(line) {
  const out = [];
  for (const p of line.parts) {
    const w = (p.end - p.x) / Math.max(1, p.s.length);
    for (const m of p.s.matchAll(/\S+/g)) { const x = p.x + m.index * w, last = out.at(-1); if (last && !/\s$/.test(last.raw) && x - last.end < 0.8 && m.index === 0) { last.s += m[0]; last.end = x + m[0].length * w; } else out.push({s: m[0], raw: m[0], x, end: x + m[0].length * w}); }
  }
  // Join a sign or $ that was printed apart from its number, and a trailing CR.
  for (let i = 0; i < out.length; i++) {
    if (/^[-+−–(]?\$?[-−–]?$/.test(out[i].s) && /[$+−–(-]/.test(out[i].s) && out[i + 1] && /^[-−–(]?\$?[\d,.]*\.\d{2}\)?$/.test(out[i + 1].s)) { out[i] = {...out[i + 1], s: out[i].s + out[i + 1].s, x: out[i].x}; out.splice(i + 1, 1); }
    if (isMoney(out[i].s) && /^(CR|-|−)$/i.test(out[i + 1]?.s || '')) { out[i] = {...out[i], s: out[i].s + out[i + 1].s, end: out[i + 1].end}; out.splice(i + 1, 1); }
  }
  return out;
}

function closingDate(lines) {
  const D = '(?:\\d{1,2}[/-]\\d{1,2}[/-](?:\\d{4}|\\d{2})|\\d{4}-\\d\\d-\\d\\d|[A-Z][a-z]{2,8}\\.? \\d{1,2},? \\d{4}|\\d{1,2} [A-Z][a-z]{2,8} \\d{4})', part = '(?:' + D + '|[A-Z][a-z]{2,8}\\.? \\d{1,2}|\\d{1,2}/\\d{1,2})';
  const read = (s) => { const d = dateAt(s.replace(/,/g, '').split(' ').map((s) => ({s})), 0); return d?.y ? iso(d.y, d.m, d.d) : null; };
  const norm = (s) => s.replace(/\b([A-Z])([A-Z]{2,8})\b/g, (m, a, b) => monthNo(m) ? a + b.toLowerCase() : m), text = lines.map((l) => norm(l.text));
  const range = new RegExp(part + ' ?(?:-|–|—|to|thru|through) ?(' + D + ')'), label = new RegExp('(?:statement (?:closing |end(?:ing)? )?date|closing date|statement ending|period ending|ending (?:on )?)[:\\s]*(' + D + ')', 'i'), asOf = new RegExp('(?:new|ending|closing) balance[^\\d$]{0,24}?(' + D + ')', 'i'), dated = new RegExp('^(?:for|statement for|date) (' + D + ')', 'i');
  const alone = new RegExp('^(' + D + ')(?: page|$)', 'i');
  for (const re of [range, asOf, label, dated, alone]) for (const t of text) { const m = t.match(re), d = m && read(m[1]); if (d) return d; }
  return null;
}

const CARD_WORDS = /minimum payment|credit limit|available credit|cash advance|payment due date/i;
// Big names whose bank descriptions vary a lot. RULES in parse.js come first.
const BRANDS = [[/\bLOWE'?S\b/i, "Lowe's"], [/HOME DEPOT/i, 'The Home Depot'], [/SSA TREAS|SOC SEC/i, 'Social Security'], [/STARBUCKS/i, 'Starbucks'], [/MCDONALD'?S/i, "McDonald's"], [/COSTCO/i, 'Costco'], [/SAM'?S ?CLUB/i, "Sam's Club"], [/WALGREENS/i, 'Walgreens'],
  [/DOLLAR GENERAL|DOLLAR-GENERAL/i, 'Dollar General'], [/\bALDI\b/i, 'Aldi'], [/PUBLIX/i, 'Publix'], [/UBER ?\*? ?EATS/i, 'Uber Eats'], [/\bUBER\b/i, 'Uber'], [/\bLYFT\b/i, 'Lyft'], [/DOORDASH/i, 'DoorDash'], [/LIGHTSTREAM/i, 'LightStream'], [/GREENSKY/i, 'GreenSky'],
  [/ATMOS ENERGY/i, 'Atmos Energy'], [/VERIZON|\bVZW/i, 'Verizon'], [/\bT-?MOBILE/i, 'T-Mobile'], [/\bAT&T|\bATT\b/i, 'AT&T'], [/COMCAST|XFINITY/i, 'Xfinity'], [/ATM (CASH )?WITHDRAWAL|WITHDRAWAL ATM|ATM W\/D/i, 'Cash withdrawal']];
const IN_WORDS = /\b(deposit|payroll|direct dep|dir dep|salary|interest (paid|payment|earned)|dividend|refund|cash ?back|zelle (payment )?from|transfer from|credit)\b/i;
const PAY_WORDS = /\b(payment|pymt|autopay|auto pay|pmt)\b/i;
const BROKER = /MERRILL|MSPBNA|MORGAN STANLEY|SCHWAB|FIDELITY|VANGUARD|E\*?TRADE|ROBINHOOD|EDWARD JONES|AMERIPRISE/i, MOVED = /\b(TRNSFR|TRFR|TRANSFER|XFER|MONEYLINE)\b/i;
const OWN_MOVE = /\btransfer\b.* (to|from) [*x]{2,}\s*\d|\b(transfer|xfer)\b.*\b(savings?|checking|share|sav|chk|brokerage|account)\b|\b(savings?|checking)\b.*\btransfer\b/i;

function nameOther(desc) {
  for (const [re, name] of [...RULES, ...BRANDS]) if (re.test(desc)) return {merchant: name};
  const cash = desc.match(/CASH APP\*\s*([A-Z]+ [A-Z]+)/i), cap = (s) => s.toLowerCase().replace(/(^|[\s&(-])([a-z])/g, (m) => m.toUpperCase());
  if (cash) return {merchant: 'Cash App: ' + cap(cash[1])};
  const zelle = desc.match(/\bzelle\b.*?\b(?:to|from)\s+([a-z'-]+(?: [a-z'-]+)?)/i); if (zelle) return {merchant: 'Zelle: ' + cap(zelle[1])};
  const check = desc.match(/^check\s*#?\s*(\d+)/i); if (check) return {merchant: 'Check ' + check[1]};
  let s = desc.replace(/\s+/g, ' ')
    .replace(/^(recurring |pending )?(pos|point of sale|debit card|debit|card|check ?card|visa|mastercard|ach|electronic|online|web|external|ext|ppd)?\s*(purchase|w\/d|withdrawal|debit|payment|pmt|deposit)\s*(return|refund)?(\s+authorized)?(\s+on)?(\s+with(out)? pin)?[\s:-]+/i, '')
    .replace(/^(checkcard|card purchase|purchase)\s+/i, '').replace(/^\d{2}\/?\d{2}\s+/, '').replace(/^(PAYPAL|PP|SQ|TST|SP|WL|FS|IC|DD)\s*\*\s*/i, '')
    .replace(/\s+DES:.*$/i, '').replace(/\s+(PPD|WEB|CCD|TEL|ACH) ID:?.*$/i, '').replace(/\s+(DES|ID|INDN|REF|CONF|TRACE|TXN|AUTH|CARD)[:# ]+[\dA-Z*]*\d.*$/i, '').replace(/\s+\(?\d{3}\)?[-. ]\d{3}[-. ]?\d{4}.*$/, '')
    .replace(/\s+[A-Z]?\d{6,}.*$/i, '').replace(/\s*#\s*\w+.*$/, '').replace(/\*[A-Z0-9]{5,}.*$/i, '').replace(/\s+(www\.)?\S+\.(com|net|org)\S*(\s+[A-Z]{2})?$/i, (m, a, b, c, off) => off > 3 ? '' : m)
    .replace(/[,\s]+(?:(?:NEW|SAN|LOS|LAS|SAINT|ST\.?|EL|FORT|FT|MOUNT|MT|NORTH|SOUTH|EAST|WEST|SALT LAKE|[A-Z]+(?=\sCITY)|BATON|LITTLE|GRAND|PALM|LONG)\s)?[A-Z][A-Za-z.]+[,\s]+[A-Z]{2}(\s+\d{5})?(\s+US)?$/, (m, a, b, off) => off > 3 ? '' : m).replace(/,?\s+[A-Z]{2}$/, '').replace(/\s+\d{3,5}$/, '').replace(/[\s*,.-]+$/, '').trim();
  return {merchant: (cap(s) || cap(desc)).slice(0, 60), auto: true};
}

// Turns a signed movement into a row. `out` means money leaving a bank account, or a purchase on a card.
function classify(kind, out, v, description, fee) {
  const base = {amount: cents(v), description: description.slice(0, 200)};
  if (kind === 'card') {
    if (out) return {...base, type: 'expense', ...(fee ? {merchant: fee} : nameOther(description))};
    if (PAY_WORDS.test(description) || /thank you/i.test(description)) return {...base, type: 'transfer', merchant: 'Card payment', out: false};
    return {...base, type: 'expense', amount: -base.amount, ...nameOther(description)};
  }
  const card = PAY_WORDS.test(description) || /\b(card|crd|epay|online pmt)\b/i.test(description) ? ISSUERS.find(([re]) => re.test(description)) : null;
  const toCard = out && card && (/\b(card|crd|crcardpmt|epay|mobile pmt|online pmt|credit)\b/i.test(description) || /Capital One|American Express|Discover|Synchrony|Barclays|Apple Card|Bank of America/.test(card[1])) && !/\b(purchase|loan|mortgage|auto (loan|finance))\b/i.test(description);
  if (OWN_MOVE.test(description) || (BROKER.test(description) && MOVED.test(description))) return {...base, type: 'transfer', merchant: 'Transfer between accounts', out};
  if (toCard) return {...base, type: 'expense', merchant: card[1] + ' card payment', unlisted: card[1], out};
  if (out) return {...base, type: 'expense', ...nameOther(description)};
  if (/\b(refund|return|reversal)\b/i.test(description)) return {...base, type: 'expense', amount: -base.amount, ...nameOther(description)};
  return {...base, type: 'revenue', ...nameOther(description)};
}
// What a row does to the balance: a bank balance rises with money in, a card balance rises with purchases.
const effect = (kind, r) => kind === 'card' ? (r.type === 'expense' ? r.amount : -Math.abs(r.amount)) : r.type === 'revenue' ? r.amount : r.type === 'transfer' ? (r.out === false ? 1 : -1) * Math.abs(r.amount) : -r.amount;
function balances(p) {
  const move = cents(p.rows.reduce((s, r) => s + effect(p.kind, r), 0)), uniq = (a) => [...new Set(a)], o = uniq(p.opens || []), c = uniq(p.closes || []);
  if (!o.length || !c.length) return {found: false};
  const same = (a, b) => Math.abs(a - b) < 0.005, total = (a) => cents(a.reduce((x, y) => x + y, 0));
  if (p.rows.length && (o.some((a) => c.some((b) => same(a + move, b))) || same(total(o) + move, total(c)))) return {found: true, ok: true};
  return {found: true, ok: false, open: o[0], close: c[0], got: cents(o[0] + move)};
}

function sectionOf(text) {
  if (text.length > 80) return undefined;
  if (/daily .*balance|balance summary|balances? by date|interest (rate|charge calculation)|year.to.date|rewards? (summary|activity)|payment information/i.test(text)) return 'off';
  const plus = /\b(deposits?|additions|credits?|dividends|interest paid)\b/i.test(text), minus = /\b(withdrawals?|subtractions|debits?|checks( paid)?|purchases|charges|fees?|payments made|bill pay)\b/i.test(text), pay = /\bpayments?\b/i.test(text) && !/payments made/i.test(text);
  if (/\binterest charged?\b/i.test(text)) return 'interest';
  if (/^(total )?fees?( charged)?\b/i.test(text)) return 'fee';
  if (/transaction (detail|history)|account activity|^transactions\b/i.test(text)) return 'all';
  if (plus && minus) return 'all';
  if (pay && !minus) return 'in';
  if (plus) return 'in'; if (minus) return 'out';
  return undefined;
}

function parseAny(lines) {
  const text = lines.map((l) => l.text).join('\n'), kind = (text.match(new RegExp(CARD_WORDS, 'gi')) || []).length >= 2 ? 'card' : 'bank';
  const toks = lines.map(tokensOf), dmy = toks.some((t) => { const m = t[0]?.s.match(/^(\d{1,2})[/-](\d{1,2})(?:[/-]\d{2,4})?$/); return m && +m[1] > 12 && +m[1] <= 31 && +m[2] <= 12; });
  const closing = closingDate(lines), end = closing || (() => { const n = new Date(); return iso(n.getFullYear(), n.getMonth() + 1, n.getDate()); })(), [ey, em] = end.split('-').map(Number);
  const opens = [], closes = [], extra = {interest: [], fee: []}, raw = [];
  let cols = null, section = 'all', wait = null, last = null, follow = 0;
  const after = (t, re) => { // the amount printed right after a label
    const line = t.map((x) => x.s).join(' '), m = line.match(re); if (!m) return null;
    let at = 0; for (const x of t) { if (at >= m.index + m[0].length - 1 && isMoney(x.s)) { const v = moneyOf(x.s); return v.neg ? -v.v : v.v; } at += x.s.length + 1; } return null;
  };
  // A summary printed as a row of labels over a row of amounts.
  toks.forEach((t, i) => {
    const n = toks[i + 1]; if (!n || n.length < 2 || !n.every((x) => isMoney(x.s)) || !/\b(beginning|starting|opening|previous) balance\b.*\b(ending|closing|new) balance\b/i.test(lines[i].text)) return;
    const v = n.map((x) => { const q = moneyOf(x.s); return q.neg ? -q.v : q.v; }); opens.push(v[0]); closes.push(v.at(-1));
  });
  toks.forEach((t, li) => {
    if (!t.length || /\bpage \d+ of \d+/i.test(lines[li].text)) return;
    const line = lines[li].text, first = dateAt(t, 0, dmy), monies = t.filter((x) => isMoney(x.s));
    const grab = (re, into) => { let v = after(t, re); if (v === null && re.test(line) && !monies.length) { const n = toks[li + 1]; if (n?.length === 1 && isMoney(n[0].s)) { const q = moneyOf(n[0].s); v = q.neg ? -q.v : q.v; } } if (v !== null) into.push(cents(v)); };
    if (!/average|minimum|available|daily balance/i.test(line)) {
      grab(/\b(beginning|starting|opening|previous|prior|last statement)( statement| account)? balance\b/i, opens);
      grab(/\b(new|ending|closing|total new)( statement| account)? balance\b/i, closes);
    }
    for (const [k, re] of [['interest', /\b(interest charged|total interest( for this period| charged)?|finance charges?)\b/i], ['fee', /\b(fees charged|total fees( for this period| charged)?)\b/i]]) if (!/year|20\d\d/i.test(line)) grab(re, extra[k]);
    if (!first) {
      const heads = t.filter((x) => /^(amount|balance|deposits?|credits?|additions|withdrawals?|debits?|subtractions|charges|payments?)([\/($].*)?$/i.test(x.s));
      if (!monies.length && t.length <= 16 && ((heads.length >= 2 && (heads.length === t.length || /\b(date|description|amount|balance|number)\b/i.test(line))) || (heads.length === 1 && /\b(date|description)\b/i.test(line)))) {
        cols = heads.map((x) => ({x: x.x, end: x.end, k: /^bal/i.test(x.s) ? 'bal' : /^amount/i.test(x.s) ? 'amt' : /^(dep|cred|add|pay)/i.test(x.s) ? 'in' : 'out'}));
        if (section === 'off') section = 'all'; last = wait = null; return;
      }
      const heading = !monies.length || /^total\b/i.test(line) ? sectionOf(line) : undefined;
      if (heading !== undefined && t.length <= 12) { if (/^total\b/i.test(line)) section = 'all'; else section = heading; last = wait = null; return; }
      const m = [...line.matchAll(/(?:^|\s)(\d{3,6})\s?[*^]?\s+(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?)\s+(\$?[\d,]+\.\d{2})(?=\s|$)/g)];
      if (kind === 'bank' && m.length && section !== 'off') { for (const [, no, d, a] of m) { const q = dateAt([{s: d}], 0, dmy); if (q) raw.push({date: q, desc: 'Check ' + no, amt: moneyOf(a), col: 'out', sec: 'out', bal: null}); } return; }
      if (wait && monies.length && follow < 3 && !/\b(total|balance)\b/i.test(line)) { const k = t.findIndex((x) => isMoney(x.s)); push(wait.date, (wait.desc + ' ' + t.slice(0, k).map((x) => x.s).join(' ')).trim(), monies, wait.x); wait = null; follow = 0; return; }
      if (last && !monies.length && follow < 2 && t[0].x >= last.x - 6 && line.length <= 70) { last.more = (last.more || '') + ' ' + line; follow++; return; }
      if (wait) follow++; else last = null; return;
    }
    if (section === 'off') return;
    const pairs = kind === 'bank' && [...line.matchAll(/(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?) (\d{2,6}) ?[*^]? -?\$?([\d,]*\.\d\d)(?= |$)/g)];
    if (pairs?.length && line.replace(/[\d/.,$*^ -]/g, '') === '' && section !== 'in') { for (const [, d, no, a] of pairs) raw.push({date: dateAt([{s: d}], 0, dmy), desc: 'Check ' + no, amt: moneyOf(a), col: 'out', sec: 'out', bal: null}); last = null; return; }
    let i = first.n; const second = dateAt(t, i, dmy); if (second) i += second.n;
    const when = second || first, rest = t.slice(i);
    let e = rest.length; while (e > 0 && !isMoney(rest[e - 1].s)) e--;
    let b = e; while (b > 0 && isMoney(rest[b - 1].s)) b--;
    if (rest.length > 1 && isMoney(rest[0].s) && rest.slice(1).every((x) => !isMoney(x.s))) { rest.push(rest.shift()); b = rest.length - 1; e = rest.length; } // amount printed before the description
    const words = rest.slice(0, b).map((x) => x.s).join(' ');
    if (e === 0) { if (rest.length && /[A-Za-z]{2}/.test(line)) { wait = {date: when, desc: rest.map((x) => x.s).join(' '), x: rest[0].x}; follow = 0; last = null; } return; }
    if (kind === 'bank' && /^\d{2,6}\s?[*^]?$/.test(words) && section !== 'in') { raw.push({date: when, desc: 'Check ' + parseInt(words, 10), amt: moneyOf(rest[b].s), col: 'out', sec: 'out', bal: null}); last = null; return; }
    if (!/[A-Za-z]{2}/.test(words)) return;
    if (rest.slice(0, b).filter((x) => /^\d{1,2}\/\d{1,2}(\/\d{2,4})?$/.test(x.s)).length > 1) return;
    const bal = rest.slice(b, e).at(-1);
    if (/^(beginning|starting|opening|previous|ending|closing) balance/i.test(words)) { const q = moneyOf(bal.s), v = q.neg ? -q.v : q.v; (/^(ending|closing)/i.test(words) ? closes : opens).push(cents(v)); raw.push({mark: cents(v)}); return; }
    push(when, words, rest.slice(b, e), rest[0].x);
  });
  function push(date, desc, ms, x) {
    let amt = null, col = null, bal = null;
    const near = (m) => cols.map((c) => ({c, d: Math.min(Math.abs(c.end - m.end), Math.abs(c.x - m.x), Math.abs((c.x + c.end) / 2 - (m.x + m.end) / 2))})).sort((a, b) => a.d - b.d)[0].c.k;
    if (cols?.length) for (const m of ms) { const k = near(m); if (k === 'bal' && ms.length > 1 || (k === 'bal' && amt)) bal = moneyOf(m.s); else if (!amt) { amt = moneyOf(m.s); col = k === 'amt' || k === 'bal' ? null : k; } }
    if (!amt) { amt = moneyOf(ms[0].s); col = null; bal = ms.length > 1 ? moneyOf(ms.at(-1).s) : null; }
    if (!amt.v) { last = null; return; }
    raw.push(last = {date, desc, amt, col, bal: bal ? (bal.neg ? -bal.v : bal.v) : null, sec: section, x}); follow = 0;
  }
  const dated = (d) => { let y = d.y || ey; if (!d.y && d.m > em) y--; return iso(y, d.m, d.d); };
  const build = (rules) => {
    let prev = null; const rows = [];
    for (const r of raw) {
      if (r.mark !== undefined) { prev = r.mark; continue; }
      const secOut = {in: false, out: true, fee: true, interest: true}[r.sec], full = r.desc;
      const by = {sign: r.amt.neg ? kind === 'bank' : r.amt.plus ? kind !== 'bank' : undefined, col: r.col ? r.col === 'out' : undefined, sec: secOut,
        bal: r.bal !== null && prev !== null ? (Math.abs(prev + r.amt.v - r.bal) < 0.005 ? false : Math.abs(prev - r.amt.v - r.bal) < 0.005 ? true : undefined) : undefined,
        flip: r.amt.neg, word: kind === 'card' ? !(PAY_WORDS.test(full) && /thank you|received|autopay|auto pay|online|mobile|^payment/i.test(full)) : !IN_WORDS.test(full)};
      let out; for (const k of rules) if (by[k] !== undefined) { out = by[k]; break; }
      if (r.bal !== null) prev = r.bal; else if (prev !== null) prev = cents(prev + (out ? -1 : 1) * r.amt.v);
      const fee = r.sec === 'interest' ? 'Interest charged' : r.sec === 'fee' ? 'Fees' : null;
      rows.push({date: dated(r.date), ...classify(kind, out, r.amt.v, full + (r.more || ''), fee && kind === 'card' ? fee : null), ...(kind === 'bank' ? {out} : {})});
      const named = rows.at(-1); if (named.auto) named.merchant = nameOther(full).merchant;
    }
    return rows;
  };
  const tries = kind === 'card' ? [['sign', 'sec', 'word'], ['sec', 'word'], ['flip'], ['sign', 'word']] : [['bal', 'sign', 'col', 'sec', 'word'], ['sign', 'col', 'sec', 'word'], ['col', 'sec', 'word'], ['sec', 'sign', 'word'], ['sign', 'word']];
  const issuer = ISSUERS.map(([re, name]) => ({name, at: text.search(re), n: (text.match(new RegExp(re, 'gi')) || []).length})).filter((x) => x.at >= 0).sort((a, b) => a.at - b.at || b.n - a.n)[0]?.name || '';
  const last4 = lines.filter((l) => !/\.\d\d\b/.test(l.text) && !/^\d/.test(l.text)).map((l) => l.text).join('\n').match(/(?:account|card|member)[^\n]{0,40}?(?:ending (?:in|with)|x{2,}|\*{2,}|•{2,}|\.{3,}|(?:\d{4}|x{4}|\*{4})[ -](?:\d{4}|x{4}|\*{4})[ -](?:\d{4}|x{4}|\*{4})[ -])[-\s]*(\d{4})\b/i)?.[1] || text.match(/account (?:number|no\.?|#)[:\s]*((?:[\dXx*]+[ -]?)*\d{4})(?!\d)/i)?.[1].replace(/\D/g, '').slice(-4) || '';
  const p = {generic: true, kind, issuer, last4, month: end.slice(0, 7), end: closing, sure: !!closing, opens, closes};
  let best = null;
  for (const rules of tries) {
    const rows = build(rules), q = {...p, rows}; let b = balances(q);
    if (kind === 'card' && b.found && !b.ok && rows.length) { // interest or fees that are printed only in the summary
      const own = (n) => rows.some((r) => r.merchant === n), add = [['interest', 'Interest charged'], ['fee', 'Fees']].map(([k, n]) => ({n, v: own(n) ? 0 : Math.max(0, ...extra[k])})).filter((x) => x.v > 0);
      for (const set of [add, ...add.map((x) => [x])]) { const more = [...rows, ...set.map((x) => ({date: end, type: 'expense', amount: x.v, merchant: x.n, description: x.n + ' (from the summary)'}))], z = {...p, rows: more}; if (set.length && balances(z).ok) { q.rows = more; b = {ok: true}; break; } }
    }
    if (b.ok) { best = q; break; } best ||= q;
  }
  if (!best.rows.length) throw {say: "No transactions could be found in this PDF. Most banks also offer a CSV or QFX download of your transactions, and this app can read those."};
  best.title = `${issuer || 'My'} ${kind === 'card' ? 'credit card' : 'account'}${last4 ? ' ending ' + last4 : ''}`;
  return best;
}

/* ---- Truist checking, savings and money market statements: one entry for each account ---- */
function nameTruist(desc) {
  const s = desc.replace(/^(RECURRING )?INTERNET PAYMENT\s+/i, '').replace(/^(TRUIST )?(DEBIT CARD|CHECK ?CARD|POS)\s+((RECURRING|PIN)\s+)?(PURCHASE|PYMT|PMT|PAYMENT|REFUND|RETURN|CREDIT)(-PIN)?\s+/i, '').replace(/^AUTOPAY\s+/i, '')
    .replace(/^((AUTO|UTIL|WEB|ONLINE|ELECT?|LOAN|BILL|MORTG|MTG|INS(UR)?)[_ ]?(PYMTS?|PMTS?|PAY|PAYMENT|PREM)|PAYMENTS?|CLAIM PMNT|PN PMTS\/CR|GOVT PMTS|PAYROLL|DIR(ECT)? DEP|WEB PAY)\s+/i, '').replace(/^[A-Z]?\d{6,}\s+/, '')
    .replace(/^\d\d-\d\d(-\d\d)?\s+/, '').replace(/\s+\d\d-\d\d(-\d\d)?\b.*$/, '').replace(/\s+[A-Z]{0,2}\d{6,}.*$/, '').replace(/\s+\d{4}(\s+[A-Z' -]+)?$/, '').replace(/\b(\w+)\s+\1$/i, '$1').replace(/\b(?:[A-Z][a-z]+){3,}\b/g, (m) => m.replace(/([a-z])([A-Z])/g, '$1 $2'));
  return nameOther(s.trim() || desc);
}
function parseTruist(lines) {
  if (!lines.some((l) => /truist/i.test(l.text)) || !lines.some((l) => /^Your previous balance as of/i.test(l.text))) return null;
  const V = '([-−]?\\s?\\$?\\s?[-−]?\\s?[\\d,]*\\.\\d\\d)', val = (s) => { const v = moneyOf(s); return v.neg ? -v.v : v.v; }, accounts = [];
  const summary = (re, t) => { const m = t.match(new RegExp(re.source + '[^\\d$=+−-]*[=+]?\\s*' + V, 'i')); return m ? val(m[1]) : null; };
  let head = null, a = null, sec = null, last = null;
  for (const l of lines) {
    const t = l.text, h = t.match(/^\S{0,2}\s?(.*[A-Z].*?)\s(\d{10,16})(\s\(continued\))?$/); let m;
    if (h && !/^\d|^TN /.test(t)) { head = h[2]; last = null; if (h[3]) a = accounts.find((x) => x.number === head) || a; else sec = null; continue; }
    if ((m = t.match(/^Your previous balance as of \d\d\/\d\d\/\d{4}/i))) { const open = val((t.slice(m[0].length).match(new RegExp(V)) || [])[1] || 'x'); accounts.push(a = {number: head || '', open, close: NaN, end: '', want: {}, rows: []}); sec = 'summary'; last = null; continue; }
    if (!a) continue;
    if ((m = t.match(/^Your new balance as of (\d\d)\/(\d\d)\/(\d{4})/i))) { a.end = `${m[3]}-${m[1]}-${m[2]}`; a.close = val((t.slice(m[0].length).match(new RegExp(V)) || [])[1] || 'x'); sec = null; continue; }
    if (sec === 'summary') { // the account's own totals, by section
      for (const [k, re] of [['checks', /^Checks/], ['out', /^Other withdrawals, debits and service charges/], ['in', /^Deposits, credits and interest/]]) { const v = summary(re, t); if (v !== null) a.want[k] = Math.abs(v); }
      continue;
    }
    if (/^Total\b/i.test(t)) { sec = last = null; continue; }
    if (/^Checks$/i.test(t)) { sec = 'checks'; last = null; continue; }
    if (/^(Other )?withdrawals, debits/i.test(t)) { sec = 'out'; last = null; continue; }
    if (/^Deposits, credits/i.test(t)) { sec = 'in'; last = null; continue; }
    if (!sec) continue;
    if (sec === 'checks') { for (const c of t.matchAll(/(\d\d)\/(\d\d) \*? ?(\d+) ?\*? \$?([\d,]*\.\d\d)/g)) a.rows.push({md: [c[1], c[2]], sec, amount: num(c[4]), description: 'Check ' + c[3]}); continue; }
    if ((m = t.match(/^(\d\d)\/(\d\d) (.+?) \$?([\d,]*\.\d\d)$/))) { a.rows.push(last = {md: [m[1], m[2]], sec, amount: num(m[4]), description: m[3], x: l.cols[1]}); continue; }
    if (last && Math.abs(l.x - last.x) < 6 && t.length < 90 && !/^(continued|DATE\b)/i.test(t)) last.description += ' ' + t; else last = null;
  }
  const done = accounts.filter((x) => x.end && x.rows.length).map((x) => {
    const [y, em] = x.end.split('-').map(Number), sum = (s) => cents(x.rows.filter((r) => r.sec === s).reduce((n, r) => n + r.amount, 0)), last4 = x.number.slice(-4);
    const rows = x.rows.map((r) => {
      const out = r.sec !== 'in', q = classify('bank', out, r.amount, r.description), named = q.merchant && (q.type === 'transfer' || q.unlisted) ? {} : /^interest payment$/i.test(r.description) ? {merchant: 'Truist interest', auto: undefined} : r.sec === 'checks' ? {} : nameTruist(r.description);
      const row = {date: iso(y - (+r.md[0] > em ? 1 : 0), r.md[0], r.md[1]), ...q, ...named, out}; if (!named.auto && named.merchant) delete row.auto; return row;
    }).sort((p, q) => p.date < q.date ? -1 : p.date > q.date ? 1 : 0);
    const checks = [['Checks', 'checks'], ['Withdrawals', 'out'], ['Deposits', 'in']].filter(([, k]) => k in x.want || sum(k)).map(([label, k]) => [label, sum(k), x.want[k] ?? NaN]);
    checks.push(['New balance', cents(x.open - sum('checks') - sum('out') + sum('in')), x.close]);
    return {id: `truist-${last4 || 'account'}-${x.end}`, title: `Truist account${last4 ? ' ending ' + last4 : ''}`, issuer: 'Truist', kind: 'bank', month: x.end.slice(0, 7), rows, checks, opens: [x.open], closes: [x.close]};
  });
  return done.length ? done : null;
}

/* ---- CSV and OFX/QFX downloads, one entry for each month in the file ---- */
function byMonth(rows, meta) {
  rows.sort((a, b) => a.date < b.date ? -1 : a.date > b.date ? 1 : 0);
  return [...new Set(rows.map((r) => r.date.slice(0, 7)))].map((month) => ({generic: true, download: true, sure: true, month, ...meta, rows: rows.filter((r) => r.date.startsWith(month))}));
}
function parseCsvText(text) {
  const head = text.slice(0, 2000), sep = [',', ';', '\t'].sort((a, b) => head.split(b).length - head.split(a).length)[0], rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) { const c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += c; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === sep) { row.push(cell.trim()); cell = ''; } else if (c === '\n') { row.push(cell.trim()); rows.push(row); row = []; cell = ''; } else if (c !== '\r') cell += c; }
  if (cell || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some(Boolean));
}
function parseCsv(text, file) {
  const no = () => { throw {say: "This CSV has no date, description and amount columns the app recognizes, so nothing was read from it."}; };
  const all = parseCsvText(text.replace(/^\uFEFF/, ''));
  if (all.length && all[0].length > 2 && /^\d{1,4}[/-]\d{1,2}[/-]\d{1,4}$/.test(all[0][0]) && /^-?\$?[\d,]+\.\d\d$/.test(all[0][1])) all.unshift(['Date', 'Amount', ...all[0].slice(2).map((x, i, a) => i === a.length - 1 ? 'Description' : '')]); // no header row: date, amount, then the description last
  const find = (h, ...res) => { for (const re of res) { const i = h.findIndex((x) => re.test(x)); if (i >= 0) return i; } return -1; };
  const hi = all.slice(0, 25).findIndex((r) => r.some((x) => /date/i.test(x)) && r.some((x) => /amount|debit|credit|withdraw|deposit/i.test(x))); if (hi < 0) no();
  const h = all[hi], cDate = find(h, /^(post(ed|ing)?|posted) ?date/i, /^date$/i, /transaction date|trans\.? date/i, /date/i), cDesc = find(h, /^((original|full) )?description$/i, /merchant|payee|^name$/i, /description|details|memo|narrative/i), cAmt = find(h, /^amount/i, /amount(?!.*(debit|credit))/i), cOut = find(h, /debit|withdraw|money out/i), cIn = find(h, /credit(?! ?card)|deposit|money in/i), cType = find(h, /^(transaction )?type$/i, /debit\/credit|cr\/dr/i);
  if (cDate < 0 || cDesc < 0 || (cAmt < 0 && (cOut < 0 || cIn < 0))) no();
  const body = all.slice(hi + 1), dmy = body.some((r) => { const m = r[cDate]?.match(/^(\d{1,2})[/-](\d{1,2})[/-]/); return m && +m[1] > 12; }), num = (s) => { const v = Number(String(s || '').replace(/[^\d.]/g, '')); return {v, neg: /[-−(]/.test(s || '')}; };
  const got = [];
  for (const r of body) {
    const d = dateAt((r[cDate] || '').replace(/T.*$/, '').replace(/ \d+:.*$/, '').replace(/,/g, '').split(' ').map((s) => ({s})), 0, dmy); if (!d?.y) continue;
    let v, signed; const split = cAmt < 0 || (cOut >= 0 && cIn >= 0 && cOut !== cType);
    if (split) { const o = num(r[cOut]), i = num(r[cIn]); if (o.v) { v = o.v; signed = -1; } else { v = i.v; signed = 1; } }
    else { const a = num(r[cAmt]); v = a.v; signed = a.neg ? -1 : 1; if (cType >= 0 && !a.neg && /^(debit|dr|withdrawal|sale|purchase)$/i.test(r[cType])) signed = -1; }
    if (v) got.push({date: iso(d.y, d.m, d.d), desc: r[cDesc] || r.find((x, i) => i !== cDate && i !== cAmt && /[a-z]{3} ?[a-z]{3}/i.test(x)) || 'No description', v, signed, split});
  }
  if (!got.length) no();
  const kind = /card|visa|amex|credit(?! ?union)/i.test(file) || /card no|card member|\bcategory\b/i.test(h.join(' ')) && got.some((g) => PAY_WORDS.test(g.desc) && /thank you|autopay|auto pay|mobile pymt|internet payment|online payment/i.test(g.desc)) ? 'card' : 'bank';
  // Banks disagree about the sign of a card purchase. A payment received has the other sign. With none in the file, purchases are the larger group.
  const paid = got.find((g) => PAY_WORDS.test(g.desc) && /thank you|autopay|auto pay|mobile|internet|online/i.test(g.desc)), minus = got.filter((g) => g.signed < 0).length;
  const flip = kind === 'card' && !got[0].split && (paid ? paid.signed < 0 : minus < got.length / 2);
  const issuer = ISSUERS.find(([re]) => re.test(file.replace(/[_-]/g, ' ')))?.[1] || '';
  return byMonth(got.map((g) => { const out = flip ? g.signed > 0 : g.signed < 0; return {date: g.date, ...classify(kind, out, g.v, g.desc), ...(kind === 'bank' ? {out} : {})}; }), {kind, issuer, last4: '', title: `${issuer || 'My'} ${kind === 'card' ? 'credit card' : 'account'}`});
}
function parseOfx(text) {
  const tag = (s, t) => s.match(new RegExp('<' + t + '>([^<\\r\\n]*)', 'i'))?.[1].trim().replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>') || '', kind = /<CCSTMTRS>/i.test(text) ? 'card' : 'bank', last4 = tag(text, 'ACCTID').replace(/\D/g, '').slice(-4), org = tag(text, 'ORG'), issuer = ISSUERS.find(([re]) => re.test(org))?.[1] || org.slice(0, 40), rows = [];
  for (const b of text.split(/<STMTTRN>/i).slice(1)) {
    const d = tag(b, 'DTPOSTED'), a = Number(tag(b, 'TRNAMT').replace(/,/g, '')), name = tag(b, 'NAME'), memo = tag(b, 'MEMO'), desc = [name, memo !== name && memo].filter(Boolean).join(' ') || tag(b, 'TRNTYPE');
    if (!/^\d{8}/.test(d) || !a) continue;
    const row = {date: iso(d.slice(0, 4), +d.slice(4, 6), +d.slice(6, 8)), ...classify(kind, a < 0, Math.abs(a), desc), ...(kind === 'bank' ? {out: a < 0} : {})}; if (row.auto && name) row.merchant = nameOther(name).merchant; rows.push(row);
  }
  if (!rows.length) throw {say: 'No transactions were found in this file.'};
  return byMonth(rows, {kind, issuer, last4, title: `${issuer || 'My'} ${kind === 'card' ? 'credit card' : 'account'}${last4 ? ' ending ' + last4 : ''}`});
}
const idFor = (p) => p.generic && p.end?.startsWith(p.month) ? idFor({...p, end: null}) + p.end.slice(7) : p.generic ? `${`${p.title} ${p.kind} ${p.download ? 'download' : ''}`.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 80)}-${p.month}` : p.id;
