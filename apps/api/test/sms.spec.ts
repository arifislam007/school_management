import { normalizeBdMobile, renderSms, smsLength, toInternationalBd } from '@school/shared';
import { decryptJson, encryptJson, maskSecret } from '../src/common/crypto';

describe('smsLength', () => {
  it('counts plain English as GSM: 160 per SMS, 153 per part when longer', () => {
    expect(smsLength('a'.repeat(160))).toMatchObject({ unicode: false, segments: 1 });
    expect(smsLength('a'.repeat(161))).toMatchObject({ unicode: false, segments: 2, perSegment: 153 });
  });
  it('counts GSM extended characters as two', () => {
    expect(smsLength('{'.repeat(80)).length).toBe(160);
    expect(smsLength('€'.repeat(81)).segments).toBe(2);
  });
  it('counts Bangla as Unicode: 70 per SMS, 67 per part', () => {
    const bn = 'আজ স্কুল বন্ধ';
    expect(smsLength(bn)).toMatchObject({ unicode: true, segments: 1 });
    expect(smsLength('ক'.repeat(70)).segments).toBe(1);
    expect(smsLength('ক'.repeat(71)).segments).toBe(2);
    expect(smsLength('ক'.repeat(135)).segments).toBe(3);
  });
  it('one Bangla character makes the whole message Unicode', () => {
    expect(smsLength(`${'a'.repeat(100)}ক`)).toMatchObject({ unicode: true, segments: 2 });
  });
});

describe('templates and numbers', () => {
  it('fills placeholders and keeps unknown ones visible', () => {
    expect(renderSms('{name} roll {roll} {missing}', { name: 'Mim', roll: 7 })).toBe('Mim roll 7 {missing}');
  });
  it('normalises Bangladeshi mobile numbers', () => {
    expect(normalizeBdMobile('+880 1712-345678')).toBe('01712345678');
    expect(normalizeBdMobile('1712345678')).toBe('01712345678');
    expect(normalizeBdMobile('8801812345678')).toBe('01812345678');
    expect(normalizeBdMobile('01212345678')).toBeNull();
    expect(normalizeBdMobile('12345')).toBeNull();
    expect(toInternationalBd('01712345678')).toBe('8801712345678');
  });
});

describe('secret encryption', () => {
  beforeAll(() => {
    process.env.JWT_ACCESS_SECRET = 'test-secret-that-is-long-enough-123456';
  });
  it('round-trips and does not contain the plain text', () => {
    const enc = encryptJson({ apiKey: 'super-secret-key' });
    expect(enc).not.toContain('super-secret-key');
    expect(decryptJson(enc)).toEqual({ apiKey: 'super-secret-key' });
  });
  it('detects tampering', () => {
    const enc = encryptJson({ a: 1 });
    const parts = enc.split('.');
    parts[3] = Buffer.from('tampered').toString('base64url');
    expect(() => decryptJson(parts.join('.'))).toThrow();
  });
  it('masks secrets for display', () => {
    expect(maskSecret('abcdef123')).toBe('••••f123');
  });
});
