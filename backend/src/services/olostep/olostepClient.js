import { env } from '../../config/env.js';

const API_BASE_URL = 'https://api.olostep.com/v1';
const REQUEST_TIMEOUT_MS = 15_000;

function diagnosticEndpoint(endpoint) {
  const path = typeof endpoint === 'string' ? endpoint.split('?')[0] : '';
  if (['/maps', '/crawls', '/retrieve', '/scrapes'].includes(path)) {
    return path;
  }
  if (/^\/crawls\/[^/]+(?:\/pages)?$/.test(path)) {
    return path.endsWith('/pages') ? '/crawls/:crawlId/pages' : '/crawls/:crawlId';
  }
  return '/unknown';
}

function logOlostepDiagnostic(event, details) {
  console.info(JSON.stringify({ component: 'olostep', event, ...details }));
}

function safeDiagnosticContext(context) {
  const ingestionId = context?.ingestionId;
  return typeof ingestionId === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(ingestionId)
    ? { ingestionId }
    : {};
}

function safeErrorCode(error) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : 'REQUEST_FAILED';
}

export class OlostepClientError extends Error {
  constructor(message, code, statusCode) {
    super(message);
    this.name = 'OlostepClientError';
    this.code = code;
    if (statusCode !== undefined) {
      this.statusCode = statusCode;
    }
  }
}

function buildRequestUrl(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint.startsWith('/') || endpoint.startsWith('//')) {
    throw new OlostepClientError('Olostep endpoint must be an API path', 'INVALID_ENDPOINT');
  }

  const url = new URL(endpoint.slice(1), `${API_BASE_URL}/`);
  if (!url.pathname.startsWith('/v1/')) {
    throw new OlostepClientError('Olostep endpoint must be an API path', 'INVALID_ENDPOINT');
  }

  return url.toString();
}

function validateHttpUrl(url) {
  if (typeof url !== 'string') {
    throw new OlostepClientError('A valid HTTP or HTTPS URL is required', 'INVALID_URL');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(url);
  } catch {
    throw new OlostepClientError('A valid HTTP or HTTPS URL is required', 'INVALID_URL');
  }

  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new OlostepClientError('A valid HTTP or HTTPS URL is required', 'INVALID_URL');
  }

  return parsedUrl.toString();
}

function validateCrawlId(crawlId) {
  if (typeof crawlId !== 'string' || !crawlId.trim() || ['.', '..'].includes(crawlId.trim())) {
    throw new OlostepClientError('A valid crawl ID is required', 'INVALID_CRAWL_ID');
  }

  return encodeURIComponent(crawlId.trim());
}

export async function requestOlostep(method, endpoint, body, diagnosticContext) {
  const apiKey = env.OLOSTEP_API_KEY?.trim();
  if (!apiKey) {
    throw new OlostepClientError('OLOSTEP_API_KEY is not configured', 'MISSING_API_KEY');
  }

  if (typeof method !== 'string' || !method.trim()) {
    throw new OlostepClientError('Olostep request method is required', 'INVALID_METHOD');
  }

  const url = buildRequestUrl(endpoint);
  const requestMethod = method.trim().toUpperCase();
  const correlation = safeDiagnosticContext(diagnosticContext);
  let serializedBody;
  if (body !== undefined) {
    try {
      serializedBody = JSON.stringify(body);
    } catch {
      throw new OlostepClientError('Olostep request body must be JSON-serializable', 'INVALID_BODY');
    }
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(url, {
      method: requestMethod,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      ...(serializedBody === undefined ? {} : { body: serializedBody }),
      signal: controller.signal,
    });

    logOlostepDiagnostic('http_response', {
      ...correlation,
      method: requestMethod,
      endpoint: diagnosticEndpoint(endpoint),
      ...(Number.isInteger(response.status) ? { statusCode: response.status } : {}),
    });

    if (!response.ok) {
      throw new OlostepClientError(
        `Olostep API request failed with status ${response.status}`,
        'HTTP_ERROR',
        response.status
      );
    }

    try {
      return await response.json();
    } catch {
      if (controller.signal.aborted) {
        throw new OlostepClientError('Olostep API request timed out', 'TIMEOUT');
      }
      throw new OlostepClientError('Olostep API returned an invalid JSON response', 'INVALID_RESPONSE');
    }
  } catch (error) {
    if (error instanceof OlostepClientError) {
      logOlostepDiagnostic('request_failed', {
        ...correlation,
        method: requestMethod,
        endpoint: diagnosticEndpoint(endpoint),
        errorCode: safeErrorCode(error),
        ...(Number.isInteger(error.statusCode) ? { statusCode: error.statusCode } : {}),
      });
      throw error;
    }
    if (controller.signal.aborted) {
      const timeoutError = new OlostepClientError('Olostep API request timed out', 'TIMEOUT');
      logOlostepDiagnostic('request_failed', {
        ...correlation,
        method: requestMethod,
        endpoint: diagnosticEndpoint(endpoint),
        errorCode: timeoutError.code,
      });
      throw timeoutError;
    }
    const networkError = new OlostepClientError('Olostep API network request failed', 'NETWORK_ERROR');
    logOlostepDiagnostic('request_failed', {
      ...correlation,
      method: requestMethod,
      endpoint: diagnosticEndpoint(endpoint),
      errorCode: networkError.code,
    });
    throw networkError;
  } finally {
    clearTimeout(timeoutId);
  }
}

