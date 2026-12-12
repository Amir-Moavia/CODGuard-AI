export function normalizePakistaniPhoneNumber(phoneNumber) {
  if (typeof phoneNumber !== 'string') {
    throw new TypeError('Phone number must be a string');
  }

  const trimmedPhoneNumber = phoneNumber.trim();
  if (!trimmedPhoneNumber) {
    throw new TypeError('Phone number must not be empty');
  }

  if (/^03\d{9}$/.test(trimmedPhoneNumber)) {
    return `+92${trimmedPhoneNumber.slice(1)}`;
  }

  if (/^923\d{9}$/.test(trimmedPhoneNumber)) {
    return `+${trimmedPhoneNumber}`;
  }

  if (/^\+923\d{9}$/.test(trimmedPhoneNumber)) {
    return trimmedPhoneNumber;
  }

  throw new TypeError('Phone number must be a valid Pakistani mobile number');
}
