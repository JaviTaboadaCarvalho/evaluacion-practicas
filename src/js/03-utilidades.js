/* ------------------------- Utilidades ------------------------- */

// Versión de la app (la sustituye scripts/build.js desde version.json).
const APP_VERSION_NAME = '@@APP_VERSION_NAME@@';
const APP_VERSION_CODE = Number('@@APP_VERSION_CODE@@');

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));

function esc(value) {
  return String(value == null ? '' : value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function uid(prefix) {
  return (prefix || 'id') + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

function safeId(value) {
  return String(value == null ? '' : value).replace(/[^A-Za-z0-9_-]/g, '').slice(0, 80);
}

function uniqueId(candidate, used) {
  const base = candidate || uid('id');
  let id = base;
  let n = 2;
  while (used.has(id)) {
    id = base + '-' + n;
    n += 1;
  }
  used.add(id);
  return id;
}

function permitOptions(current) {
  const list = PERMITS.slice();
  const value = String(current == null ? '' : current);
  if (value && list.indexOf(value) === -1) list.push(value);
  return list;
}

function clamp(n, min, max) {
  return Math.min(max, Math.max(min, n));
}

function mean(values) {
  const list = values.filter((v) => typeof v === 'number' && !isNaN(v));
  return list.length ? list.reduce((a, b) => a + b, 0) / list.length : null;
}

function normalizeText(str) {
  return String(str == null ? '' : str)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function initials(name) {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
}

function avatarClass(name) {
  let hash = 0;
  const str = String(name || '');
  for (let i = 0; i < str.length; i++) hash = (hash * 31 + str.charCodeAt(i)) % 9973;
  return 'c' + ((hash % 6) + 1);
}

function pad2(n) {
  const value = String(n);
  return value.length >= 2 ? value : '0' + value;
}

function localISO(date) {
  const d = date || new Date();
  return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
}

function todayISO() {
  return localISO(new Date());
}

function isoDaysAgo(days) {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() - days);
  return localISO(d);
}

function parseDate(value) {
  if (!value) return null;
  const iso = String(value).slice(0, 10);
  const d = new Date(iso + 'T12:00:00');
  return isNaN(d.getTime()) ? null : d;
}

function relDays(value) {
  const d = parseDate(value);
  if (!d) return null;
  const now = new Date();
  now.setHours(12, 0, 0, 0);
  return Math.round((now.getTime() - d.getTime()) / 86400000);
}

const DATE_SHORT = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' });
const DATE_LONG = new Intl.DateTimeFormat('es-ES', { weekday: 'long', day: 'numeric', month: 'long' });
const DATE_FULL = new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short', year: 'numeric' });

function capFirst(str) {
  const s = String(str || '');
  return s ? s.charAt(0).toUpperCase() + s.slice(1) : s;
}

function fmtDate(value, style) {
  const d = parseDate(value);
  if (!d) return '—';
  if (style === 'long') return capFirst(DATE_LONG.format(d));
  if (style === 'full') return DATE_FULL.format(d);
  return DATE_SHORT.format(d);
}

function fmtRelative(value) {
  const days = relDays(value);
  if (days === null) return '—';
  if (days === 0) return 'hoy';
  if (days === 1) return 'ayer';
  if (days > 1 && days < 7) return 'hace ' + days + ' días';
  return fmtDate(value);
}

function fmtRelativeOrDate(value) {
  const days = relDays(value);
  if (days === null) return '—';
  if (days >= 0 && days < 7) return fmtRelative(value);
  return fmtDate(value, 'full');
}

function fmtDuration(min) {
  const m = Number(min) || 0;
  if (m < 60) return m + ' min';
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return h + ' h' + (rest ? ' ' + rest + ' min' : '');
}

function fmtHours(minutes) {
  const h = (Number(minutes) || 0) / 60;
  return h.toLocaleString('es-ES', { maximumFractionDigits: 1 }) + ' h';
}

function fmtPct(value) {
  return value == null ? '—' : Math.round(value) + '%';
}

function phoneDigits(phone) {
  return String(phone || '').replace(/[^\d+]/g, '');
}

function whatsappHref(phone) {
  let digits = String(phone || '').replace(/\D/g, '');
  if (!digits) return '';
  if (digits.indexOf('00') === 0) digits = digits.slice(2);
  else if (digits.length === 9) digits = '34' + digits;
  return digits ? 'https://wa.me/' + digits : '';
}

function formatPhone(phone) {
  const digits = String(phone || '').replace(/\D/g, '');
  if (digits.length === 9) return digits.slice(0, 3) + ' ' + digits.slice(3, 6) + ' ' + digits.slice(6);
  return String(phone || '');
}

function plural(n, one, many) {
  return n + ' ' + (n === 1 ? one : many);
}

function truncate(str, len) {
  const s = String(str || '');
  return s.length > len ? s.slice(0, len - 1) + '…' : s;
}

function utf8ToBase64(text) {
  const str = String(text == null ? '' : text);
  let bytes;
  if (typeof TextEncoder === 'function') {
    bytes = new TextEncoder().encode(str);
  } else {
    const encoded = unescape(encodeURIComponent(str));
    bytes = new Uint8Array(encoded.length);
    for (let i = 0; i < encoded.length; i += 1) bytes[i] = encoded.charCodeAt(i);
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(base64) {
  const raw = String(base64 == null ? '' : base64).replace(/\s+/g, '');
  if (!raw) return new Uint8Array(0);
  const binary = atob(raw);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function decodeUtf8Bytes(bytes) {
  if (typeof TextDecoder === 'function') return new TextDecoder('utf-8').decode(bytes);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  try {
    return decodeURIComponent(escape(binary));
  } catch (err) {
    return binary;
  }
}

function decodeUtf16Bytes(bytes, littleEndian) {
  let out = '';
  const len = bytes.length - (bytes.length % 2);
  for (let i = 0; i < len; i += 2) {
    const code = littleEndian
      ? bytes[i] | (bytes[i + 1] << 8)
      : (bytes[i] << 8) | bytes[i + 1];
    out += String.fromCharCode(code);
  }
  return out;
}

function decodeBackupBytes(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input || []);
  if (!bytes.length) return '';
  if (bytes.length >= 3 && bytes[0] === 0xEF && bytes[1] === 0xBB && bytes[2] === 0xBF) {
    return decodeUtf8Bytes(bytes.subarray(3));
  }
  if (bytes.length >= 2 && bytes[0] === 0xFF && bytes[1] === 0xFE) {
    return decodeUtf16Bytes(bytes.subarray(2), true);
  }
  if (bytes.length >= 2 && bytes[0] === 0xFE && bytes[1] === 0xFF) {
    return decodeUtf16Bytes(bytes.subarray(2), false);
  }
  if (bytes.length >= 4 && bytes.length % 2 === 0) {
    let evenZeros = 0;
    let oddZeros = 0;
    const sample = Math.min(bytes.length, 512);
    for (let i = 0; i < sample; i += 2) {
      if (bytes[i] === 0) evenZeros += 1;
      if (bytes[i + 1] === 0) oddZeros += 1;
    }
    const pairs = sample / 2;
    if (oddZeros > pairs * 0.3 && evenZeros < pairs * 0.05) return decodeUtf16Bytes(bytes, true);
    if (evenZeros > pairs * 0.3 && oddZeros < pairs * 0.05) return decodeUtf16Bytes(bytes, false);
  }
  return decodeUtf8Bytes(bytes);
}

function base64ToUtf8(base64) {
  return decodeBackupBytes(base64ToBytes(base64));
}

function hasNativeFileSave() {
  return Boolean(window.AndroidBackup && typeof window.AndroidBackup.saveFile === 'function');
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const idx = result.indexOf(',');
      resolve(idx >= 0 ? result.slice(idx + 1) : '');
    };
    reader.onerror = () => reject(new Error('No se pudo leer el archivo'));
    reader.readAsDataURL(blob);
  });
}

function downloadFile(filename, content, mime) {
  const type = mime || 'application/json';
  // En la app Android se usa el selector de archivos del sistema (SAF) para
  // que la descarga funcione también dentro del WebView.
  if (hasNativeFileSave()) {
    try {
      window.AndroidBackup.saveFile(filename, type, utf8ToBase64(content));
      return true;
    } catch (err) {
      console.warn('El guardado nativo no está disponible; se usa la descarga web.', err);
    }
  }
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
  return false;
}

