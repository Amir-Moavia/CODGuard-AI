const ADDRESS_STRING_FIELDS = ['raw', 'city', 'area', 'streetOrLandmark'];
const MIN_RAW_ADDRESS_LENGTH = 15;

export function validateAddressCompleteness(address) {
  if (address === null || typeof address !== 'object' || Array.isArray(address)) {
    throw new TypeError('Address must be an object');
  }

  for (const field of ADDRESS_STRING_FIELDS) {
    const value = address[field];
    if (value !== undefined && typeof value !== 'string') {
      throw new TypeError(`Address field "${field}" must be a string`);
    }
  }

  const rawAddress = address.raw;
  const missingFields =
    typeof rawAddress !== 'string' || rawAddress.trim().length < MIN_RAW_ADDRESS_LENGTH
      ? ['raw']
      : [];

  return {
    isComplete: missingFields.length === 0,
    missingFields,
  };
}
