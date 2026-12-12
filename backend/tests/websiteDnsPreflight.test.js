import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('node:dns/promises', () => ({
  lookup: vi.fn(),
}));

import { lookup } from 'node:dns/promises';
import { preflightWebsiteDns } from '../src/services/olostep/websiteDnsPreflight.js';

describe('preflightWebsiteDns', () => {
  beforeEach(() => {
    vi.useRealTimers();
    lookup.mockReset();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('accepts a domain with IPv4 or IPv6 lookup results without returning addresses', async () => {
    lookup.mockResolvedValue([
      { address: '203.0.113.12', family: 4 },
      { address: '2001:db8::12', family: 6 },
    ]);

    await expect(preflightWebsiteDns('shop.example')).resolves.toBeUndefined();
    expect(lookup).toHaveBeenCalledWith('shop.example', { all: true, verbatim: true });
  });

  it.each([
    ['ENOTFOUND', 'WEBSITE_DNS_UNRESOLVABLE', 422],
    ['ENODATA', 'WEBSITE_DNS_UNRESOLVABLE', 422],
    ['EAI_AGAIN', 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE', 503],
    ['ETIMEOUT', 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE', 503],
    ['ESERVFAIL', 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE', 503],
  ])('classifies %s safely', async (dnsCode, expectedCode, statusCode) => {
    lookup.mockRejectedValue(
      Object.assign(new Error('private resolver configuration'), { code: dnsCode })
    );

    const error = await preflightWebsiteDns('shop.example').catch((caught) => caught);

    expect(error).toMatchObject({ code: expectedCode, statusCode });
    expect(error.message).not.toContain('private resolver configuration');
    expect(lookup).toHaveBeenCalledOnce();
  });

  it('treats a successful lookup with no addresses as definitive non-resolution', async () => {
    lookup.mockResolvedValue([]);

    await expect(preflightWebsiteDns('shop.example')).rejects.toMatchObject({
      code: 'WEBSITE_DNS_UNRESOLVABLE',
      statusCode: 422,
    });
  });

  it('fails closed with a generic code for unexpected resolver errors', async () => {
    lookup.mockRejectedValue(
      Object.assign(new Error('private network topology'), { code: 'EACCES' })
    );

    const error = await preflightWebsiteDns('shop.example').catch((caught) => caught);

    expect(error).toMatchObject({
      code: 'WEBSITE_DNS_PREFLIGHT_FAILED',
      statusCode: 503,
    });
    expect(error.message).not.toContain('private network topology');
    expect(lookup).toHaveBeenCalledOnce();
  });

  it('treats a lookup timeout as temporary and does not expose resolver details', async () => {
    vi.useFakeTimers();
    lookup.mockImplementation(() => new Promise(() => {}));

    const result = expect(preflightWebsiteDns('shop.example')).rejects.toMatchObject({
      code: 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE',
      statusCode: 503,
    });
    await vi.advanceTimersByTimeAsync(5_000);
    await result;
  });

  it('rejects invalid host input without calling the resolver', async () => {
    await expect(preflightWebsiteDns('https://shop.example')).rejects.toMatchObject({
      code: 'INVALID_WEBSITE_DNS_HOST',
      statusCode: 400,
    });
    expect(lookup).not.toHaveBeenCalled();
  });
});
