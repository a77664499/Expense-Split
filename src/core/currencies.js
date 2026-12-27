import { getLocalIsoDate } from './utils.js';

export const CURRENCIES = {
  HKD: { code: 'HKD', symbol: 'HK$', decimals: 2, defaultRateToHKD: 1, apiCode: 'hkd', nameZh: '港幣', nameEn: 'HK Dollar' },
  RMB: { code: 'RMB', symbol: '¥', decimals: 2, defaultRateToHKD: 1.08, apiCode: 'cny', nameZh: '人民幣', nameEn: 'Chinese Yuan' },
  JPY: { code: 'JPY', symbol: '¥', decimals: 0, defaultRateToHKD: 0.051, apiCode: 'jpy', nameZh: '日圓', nameEn: 'Japanese Yen' },
  TWD: { code: 'TWD', symbol: 'NT$', decimals: 2, defaultRateToHKD: 0.24, apiCode: 'twd', nameZh: '台幣', nameEn: 'Taiwan Dollar' },
  MOP: { code: 'MOP', symbol: 'MOP$', decimals: 2, defaultRateToHKD: 0.97, apiCode: 'mop', nameZh: '澳門幣', nameEn: 'Macau Pataca' },
  THB: { code: 'THB', symbol: '฿', decimals: 2, defaultRateToHKD: 0.23, apiCode: 'thb', nameZh: '泰銖', nameEn: 'Thai Baht' },
  KRW: { code: 'KRW', symbol: '₩', decimals: 0, defaultRateToHKD: 0.0056, apiCode: 'krw', nameZh: '韓元', nameEn: 'Korean Won' },
  SGD: { code: 'SGD', symbol: 'S$', decimals: 2, defaultRateToHKD: 5.85, apiCode: 'sgd', nameZh: '坡幣', nameEn: 'Singapore Dollar' },
  USD: { code: 'USD', symbol: 'US$', decimals: 2, defaultRateToHKD: 7.78, apiCode: 'usd', nameZh: '美元', nameEn: 'US Dollar' },
  GBP: { code: 'GBP', symbol: '£', decimals: 2, defaultRateToHKD: 9.85, apiCode: 'gbp', nameZh: '英鎊', nameEn: 'British Pound' },
  EUR: { code: 'EUR', symbol: '€', decimals: 2, defaultRateToHKD: 8.2, apiCode: 'eur', nameZh: '歐元', nameEn: 'Euro' },
  AUD: { code: 'AUD', symbol: 'A$', decimals: 2, defaultRateToHKD: 5.05, apiCode: 'aud', nameZh: '澳元', nameEn: 'Australian Dollar' },
  MYR: { code: 'MYR', symbol: 'RM', decimals: 2, defaultRateToHKD: 1.75, apiCode: 'myr', nameZh: '馬幣', nameEn: 'Malaysian Ringgit' },
  CAD: { code: 'CAD', symbol: 'C$', decimals: 2, defaultRateToHKD: 5.55, apiCode: 'cad', nameZh: '加元', nameEn: 'Canadian Dollar' },
};

export const CURRENCY_LIST = Object.keys(CURRENCIES);
export const QUICK_CURRENCIES = ['HKD', 'RMB', 'JPY', 'TWD', 'MOP', 'USD'];

export function getCurrencyMeta(code) {
  const normalized = String(code || 'HKD').toUpperCase();
  return CURRENCIES[normalized] || {
    code: normalized,
    symbol: normalized + ' ',
    decimals: 2,
    defaultRateToHKD: 1,
    apiCode: normalized.toLowerCase(),
    nameZh: normalized,
    nameEn: normalized,
  };
}

export function roundRate(value) {
  if (!Number.isFinite(value) || value <= 0) return 1;
  if (value >= 10) return Number(value.toFixed(4));
  if (value >= 0.1) return Number(value.toFixed(4));
  return Number(value.toFixed(6));
}

export function getDefaultRatesForBase(baseCurrency) {
  const baseMeta = getCurrencyMeta(baseCurrency);
  const baseToHKD = baseMeta.defaultRateToHKD || 1;
  const rates = {};
  for (const code of CURRENCY_LIST) {
    if (code === baseMeta.code) {
      rates[code] = 1;
    } else {
      rates[code] = roundRate(CURRENCIES[code].defaultRateToHKD / baseToHKD);
    }
  }
  return rates;
}

export function majorToMinor(value, currency) {
  const meta = getCurrencyMeta(currency);
  const num = typeof value === 'string' ? Number(value.replace(/,/g, '').trim()) : Number(value);
  if (!Number.isFinite(num)) return NaN;
  const factor = 10 ** meta.decimals;
  return Math.round(num * factor);
}

export function minorToMajorNumber(minor, currency) {
  const meta = getCurrencyMeta(currency);
  const factor = 10 ** meta.decimals;
  return Number(minor || 0) / factor;
}

export function formatMoney(minor, currency, opts = {}) {
  const { showCode = true, signed = false } = opts;
  const meta = getCurrencyMeta(currency);
  const intMinor = Math.round(Number(minor || 0));
  const isNegative = intMinor < 0;
  const absMajor = Math.abs(intMinor) / 10 ** meta.decimals;
  const formatted = absMajor.toLocaleString('en-US', {
    minimumFractionDigits: meta.decimals,
    maximumFractionDigits: meta.decimals,
  });
  const signPrefix = isNegative ? '-' : signed && intMinor > 0 ? '+' : '';
  return showCode ? `${signPrefix}${meta.code} ${formatted}` : `${signPrefix}${formatted}`;
}

export function formatMinorInputValue(minor, currency) {
  const meta = getCurrencyMeta(currency);
  if (!Number.isFinite(minor)) return '';
  const major = minor / 10 ** meta.decimals;
  return meta.decimals === 0 ? String(Math.round(major)) : major.toFixed(meta.decimals);
}

export async function fetchLiveRates(baseCurrency) {
  const baseMeta = getCurrencyMeta(baseCurrency);
  const url = `https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${baseMeta.apiCode}.json`;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const json = await res.json();
    const table = json[baseMeta.apiCode];
    if (!table || typeof table !== 'object') throw new Error('Unexpected response format');
    const rates = {};
    for (const code of CURRENCY_LIST) {
      if (code === baseMeta.code) {
        rates[code] = 1;
        continue;
      }
      const apiCode = CURRENCIES[code].apiCode;
      const baseToForeign = table[apiCode];
      if (Number.isFinite(baseToForeign) && baseToForeign > 0) {
        // Store 1 foreign = rate baseCurrency
        rates[code] = roundRate(1 / baseToForeign);
      }
    }
    return { rates, date: json.date || getLocalIsoDate() };
  } finally {
    clearTimeout(timeout);
  }
}
