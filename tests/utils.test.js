import { describe, expect, it } from 'vitest';
import { formatLocalDate, getLocalIsoDate, normalizeSafeHttpUrl } from '../src/core/utils.js';

describe('Date and URL helpers', () => {
  it('formats local dates cleanly as YYYY-MM-DD without UTC drift', () => {
    const d = new Date(2026, 11, 27, 0, 15, 0); // Local Dec 27, 2026 00:15
    expect(getLocalIsoDate(d)).toBe('2026-12-27');
    expect(getLocalIsoDate(new Date('invalid'))).toBe('');
    expect(formatLocalDate('2026-01-05')).toBe('2026-01-05');
    expect(formatLocalDate(d)).toBe('2026-12-27');
    expect(formatLocalDate('')).toBe('');
    expect(formatLocalDate(null)).toBe('');
  });

  it('normalizes safe http/https URLs and rejects unsafe schemes or invalid hosts', () => {
    expect(normalizeSafeHttpUrl('https://payme.hsbc/alice')).toBe('https://payme.hsbc/alice');
    expect(normalizeSafeHttpUrl('http://example.com/pay')).toBe('http://example.com/pay');
    expect(normalizeSafeHttpUrl('payme.hsbc/alice')).toBe('https://payme.hsbc/alice');
    expect(normalizeSafeHttpUrl('  //payme.hsbc/bob  ')).toBe('https://payme.hsbc/bob');
    expect(normalizeSafeHttpUrl('javascript:alert(1)')).toBe('');
    expect(normalizeSafeHttpUrl('JAVASCRIPT:void(0)')).toBe('');
    expect(normalizeSafeHttpUrl('DATA:text/html,<script>alert(1)</script>')).toBe('');
    expect(normalizeSafeHttpUrl('vbscript:msgbox(1)')).toBe('');
    expect(normalizeSafeHttpUrl('file:///etc/passwd')).toBe('');
    expect(normalizeSafeHttpUrl('not a url')).toBe('');
    expect(normalizeSafeHttpUrl('localhost')).toBe('');
    expect(normalizeSafeHttpUrl('')).toBe('');
  });
});
