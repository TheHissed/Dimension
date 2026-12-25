// Turns the text lines of a statement PDF into rows. No page code here.
// A row is {date, merchant, type: revenue|expense|transfer, amount, description, unlisted?, auto?}.
// Expenses are positive and refunds negative. `unlisted` names a card that was paid but whose purchases are elsewhere.
const PDFJS = './';
const RULES = [[/KROGER/i, 'Kroger'], [/STEAM ?(GAMES|PURCHASE)/i, 'Steam'], [/BEST BUY/i, 'Best Buy'],
  [/VITAMIN SHOPPE/i, 'The Vitamin Shoppe'], [/\bCVS/i, 'CVS Pharmacy'],
  [/SUPERCELL/i, 'Supercell Store'], [/AMAZON|AMZN/i, 'Amazon'], [/CRUNCHYROLL/i, 'Crunchyroll'],
  [/APPLE\.COM/i, 'Apple'], [/AMC THEATRE/i, 'AMC Theatres'], [/RECREATION\.GOV/i, 'Recreation.gov'],
  [/DISCORD/i, 'Discord'], [/YOUTUBE/i, 'YouTube'], [/ETSY/i, 'Etsy'], [/DISNEY/i, 'Disney+'],
  [/CREDIT DIVIDEND/i, 'ECU dividends'], [/NETFLIX/i, 'Netflix'], [/SPOTIFY/i, 'Spotify'], [/WAL-?MART|WM SUPERCENTER/i, 'Walmart'], [/\bTARGET\b/i, 'Target']];
const CARDS = [[/CAPITAL ONE/i, 'Capital One'], [/\bDISCOVER\b/i, 'Discover'], [/\bAMEX\b|AMERICAN EXPRESS/i, 'American Express'],
  [/CHASE (CREDIT|CARD)/i, 'Chase'], [/CITI ?(CARD|BANK)/i, 'Citi'], [/SYNCHRONY|SYNCB/i, 'Synchrony'], [/BARCLAY/i, 'Barclays']];
const cents = (x) => Math.round(x * 100) / 100;
const num = (s) => Number(s.replace(/[$,+]/g, ''));
const pad = (n) => String(n).padStart(2, '0');

