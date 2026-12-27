export function detectInAppBrowser(userAgent) {
  const ua =
    typeof userAgent === 'string'
      ? userAgent
      : typeof navigator !== 'undefined' && navigator.userAgent
        ? navigator.userAgent
        : '';

  if (!ua) return { isInApp: false, appName: '' };
  if (/WhatsApp/i.test(ua)) return { isInApp: true, appName: 'WhatsApp' };
  if (/MicroMessenger/i.test(ua)) return { isInApp: true, appName: 'WeChat' };
  if (/Instagram/i.test(ua)) return { isInApp: true, appName: 'Instagram' };
  if (/FBAN|FBAV/i.test(ua)) return { isInApp: true, appName: 'Facebook' };
  if (/Line\//i.test(ua)) return { isInApp: true, appName: 'LINE' };
  return { isInApp: false, appName: '' };
}

export function isStandalonePwa() {
  try {
    if (typeof window === 'undefined') return false;
    if (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) {
      return true;
    }
    return Boolean(window.navigator && window.navigator.standalone === true);
  } catch {
    return false;
  }
}

export function isDismissedBanner(key) {
  try {
    if (typeof sessionStorage === 'undefined') return false;
    return sessionStorage.getItem(key) === '1';
  } catch {
    return false;
  }
}

export function dismissBanner(key) {
  try {
    if (typeof sessionStorage === 'undefined') return;
    sessionStorage.setItem(key, '1');
  } catch {
    // ignore storage errors
  }
}
