import { lookup } from 'node:dns/promises';
import { AppError } from '../../middleware/errorHandler.js';

const DNS_PREFLIGHT_TIMEOUT_MS = 5_000;
const DEFINITIVE_DNS_FAILURES = new Set(['ENOTFOUND', 'ENODATA', 'DNS_NO_ADDRESS']);
const TEMPORARY_DNS_FAILURES = new Set([
  'EAI_AGAIN',
  'ETIMEOUT',
  'ESERVFAIL',
  'ECONNREFUSED',
  'ECONNRESET',
  'DNS_PREFLIGHT_TIMEOUT',
]);

function dnsError(message, statusCode, code) {
  return new AppError(message, statusCode, code);
}

export async function preflightWebsiteDns(hostname) {
  if (
    typeof hostname !== 'string' ||
    !hostname ||
    hostname !== hostname.trim() ||
    hostname.includes('/')
  ) {
    throw dnsError('Website domain could not be verified', 400, 'INVALID_WEBSITE_DNS_HOST');
  }

  let timeoutId;
  const timeout = new Promise((_resolve, reject) => {
    timeoutId = setTimeout(
      () => reject(Object.assign(new Error(), { code: 'DNS_PREFLIGHT_TIMEOUT' })),
      DNS_PREFLIGHT_TIMEOUT_MS
    );
  });

  try {
    const addresses = await Promise.race([
      lookup(hostname, { all: true, verbatim: true }),
      timeout,
    ]);
    if (!Array.isArray(addresses) || addresses.length === 0) {
      throw Object.assign(new Error(), { code: 'DNS_NO_ADDRESS' });
    }
  } catch (error) {
    if (DEFINITIVE_DNS_FAILURES.has(error?.code)) {
      throw dnsError(
        'The configured website domain does not currently resolve',
        422,
        'WEBSITE_DNS_UNRESOLVABLE'
      );
    }
    if (TEMPORARY_DNS_FAILURES.has(error?.code)) {
      throw dnsError(
        'Website DNS could not be verified; retry the ingestion later',
        503,
        'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE'
      );
    }
    throw dnsError(
      'Website DNS could not be verified',
      503,
      'WEBSITE_DNS_PREFLIGHT_FAILED'
    );
  } finally {
    clearTimeout(timeoutId);
  }
}
