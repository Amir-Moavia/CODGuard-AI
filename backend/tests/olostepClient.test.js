import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mockEnv = vi.hoisted(() => ({ OLOSTEP_API_KEY: 'unit-test-olostep-key' }));

vi.mock('../src/config/env.js', () => ({ env: mockEnv }));

import {
  getCrawlPages,
  getCrawlStatus,
  mapWebsite,
  requestOlostep,
  retrievePage,
  scrapeUrl,
  startCrawl,
} from '../src/services/olostep/olostepClient.js';

describe('Olostep API client', () => {
  let fetchMock;
  let diagnosticSpy;

  beforeEach(() => {
    mockEnv.OLOSTEP_API_KEY = 'unit-test-olostep-key';
    fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    diagnosticSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('logs provider status and sanitized request errors without secrets or response bodies', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 503,
      json: vi.fn().mockResolvedValue({ message: 'private response body' }),
    });

    await expect(
      requestOlostep('GET', '/crawls/crawl-123/pages?cursor=20&token=private-query')
    ).rejects.toMatchObject({ code: 'HTTP_ERROR', statusCode: 503 });

    const records = diagnosticSpy.mock.calls.map(([record]) => JSON.parse(record));
    expect(records).toContainEqual({
      component: 'olostep',
      event: 'http_response',
      method: 'GET',
      endpoint: '/crawls/:crawlId/pages',
      statusCode: 503,
    });
    expect(records).toContainEqual({
      component: 'olostep',
      event: 'request_failed',
      method: 'GET',
      endpoint: '/crawls/:crawlId/pages',
      errorCode: 'HTTP_ERROR',
      statusCode: 503,
    });
    const loggedText = JSON.stringify(records);
    expect(loggedText).not.toContain('unit-test-olostep-key');
    expect(loggedText).not.toContain('private response body');
    expect(loggedText).not.toContain('private-query');
  });

  it('correlates provider diagnostics only with a validated ingestion ID', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({ status: 'completed' }),
    });

    await getCrawlStatus('crawl-123', {
      ingestionId: '4a70f191-4f90-4278-9fa0-7e086d3335ac',
    });

    const records = diagnosticSpy.mock.calls.map(([record]) => JSON.parse(record));
    expect(records).toContainEqual({
      component: 'olostep',
      event: 'http_response',
      ingestionId: '4a70f191-4f90-4278-9fa0-7e086d3335ac',
      method: 'GET',
      endpoint: '/crawls/:crawlId',
      statusCode: 200,
    });
  });

  it('sends scrape requests with the expected URL, headers, method, and body', async () => {
    const payload = { id: 'scrape-123', content: '# Store' };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(scrapeUrl('https://shop.example/products/1')).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.olostep.com/v1/scrapes');
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(options.body)).toEqual({
      url_to_scrape: 'https://shop.example/products/1',
      formats: ['markdown'],
    });
  });

  it('supports other API methods and endpoint paths without a request body', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ status: 'completed' }),
    });

    await requestOlostep('GET', '/crawls/crawl-123');

    expect(fetchMock.mock.calls[0][0]).toBe('https://api.olostep.com/v1/crawls/crawl-123');
    expect(fetchMock.mock.calls[0][1].method).toBe('GET');
    expect(fetchMock.mock.calls[0][1]).not.toHaveProperty('body');
  });

  it('maps a website using the documented endpoint and request body', async () => {
    const payload = {
      id: 'map-123',
      urls: ['https://shop.example/', 'https://shop.example/about'],
      urls_count: 2,
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(mapWebsite('https://shop.example')).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.olostep.com/v1/maps');
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(options.body)).toEqual({ url: 'https://shop.example/' });
  });

  it('starts a crawl using the documented endpoint, fields, and response shape', async () => {
    const payload = {
      id: 'crawl-123',
      object: 'crawl',
      status: 'in_progress',
      start_url: 'https://shop.example/',
      max_pages: 25,
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(
      startCrawl({
        startUrl: 'https://shop.example',
        maxPages: 25,
        includeUrls: ['/policies/**'],
        excludeUrls: ['/cart/**'],
      })
    ).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.olostep.com/v1/crawls');
    expect(options.method).toBe('POST');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(JSON.parse(options.body)).toEqual({
      start_url: 'https://shop.example/',
      max_pages: 25,
      include_urls: ['/policies/**'],
      exclude_urls: ['/cart/**'],
    });
  });

  it('gets crawl status with the documented URL and returns the parsed response', async () => {
    const payload = {
      id: 'crawl-123',
      status: 'in_progress',
      pages_count: 3,
      provider_extra_field: 'preserved',
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(getCrawlStatus('crawl-123')).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.olostep.com/v1/crawls/crawl-123');
    expect(options.method).toBe('GET');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(options).not.toHaveProperty('body');
  });

  it('lists crawl pages using documented cursor and limit query parameters', async () => {
    const payload = {
      crawl_id: 'crawl-123',
      pages: [{ url: 'https://shop.example/' }],
      cursor: 20,
      custom_field: 'preserved',
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(getCrawlPages('crawl-123', { cursor: 10, limit: 20 })).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.olostep.com/v1/crawls/crawl-123/pages?cursor=10&limit=20');
    expect(options.method).toBe('GET');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(options).not.toHaveProperty('body');
  });

  it('defaults the first crawl-page request to cursor zero', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ pages: [] }),
    });

    await getCrawlPages('crawl-123', { limit: 10 });

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.olostep.com/v1/crawls/crawl-123/pages?cursor=0&limit=10'
    );
  });

  it('encodes the crawl ID as a single path segment', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ pages: [] }),
    });

    await getCrawlPages('crawl/one?');

    expect(fetchMock.mock.calls[0][0]).toBe(
      'https://api.olostep.com/v1/crawls/crawl%2Fone%3F/pages?cursor=0'
    );
  });

  it('retrieves Markdown content using the documented endpoint and query parameters', async () => {
    const payload = {
      markdown_content: '# Store policies',
      provider_extra_field: 'preserved',
    };
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue(payload),
    });

    await expect(retrievePage('retrieve-123')).resolves.toEqual(payload);

    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, options] = fetchMock.mock.calls[0];
    expect(url).toBe(
      'https://api.olostep.com/v1/retrieve?retrieve_id=retrieve-123&formats=markdown'
    );
    expect(options.method).toBe('GET');
    expect(options.headers).toEqual({
      Authorization: 'Bearer unit-test-olostep-key',
      'Content-Type': 'application/json',
    });
    expect(options).not.toHaveProperty('body');
  });

  it('safely URL-encodes retrieve IDs in the query string', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: vi.fn().mockResolvedValue({ markdown_content: '# Content' }),
    });

    await retrievePage('retrieve/id? one&two');

    const requestedUrl = new URL(fetchMock.mock.calls[0][0]);
    expect(requestedUrl.pathname).toBe('/v1/retrieve');
    expect(requestedUrl.searchParams.get('retrieve_id')).toBe('retrieve/id? one&two');
    expect(requestedUrl.searchParams.get('formats')).toBe('markdown');
  });

  it('reports non-2xx responses without exposing the API key', async () => {
    const errorBody = {
      json: vi.fn().mockResolvedValue({ message: `Rejected ${mockEnv.OLOSTEP_API_KEY}` }),
    };
    fetchMock.mockResolvedValue({ ok: false, status: 401, ...errorBody });

    await expect(retrievePage('retrieve-123')).rejects.toMatchObject({
      message: 'Olostep API request failed with status 401',
      code: 'HTTP_ERROR',
      statusCode: 401,
    });
    expect(errorBody.json).not.toHaveBeenCalled();
  });

  it('sanitizes network errors that contain sensitive request details', async () => {
    fetchMock.mockRejectedValue(new Error(`Request failed for ${mockEnv.OLOSTEP_API_KEY}`));

    const error = await retrievePage('retrieve-123').catch((requestError) => requestError);

    expect(error).toMatchObject({
      message: 'Olostep API network request failed',
      code: 'NETWORK_ERROR',
    });
    expect(error.message).not.toContain(mockEnv.OLOSTEP_API_KEY);
  });

  it('times out requests with a sanitized error', async () => {
    vi.useFakeTimers();
    fetchMock.mockImplementation(
      (_url, { signal }) =>
        new Promise((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('Aborted')), { once: true });
        })
    );

    const pendingRequest = retrievePage('retrieve-123');
    const assertion = expect(pendingRequest).rejects.toMatchObject({
      message: 'Olostep API request timed out',
      code: 'TIMEOUT',
    });
    await vi.advanceTimersByTimeAsync(15_000);
    await assertion;
  });

  it('does not make a request when the API key is missing', async () => {
    mockEnv.OLOSTEP_API_KEY = '';

    await expect(retrievePage('retrieve-123')).rejects.toMatchObject({
      message: 'OLOSTEP_API_KEY is not configured',
      code: 'MISSING_API_KEY',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid mapping URLs without making a request', async () => {
    expect(() => mapWebsite('ftp://shop.example')).toThrow('A valid HTTP or HTTPS URL is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid crawl URLs and options without making a request', async () => {
    expect(() => startCrawl({ startUrl: 'ftp://shop.example', maxPages: 10 })).toThrow(
      'A valid HTTP or HTTPS URL is required'
    );
    expect(() => startCrawl({ startUrl: 'https://shop.example' })).toThrow(
      'maxPages must be a positive number'
    );
    expect(() =>
      startCrawl({ startUrl: 'https://shop.example', maxPages: 10, maxDepth: 2 })
    ).toThrow('Crawl options contain unsupported fields');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid or empty crawl IDs without making a request', async () => {
    expect(() => getCrawlStatus('')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlStatus('   ')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlStatus('..')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlStatus(undefined)).toThrow('A valid crawl ID is required');
    expect(() => getCrawlPages('')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlPages('   ')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlPages('..')).toThrow('A valid crawl ID is required');
    expect(() => getCrawlPages(undefined)).toThrow('A valid crawl ID is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid pagination values without making a request', async () => {
    expect(() => getCrawlPages('crawl-123', { cursor: -1 })).toThrow(
      'cursor must be a non-negative integer'
    );
    expect(() => getCrawlPages('crawl-123', { cursor: 1.5 })).toThrow(
      'cursor must be a non-negative integer'
    );
    expect(() => getCrawlPages('crawl-123', { limit: 0 })).toThrow(
      'limit must be a positive integer'
    );
    expect(() => getCrawlPages('crawl-123', { limit: '20' })).toThrow(
      'limit must be a positive integer'
    );
    expect(() => getCrawlPages('crawl-123', { searchQuery: 'products' })).toThrow(
      'Page-list options contain unsupported fields'
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid retrieve IDs without making a request', async () => {
    expect(() => retrievePage('')).toThrow('A valid retrieve ID is required');
    expect(() => retrievePage('   ')).toThrow('A valid retrieve ID is required');
    expect(() => retrievePage(undefined)).toThrow('A valid retrieve ID is required');
    expect(() => retrievePage(123)).toThrow('A valid retrieve ID is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid scrape URLs without making a request', async () => {
    expect(() => scrapeUrl('javascript:alert(1)')).toThrow('A valid HTTP or HTTPS URL is required');
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
