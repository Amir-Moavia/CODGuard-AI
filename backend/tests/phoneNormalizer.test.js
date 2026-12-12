import { describe, expect, it } from 'vitest';
import { normalizePakistaniPhoneNumber } from '../src/utils/phoneNormalizer.js';

describe('normalizePakistaniPhoneNumber', () => {
  it('normalizes a local Pakistani mobile number', () => {
    expect(normalizePakistaniPhoneNumber('03001234567')).toBe('+923001234567');
  });

  it('normalizes an international number without the plus sign', () => {
    expect(normalizePakistaniPhoneNumber('923001234567')).toBe('+923001234567');
  });

  it('accepts a canonical international number', () => {
    expect(normalizePakistaniPhoneNumber('+923001234567')).toBe('+923001234567');
  });

  it('produces the same canonical number from all supported formats', () => {
    const formats = ['03001234567', '923001234567', '+923001234567'];

    expect(formats.map(normalizePakistaniPhoneNumber)).toEqual([
      '+923001234567',
      '+923001234567',
      '+923001234567',
    ]);
  });

  it('trims surrounding whitespace', () => {
    expect(normalizePakistaniPhoneNumber('  \t03001234567 \n')).toBe('+923001234567');
  });

  it.each(['+12025550123', '441234567890', '02001234567', '922001234567'])(
    'rejects unsupported prefixes: %s',
    (phoneNumber) => {
      expect(() => normalizePakistaniPhoneNumber(phoneNumber)).toThrow(TypeError);
    }
  );

  it.each(['0300123456', '030012345678', '92300123456', '+9230012345678'])(
    'rejects incorrect lengths: %s',
    (phoneNumber) => {
      expect(() => normalizePakistaniPhoneNumber(phoneNumber)).toThrow(TypeError);
    }
  );

  it.each(['', '   ', '\t\n'])('rejects empty input: %j', (phoneNumber) => {
    expect(() => normalizePakistaniPhoneNumber(phoneNumber)).toThrow(
      'Phone number must not be empty'
    );
  });

  it.each([null, undefined, 3001234567, {}, []])(
    'rejects non-string input: %j',
    (phoneNumber) => {
      expect(() => normalizePakistaniPhoneNumber(phoneNumber)).toThrow(
        'Phone number must be a string'
      );
    }
  );

  it.each(['03-001234567', '+92 3001234567', '(0300)1234567', 'abc03001234567'])(
    'rejects malformed input: %s',
    (phoneNumber) => {
      expect(() => normalizePakistaniPhoneNumber(phoneNumber)).toThrow(
        'Phone number must be a valid Pakistani mobile number'
      );
    }
  );
});