export function mapWebsite(url) {
  return requestOlostep('POST', '/maps', {
    url: validateHttpUrl(url),
  });
}

export function startCrawl(options, diagnosticContext) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new OlostepClientError('Crawl options must be an object', 'INVALID_CRAWL_OPTIONS');
  }

  const allowedOptions = new Set(['startUrl', 'maxPages', 'includeUrls', 'excludeUrls']);
  if (Object.keys(options).some((key) => !allowedOptions.has(key))) {
    throw new OlostepClientError('Crawl options contain unsupported fields', 'INVALID_CRAWL_OPTIONS');
  }

  const { startUrl, maxPages, includeUrls, excludeUrls } = options;
  if (typeof maxPages !== 'number' || !Number.isFinite(maxPages) || maxPages <= 0) {
    throw new OlostepClientError('maxPages must be a positive number', 'INVALID_CRAWL_OPTIONS');
  }

  const requestBody = {
    start_url: validateHttpUrl(startUrl),
    max_pages: maxPages,
  };

  for (const [optionName, requestName, patterns] of [
    ['includeUrls', 'include_urls', includeUrls],
    ['excludeUrls', 'exclude_urls', excludeUrls],
  ]) {
    if (patterns !== undefined) {
      if (!Array.isArray(patterns) || patterns.some((pattern) => typeof pattern !== 'string')) {
        throw new OlostepClientError(`${optionName} must be an array of strings`, 'INVALID_CRAWL_OPTIONS');
      }
      requestBody[requestName] = patterns;
    }
  }

  return requestOlostep('POST', '/crawls', requestBody, diagnosticContext);
}

export function getCrawlStatus(crawlId, diagnosticContext) {
  return requestOlostep('GET', `/crawls/${validateCrawlId(crawlId)}`, undefined, diagnosticContext);
}

export function getCrawlPages(crawlId, options = {}, diagnosticContext) {
  const encodedCrawlId = validateCrawlId(crawlId);
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new OlostepClientError('Page-list options must be an object', 'INVALID_PAGINATION');
  }

  const allowedOptions = new Set(['cursor', 'limit']);
  if (Object.keys(options).some((key) => !allowedOptions.has(key))) {
    throw new OlostepClientError('Page-list options contain unsupported fields', 'INVALID_PAGINATION');
  }

  const cursor = options.cursor === undefined ? 0 : options.cursor;
  const { limit } = options;
  if (!Number.isSafeInteger(cursor) || cursor < 0) {
    throw new OlostepClientError('cursor must be a non-negative integer', 'INVALID_PAGINATION');
  }
  if (limit !== undefined && (!Number.isSafeInteger(limit) || limit <= 0)) {
    throw new OlostepClientError('limit must be a positive integer', 'INVALID_PAGINATION');
  }

  const query = new URLSearchParams({ cursor: String(cursor) });
  if (limit !== undefined) {
    query.set('limit', String(limit));
  }

  return requestOlostep(
    'GET',
    `/crawls/${encodedCrawlId}/pages?${query}`,
    undefined,
    diagnosticContext
  );
}

export function retrievePage(retrieveId, diagnosticContext) {
  if (typeof retrieveId !== 'string' || !retrieveId.trim()) {
    throw new OlostepClientError('A valid retrieve ID is required', 'INVALID_RETRIEVE_ID');
  }

  const query = new URLSearchParams({
    retrieve_id: retrieveId.trim(),
    formats: 'markdown',
  });

  return requestOlostep('GET', `/retrieve?${query}`, undefined, diagnosticContext);
}

export function scrapeUrl(url) {
  return requestOlostep('POST', '/scrapes', {
    url_to_scrape: validateHttpUrl(url),
    formats: ['markdown'],
  });
}
