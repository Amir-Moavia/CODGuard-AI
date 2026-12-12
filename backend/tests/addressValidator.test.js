import { describe, expect, it } from 'vitest';
import { validateAddressCompleteness } from '../src/utils/addressValidator.js';

describe('validateAddressCompleteness', () => {
  it('accepts a complete address using the Order shippingAddress fields', () => {
    const address = {
      raw: 'House 14 Street 6 Lahore',
      city: 'Lahore',
      area: 'DHA Phase 5',
      streetOrLandmark: 'House 14, Street 6',
    };

    expect(validateAddressCompleteness(address)).toEqual({
      isComplete: true,
      missingFields: [],
    });
  });

  it('marks raw as missing when it is absent', () => {
    expect(validateAddressCompleteness({ city: 'Lahore' })).toEqual({
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it.each(['', '   ', '\t\n'])('marks empty or whitespace-only raw as missing: %j', (raw) => {
    expect(validateAddressCompleteness({ raw })).toEqual({
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it('marks raw addresses shorter than 15 trimmed characters as incomplete', () => {
    expect(validateAddressCompleteness({ raw: 'Gulberg Lahore' })).toEqual({
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it('accepts raw addresses at the documented 15-character threshold', () => {
    expect(validateAddressCompleteness({ raw: '123456789012345' })).toEqual({
      isComplete: true,
      missingFields: [],
    });
  });

  it('trims whitespace only for validation and preserves the original raw value', () => {
    const address = Object.freeze({
      raw: '  123456789012345  ',
      city: ' Lahore ',
    });

    expect(validateAddressCompleteness(address)).toEqual({
      isComplete: true,
      missingFields: [],
    });
    expect(address).toEqual({ raw: '  123456789012345  ', city: ' Lahore ' });
  });

  it('does not require optional structured fields to be present', () => {
    expect(validateAddressCompleteness({ raw: 'House 14 Street 6 Lahore' })).toEqual({
      isComplete: true,
      missingFields: [],
    });
  });

  it('does not treat empty optional structured fields as missing', () => {
    expect(
      validateAddressCompleteness({
        raw: 'House 14 Street 6 Lahore',
        city: '',
        area: '  ',
        streetOrLandmark: '',
      })
    ).toEqual({
      isComplete: true,
      missingFields: [],
    });
  });

  it('reports the required raw field when multiple schema values are absent', () => {
    expect(
      validateAddressCompleteness({
        raw: undefined,
        city: undefined,
        area: undefined,
        streetOrLandmark: undefined,
      })
    ).toEqual({
      isComplete: false,
      missingFields: ['raw'],
    });
  });

  it.each([null, undefined, '', 42, []])(
    'rejects invalid address input: %j',
    (address) => {
      expect(() => validateAddressCompleteness(address)).toThrow('Address must be an object');
    }
  );

  it.each([
    { raw: 123456789012345 },
    { raw: 'House 14 Street 6 Lahore', city: null },
    { raw: 'House 14 Street 6 Lahore', area: 5 },
    { raw: 'House 14 Street 6 Lahore', streetOrLandmark: false },
  ])('rejects unexpected address field types: %j', (address) => {
    expect(() => validateAddressCompleteness(address)).toThrow(TypeError);
  });
});
