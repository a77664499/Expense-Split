export function getLocalIsoDate(date = new Date()) {
  const d = date instanceof Date ? date : new Date(date);
  if (Number.isNaN(d.getTime())) return '';
  const year = String(d.getFullYear());
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function formatLocalDate(value) {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
    if (!trimmed) return '';
  }
  if (value === null || value === undefined) return '';
  return getLocalIsoDate(value);
}

export function normalizeSafeHttpUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || /\s/.test(trimmed)) return '';

  let candidate = trimmed;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) {
    if (!/^https?:/i.test(trimmed)) return '';
  } else if (trimmed.startsWith('//')) {
    candidate = `https:${trimmed}`;
  } else {
    candidate = `https://${trimmed}`;
  }

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return '';
    if (!parsed.hostname || !parsed.hostname.includes('.') || /\s/.test(parsed.hostname)) {
      return '';
    }
    return parsed.href;
  } catch {
    return '';
  }
}

function maskToken(token) {
  const s = String(token || '');
  const len = s.length;
  if (len <= 2) return '*'.repeat(len);
  if (len <= 5) return `${s.slice(0, 1)}***${s.slice(-1)}`;
  if (len <= 7) return `${s.slice(0, 2)}***${s.slice(-2)}`;
  return `${s.slice(0, 2)}****${s.slice(-2)}`;
}

export function maskPaymentValue(raw, kind = 'fps') {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';

  if (kind === 'payme') {
    let parsed = null;
    try {
      parsed = new URL(trimmed);
    } catch {
      const normalized = normalizeSafeHttpUrl(trimmed);
      if (normalized) {
        try {
          parsed = new URL(normalized);
        } catch {
          parsed = null;
        }
      }
    }
    if (!parsed) return maskToken(trimmed);
    const pathPart = parsed.pathname.replace(/^\/+|\/+$/g, '');
    return pathPart ? `${parsed.hostname}/${maskToken(pathPart)}` : parsed.hostname;
  }

  const atIdx = trimmed.indexOf('@');
  if (atIdx !== -1) {
    const local = trimmed.slice(0, atIdx);
    const domain = trimmed.slice(atIdx + 1);
    return `${maskToken(local)}@${domain}`;
  }
  return maskToken(trimmed);
}

export function formatLocalDateTime(iso) {
  const raw = String(iso || '');
  if (!raw) return '';
  try {
    const d = new Date(raw);
    if (Number.isNaN(d.getTime())) {
      return raw.slice(5, 16).replace('T', ' ');
    }
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const dd = String(d.getDate()).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${mm}-${dd} ${hh}:${min}`;
  } catch {
    return raw.slice(5, 16).replace('T', ' ');
  }
}