function nameOf(desc) {
  const cash = desc.match(/CASH APP\*\s*([A-Z]+ [A-Z]+)/i);
  const title = (s) => s.toLowerCase().replace(/(^|[\s&-])([a-z])/g, (m) => m.toUpperCase());
  if (cash) return {merchant: 'Cash App: ' + title(cash[1])};
  for (const [re, name] of RULES) if (re.test(desc)) return {merchant: name};
  // No rule: tidy the printed name. The person can change it before saving.
  const s = desc.replace(/^(POS|EXT)? ?(W\/D|DEPOSIT)\s+/i, '').replace(/^(PAYPAL|PP|SQ|TST|SP|WL|FS)\s*\*\s*/i, '').replace(/^SP /, '')
    .replace(/\s+\(?\d{3}\)?-?\d{3}-?\d{4}.*$/, '').replace(/\s*#\s*\d+.*$/, '').replace(/,\s*[A-Z]{2}$/, '').replace(/\s+\S+\s+[A-Z]{2}US$/, '').trim();
  return {merchant: title(s || desc).slice(0, 60), auto: true};
}

async function readPdf(file) {
  if (!window.pdfjsLib) await new Promise((ok, no) => {
    const s = document.createElement('script'); s.src = PDFJS + 'pdf.min.js'; s.onload = ok; s.onerror = () => { s.remove(); no({say: "The PDF reader couldn't be loaded. Check your connection and try again."}); };
    document.head.append(s);
  });
  pdfjsLib.GlobalWorkerOptions.workerSrc = PDFJS + 'pdf.worker.min.js';
  let doc;
  try { doc = await pdfjsLib.getDocument({data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false}).promise; }
  catch (e) { throw {say: e?.name === 'PasswordException' ? 'This PDF is locked with a password. Save an unlocked copy and add that.' : "This file couldn't be opened as a PDF."}; }
  const lines = [];
  for (let p = 1; p <= doc.numPages; p++) {
    const items = (await (await doc.getPage(p)).getTextContent()).items.filter((i) => i.str.trim());
    const rows = [];
    for (const i of items) {
      const x = i.transform[4], y = i.transform[5];
      let r = rows.find((r) => Math.abs(r.y - y) < 2.5);
      if (!r) rows.push(r = {y, parts: []});
      r.parts.push({x, end: x + i.width, s: i.str});
    }
    for (const r of rows.sort((a, b) => b.y - a.y)) {
      r.parts.sort((a, b) => a.x - b.x);
      let text = '', end = null;
      for (const q of r.parts) { text += (end === null || q.x - end < 0.8 ? '' : ' ') + q.s; end = q.end; }
      lines.push({text: text.replace(/\s+/g, ' ').trim(), x: r.parts[0].x, cols: r.parts.map((q) => q.x), parts: r.parts});
    }
  }
  if (lines.length < 5) throw {say: "This PDF is a scan or photo, so it has no text the app can read. Download the statement from your bank's website instead, as a PDF, CSV or QFX file."};
  return lines;
}

function parseEcuCard(lines) {
  const text = lines.map((l) => l.text).join('\n');
  const end = text.match(/thru (\d\d)\/(\d\d)\/(\d{4})/), month = +end[1], year = +end[3], rows = [];
  for (const {text: line} of lines) {
    const m = line.match(/^\d\d\/\d\d (\d\d)\/(\d\d) (.+?) (-?[\d,]+\.\d\d)$/);
    if (!m) continue;
    const description = m[3].replace(/\s*\(\d{4}\)/, ''), amount = num(m[4]);
    const date = `${year - (+m[1] > month ? 1 : 0)}-${m[1]}-${m[2]}`; // posting date, so months match the statement
    if (/^Payment/i.test(description)) rows.push({date, merchant: 'ECU card payment', type: 'transfer', amount, description});
    else {
      const same = /^Paid With Points/i.test(description) && rows.filter((r) => r.type === 'expense' && r.amount === -amount).at(-1);
      rows.push({date, type: 'expense', amount, description, ...(same ? {merchant: same.merchant} : nameOf(description))});
    }
  }
  const sum = (f) => cents(rows.filter(f).reduce((s, r) => s + r.amount, 0));
  const money = (re) => { const m = text.match(re); return m ? num(m[1]) : NaN; };
  const checks = [
    ['Purchases', sum((r) => r.type === 'expense' && r.amount > 0), money(/Purchases ([+-]?\$[\d,]+\.\d\d)/)],
    ['Payments', sum((r) => r.type === 'transfer'), money(/Payments ([+-]?\$[\d,]+\.\d\d)/)],
    ['Credits', sum((r) => r.type === 'expense' && r.amount < 0), money(/Other Credits\/Payments ([+-]?\$[\d,]+\.\d\d)/)]];
  for (const [label, re] of [['Fees', /Miscellaneous\/Fees ([+-]?\$[\d,]+\.\d\d)/], ['Interest', /Interest Charged ([+-]?\$[\d,]+\.\d\d)/], ['Cash advances', /Cash Advances\/Balance Transfers ([+-]?\$[\d,]+\.\d\d)/]]) {
    const v = money(re); if (v) checks.push([label + ' (not itemized)', 0, v]);
  }
  return {id: `ecu-card-${year}-${pad(month)}`, title: 'ECU credit card', issuer: 'ECU', kind: 'card', month: `${year}-${pad(month)}`, rows, checks};
}

function parseEcuBank(lines) {
  const text = lines.map((l) => l.text).join('\n');
  const end = text.match(/Statement Date: (\d\d)\/\d\d\/(\d{4})/), month = +end[1], year = +end[2], rows = [], ends = [];
  let balance = null, last = null, bad = 0;
  for (const l of lines) {
    const m = l.text.match(/^(\d\d)-(\d\d) (.+?) (?:(-?[\d,]+\.\d\d) )?(-?[\d,]+\.\d\d)$/);
    if (!m) {
      if (last && Math.abs(l.x - last.x) < 4 && l.text.length < 60) last.row.description += ' ' + l.text;
      last = null; continue;
    }
    const after = num(m[5]), description = m[3];
    if (/^Starting Balance/i.test(description)) { if (balance !== null) ends.push(balance); balance = after; last = null; continue; }
    if (m[4] === undefined || balance === null) { bad++; continue; }
    const amount = num(m[4]);
    if (cents(balance + amount) !== after) bad++;
    balance = after;
    const date = `${year - (+m[1] > month ? 1 : 0)}-${m[1]}-${m[2]}`, card = amount < 0 && !/^POS/i.test(description) && CARDS.find(([re]) => re.test(description));
    let row;
    if (/Pmt to \*\d+/i.test(description)) row = {date, merchant: 'ECU card payment', type: 'transfer', amount: -amount, description: 'Payment to ECU credit card'};
    else if (/\b(transfer|xfer)\b/i.test(description) && /\b(share|savings|checking)\b/i.test(description)) row = {date, merchant: 'Transfer between accounts', type: 'transfer', amount: -amount, description};
    else if (card) row = {date, merchant: card[1] + ' card payment', type: 'expense', amount: -amount, description, unlisted: card[1]};
    else if (amount < 0 || /^POS\b/i.test(description)) row = {date, type: 'expense', amount: -amount, description, ...nameOf(description)};
    else row = {date, type: 'revenue', amount, description, ...nameOf(description)};
    rows.push(row);
    last = {row, x: l.cols.find((x) => x > l.x + 20) ?? l.x};
  }
  if (balance !== null) ends.push(balance);
  const total = text.match(/TOTAL ACCOUNTS \$?([\d,]+\.\d\d)/);
  const checks = [['Ending balance', cents(ends.reduce((a, b) => a + b, 0)), total ? num(total[1]) : NaN], ['Lines that break the running balance', bad, 0]];
  return {id: `ecu-accounts-${year}-${pad(month)}`, title: 'ECU accounts', issuer: 'ECU', kind: 'bank', month: `${year}-${pad(month)}`, rows, checks};
}

function parseKnown(lines) {
  const text = lines.map((l) => l.text).join('\n');
  if (!/ecu\.org/i.test(text)) return null;
  if (/Posting Number:/.test(text) && /thru \d\d\/\d\d\/\d{4}/.test(text)) return parseEcuCard(lines);
  if (/TOTAL ACCOUNTS/.test(text) && /Statement Date: \d\d\/\d\d\/\d{4}/.test(text)) return parseEcuBank(lines);
  return null;
}
