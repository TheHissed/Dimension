// The picture beside a merchant: the person's own choice first, then a known logo, then a plain shop sign.
// Everything is in the app, so no merchant name is ever looked up online.
const plain = (s) => s.toLowerCase().replace(/['’.]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const LOGO_NAMES = new Map(Object.entries(LOGOS).flatMap(([k, [name, other]]) => [name, name.replace(/\+/g, ' plus'), ...other.split(',')].filter(Boolean).map((n) => [plain(n), k])));
// Words that may follow a known name. Anything else means another shop, such as "Apple Valley Market".
const TAIL = /^(\w*\d\w*|com|inc|llc|co|corp|the|store|stores|shop|online|card|credit|payment|autopay|pharmacy|fuel|gas|mobile|app|purchase|subscription|pizza|coffee|restaurant|supermarket|supermarkets|market|us|usa|bill|help|plus|member|membership)$/;
function logoOf(name) {
  const full = plain(name.split(/:\s/)[0]), words = full.split(' ');
  for (let n = words.length; n > 0; n--) { const k = LOGO_NAMES.get(words.slice(0, n).join(' ')); if (k && words.slice(n).every((w) => TAIL.test(w))) return k; }
  return null;
}
const SHOP_SIGN = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#7a76a8" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round"><path d="M4 10v10h16V10M3 9l2-5h14l2 5a3 3 0 0 1-6 0 3 3 0 0 1-6 0 3 3 0 0 1-6 0zM10 20v-5h4v5"/></svg>';
const svgUrl = (s) => 'data:image/svg+xml,' + encodeURIComponent(s);
const goodIcon = (v) => typeof v === 'string' && (v === 'none' || /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]{20,200000}$/.test(v) || (/^logo:/.test(v) && Object.hasOwn(LOGOS, v.slice(5))) || /^emoji:.{1,16}$/su.test(v));
// Null when the person wants no icon for this merchant.
function iconEl(name, mine, small) {
  if (mine === 'none') return null;
  const v = goodIcon(mine) ? mine : null, k = v ? v.startsWith('logo:') && v.slice(5) : logoOf(name), cls = 'logo' + (small ? ' small' : '');
  if (v?.startsWith('emoji:')) { const s = document.createElement('span'); s.className = cls; s.textContent = v.slice(6); s.setAttribute('aria-hidden', 'true'); return s; }
  const i = document.createElement('img'); i.className = cls + (v || k ? '' : ' none'); i.alt = ''; i.src = k ? svgUrl(LOGOS[k][2]) : v || svgUrl(SHOP_SIGN); return i;
}
// Shrinks a chosen photo so that backups stay small.
async function photoIcon(file) {
  const url = URL.createObjectURL(file);
  try {
    const i = new Image(); i.src = url; await i.decode();
    const c = document.createElement('canvas'), k = 120 / Math.max(i.naturalWidth || 120, i.naturalHeight || 120); c.width = Math.max(1, Math.round((i.naturalWidth || 120) * k)); c.height = Math.max(1, Math.round((i.naturalHeight || 120) * k));
    c.getContext('2d').drawImage(i, 0, 0, c.width, c.height); return c.toDataURL('image/png');
  } finally { URL.revokeObjectURL(url); }
}
const SYMBOLS = [...'🛒🍔🍕🌮🍣🥗☕🍺🍩🍦🏋🧘🎮🎬🎵🎟📚🎁👕👟💍💄💇🧴💊🏥🦷🐶🐾🌷🏠🔨🔌🛋🧹🚗⛽🔧🅿🚌✈🏨🏖⛳🎣⛪🏛🏫📱💻📦✉💵🏦💳🧾💡💧🔥🌐🛡❤⭐'];
