import { randomUUID } from 'node:crypto';
import { Types } from 'mongoose';
import { AppError } from '../../middleware/errorHandler.js';
import { Store } from '../../models/Store.js';
import { classifyKnowledgeChunk } from './knowledgeClassifier.js';
import { getCrawlPages, getCrawlStatus, retrievePage, startCrawl } from './olostepClient.js';
import { chunkMarkdown, normalizeMarkdown } from './markdownProcessor.js';
import { persistKnowledgeChunks } from './knowledgePersistenceService.js';
import { preflightWebsiteDns } from './websiteDnsPreflight.js';

const DEFAULT_MAX_PAGES = 20;
const MAX_CRAWL_PAGES = 100;
const DEFAULT_POLL_INTERVAL_MS = 1_000;
const MAX_POLL_INTERVAL_MS = 30_000;
const DEFAULT_MAX_POLL_ATTEMPTS = 30;
const MAX_POLL_ATTEMPTS = 120;
const DEFAULT_PAGE_LIST_LIMIT = 20;
const MAX_PAGE_LIST_LIMIT = 50;
const INPUT_FIELDS = new Set([
  'ownerId',
  'storeId',
  'websiteUrl',
  'maxPages',
  'pollIntervalMs',
  'maxPollAttempts',
  'pageListLimit',
]);

function ingestionError(message, statusCode, code) {
  return new AppError(message, statusCode, code);
}

function createCrawlDiagnosticLogger(ingestionId) {
  return (event, details = {}) => {
    console.info(JSON.stringify({ component: 'olostep', ingestionId, event, ...details }));
  };
}

function safeCrawlId(crawlId) {
  return typeof crawlId === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(crawlId)
    ? crawlId
    : 'unavailable';
}

function sanitizeStartUrl(websiteUrl) {
  const url = new URL(websiteUrl);
  return url.origin.slice(0, 512);
}

function safeErrorCode(error, fallback) {
  return typeof error?.code === 'string' && /^[A-Z0-9_]{1,64}$/.test(error.code)
    ? error.code
    : fallback;
}

function safeProviderStatus(error) {
  return Number.isInteger(error?.statusCode) && error.statusCode >= 100 && error.statusCode <= 599
    ? error.statusCode
    : undefined;
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw ingestionError('Knowledge ingestion input must be an object', 400, 'INVALID_INGESTION_INPUT');
  }
  if (Object.keys(input).some((key) => !INPUT_FIELDS.has(key))) {
    throw ingestionError(
      'Knowledge ingestion input contains unsupported fields',
      400,
      'INVALID_INGESTION_INPUT'
    );
  }
}

function validateObjectId(value, fieldName) {
  if (value instanceof Types.ObjectId) {
    return value;
  }
  if (typeof value === 'string' && Types.ObjectId.isValid(value)) {
    return new Types.ObjectId(value);
  }
  throw ingestionError(`${fieldName} must be a valid ID`, 400, 'INVALID_ID');
}

function validateWebsiteUrl(websiteUrl) {
  if (
    typeof websiteUrl !== 'string' ||
    !websiteUrl ||
    websiteUrl !== websiteUrl.trim() ||
    !/^https:\/\//i.test(websiteUrl)
  ) {
    throw ingestionError('websiteUrl must be a valid HTTPS URL', 400, 'INVALID_WEBSITE_URL');
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(websiteUrl);
  } catch {
    throw ingestionError('websiteUrl must be a valid HTTPS URL', 400, 'INVALID_WEBSITE_URL');
  }
  if (
    parsedUrl.protocol !== 'https:' ||
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.port
  ) {
    throw ingestionError('websiteUrl must be a valid HTTPS URL', 400, 'INVALID_WEBSITE_URL');
  }
  return { value: websiteUrl, hostname: parsedUrl.hostname };
}

function normalizeHostname(hostname) {
  return hostname.toLowerCase().replace(/\.$/, '');
}

function configuredHostnameFromDomain(domain) {
  if (typeof domain !== 'string' || !domain || domain !== domain.trim()) {
    return undefined;
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(`https://${domain}`);
  } catch {
    throw ingestionError(
      'The store website configuration is invalid',
      409,
      'STORE_WEBSITE_CONFIG_INVALID'
    );
  }
  if (
    !parsedUrl.hostname ||
    parsedUrl.username ||
    parsedUrl.password ||
    parsedUrl.port ||
    parsedUrl.pathname !== '/' ||
    parsedUrl.search ||
    parsedUrl.hash
  ) {
    throw ingestionError(
      'The store website configuration is invalid',
      409,
      'STORE_WEBSITE_CONFIG_INVALID'
    );
  }
  return parsedUrl.hostname;
}

function configuredStoreHostname(store) {
  let websiteHostname;
  if (typeof store.websiteUrl === 'string' && store.websiteUrl.trim()) {
    try {
      const configuredUrl = new URL(store.websiteUrl);
      if (
        !['http:', 'https:'].includes(configuredUrl.protocol) ||
        !configuredUrl.hostname ||
        configuredUrl.username ||
        configuredUrl.password
      ) {
        throw new Error();
      }
      websiteHostname = configuredUrl.hostname;
    } catch {
      throw ingestionError(
        'The store website configuration is invalid',
        409,
        'STORE_WEBSITE_CONFIG_INVALID'
      );
    }
  }

  const domainHostname = configuredHostnameFromDomain(store.domain);
  if (
    websiteHostname &&
    domainHostname &&
    normalizeHostname(websiteHostname) !== normalizeHostname(domainHostname)
  ) {
    throw ingestionError(
      'The store website configuration is inconsistent',
      409,
      'STORE_WEBSITE_CONFIG_INVALID'
    );
  }

  const hostname = domainHostname || websiteHostname;
  if (!hostname) {
    throw ingestionError(
      'The store website domain is not configured',
      409,
      'STORE_WEBSITE_NOT_CONFIGURED'
    );
  }
  return hostname;
}

function websiteMatchesConfiguredDomain(websiteHostname, configuredHostname) {
  const normalizeWebsiteDomain = (hostname) =>
    normalizeHostname(hostname).replace(/^www\./, '');
  const websiteDomain = normalizeWebsiteDomain(websiteHostname);
  const configuredDomain = normalizeWebsiteDomain(configuredHostname);
  return (
    websiteDomain === configuredDomain ||
    websiteDomain.endsWith(`.${configuredDomain}`)
  );
}

function validateWebsiteDomain(websiteHostname, store) {
  const configuredHostname = configuredStoreHostname(store);
  if (!websiteMatchesConfiguredDomain(websiteHostname, configuredHostname)) {
    throw ingestionError(
      'websiteUrl must match the store website domain',
      400,
      'WEBSITE_DOMAIN_MISMATCH'
    );
  }
}

function validatePositiveInteger(value, name, defaultValue, maximum) {
  const resolvedValue = value === undefined ? defaultValue : value;
  if (!Number.isSafeInteger(resolvedValue) || resolvedValue < 1 || resolvedValue > maximum) {
    throw ingestionError(
      `${name} must be a positive integer no greater than ${maximum}`,
      400,
      'INVALID_INGESTION_OPTIONS'
    );
  }
  return resolvedValue;
}

function validatePollingOptions(input) {
  const pollIntervalMs =
    input.pollIntervalMs === undefined ? DEFAULT_POLL_INTERVAL_MS : input.pollIntervalMs;
  if (
    !Number.isSafeInteger(pollIntervalMs) ||
    pollIntervalMs < 0 ||
    pollIntervalMs > MAX_POLL_INTERVAL_MS
  ) {
    throw ingestionError(
      `pollIntervalMs must be an integer between 0 and ${MAX_POLL_INTERVAL_MS}`,
      400,
      'INVALID_INGESTION_OPTIONS'
    );
  }

  return {
    maxPages: validatePositiveInteger(
      input.maxPages,
      'maxPages',
      DEFAULT_MAX_PAGES,
      MAX_CRAWL_PAGES
    ),
    pollIntervalMs,
    maxPollAttempts: validatePositiveInteger(
      input.maxPollAttempts,
      'maxPollAttempts',
      DEFAULT_MAX_POLL_ATTEMPTS,
      MAX_POLL_ATTEMPTS
    ),
    pageListLimit: validatePositiveInteger(
      input.pageListLimit,
      'pageListLimit',
      DEFAULT_PAGE_LIST_LIMIT,
      MAX_PAGE_LIST_LIMIT
    ),
  };
}

async function verifyStoreOwnership(storeId, ownerId) {
  let ownedStore;
  try {
    ownedStore = await Store.findOne({ _id: storeId, ownerId }, { websiteUrl: 1, domain: 1 });
  } catch {
    throw ingestionError(
      'Store ownership could not be verified',
      500,
      'STORE_VERIFICATION_FAILED'
    );
  }
  if (!ownedStore) {
    throw ingestionError('Store not found for authenticated merchant', 404, 'STORE_NOT_FOUND');
  }
  return ownedStore;
}

async function pollUntilComplete(
  crawlId,
  { pollIntervalMs, maxPollAttempts },
  logDiagnostic,
  diagnosticContext
) {
  const diagnosticCrawlId = safeCrawlId(crawlId);
  let previousStatus;
  for (let attempt = 0; attempt < maxPollAttempts; attempt += 1) {
    let response;
    try {
      response = await getCrawlStatus(crawlId, diagnosticContext);
    } catch (error) {
      logDiagnostic('crawl_status_request_failed', {
        crawlId: diagnosticCrawlId,
        errorCode: safeErrorCode(error, 'CRAWL_STATUS_FAILED'),
        ...(safeProviderStatus(error) ? { statusCode: safeProviderStatus(error) } : {}),
      });
      throw ingestionError('Crawl status could not be retrieved', 502, 'CRAWL_STATUS_FAILED');
    }

    if (!response || typeof response !== 'object' || Array.isArray(response)) {
      logDiagnostic('crawl_status_invalid', {
        crawlId: diagnosticCrawlId,
        errorCode: 'INVALID_CRAWL_STATUS',
      });
      throw ingestionError('Crawl status response was invalid', 502, 'INVALID_CRAWL_STATUS');
    }
    if (['in_progress', 'completed', 'failed'].includes(response.status)) {
      if (previousStatus !== response.status) {
        logDiagnostic('crawl_status_transition', {
          crawlId: diagnosticCrawlId,
          status: response.status,
        });
        previousStatus = response.status;
      }
    }
    if (response.status === 'completed') {
      return;
    }
    if (response.status === 'failed') {
      logDiagnostic('crawl_failed', {
        crawlId: diagnosticCrawlId,
        errorCode: 'CRAWL_FAILED',
      });
      throw ingestionError('Website crawl failed', 502, 'CRAWL_FAILED');
    }
    if (response.status !== 'in_progress') {
      logDiagnostic('crawl_status_invalid', {
        crawlId: diagnosticCrawlId,
        errorCode: 'INVALID_CRAWL_STATUS',
      });
      throw ingestionError('Crawl status response was invalid', 502, 'INVALID_CRAWL_STATUS');
    }

    if (attempt + 1 < maxPollAttempts && pollIntervalMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    }
  }

  logDiagnostic('crawl_poll_timeout', {
    crawlId: diagnosticCrawlId,
    errorCode: 'CRAWL_TIMEOUT',
    maxPollAttempts,
  });
  throw ingestionError('Website crawl did not complete before polling timed out', 504, 'CRAWL_TIMEOUT');
}

function addIssue(issues, stage, code, pageIndex) {
  issues.push({
    stage,
    code,
    ...(pageIndex === undefined ? {} : { pageIndex }),
  });
}

async function collectCrawlPages(
  crawlId,
  maxPages,
  pageListLimit,
  issues,
  logDiagnostic,
  diagnosticContext
) {
  const pages = [];
  const seenCursors = new Set();
  let cursor = 0;
  let requestCount = 0;

  while (pages.length < maxPages && requestCount < maxPages) {
    if (seenCursors.has(cursor)) {
      addIssue(issues, 'page_listing', 'PAGINATION_LOOP');
      break;
    }
    seenCursors.add(cursor);
    requestCount += 1;

    let response;
    try {
      response = await getCrawlPages(
        crawlId,
        { cursor, limit: pageListLimit },
        diagnosticContext
      );
    } catch (error) {
      logDiagnostic('crawl_page_list_failed', {
        crawlId: safeCrawlId(crawlId),
        errorCode: safeErrorCode(error, 'PAGE_LIST_FAILED'),
        ...(safeProviderStatus(error) ? { statusCode: safeProviderStatus(error) } : {}),
      });
      addIssue(issues, 'page_listing', 'PAGE_LIST_FAILED');
      break;
    }

    if (
      !response ||
      typeof response !== 'object' ||
      Array.isArray(response) ||
      !Array.isArray(response.pages)
    ) {
      logDiagnostic('crawl_page_list_invalid', {
        crawlId: safeCrawlId(crawlId),
        errorCode: 'INVALID_PAGE_LIST_RESPONSE',
      });
      addIssue(issues, 'page_listing', 'INVALID_PAGE_LIST_RESPONSE');
      break;
    }

    pages.push(...response.pages.slice(0, maxPages - pages.length));
    logDiagnostic('crawl_page_list_response', {
      crawlId: safeCrawlId(crawlId),
      pageCount: response.pages.length,
      discoveredPages: pages.length,
      cursorPresent: response.cursor !== undefined,
    });
    if (response.cursor === undefined || pages.length >= maxPages) {
      break;
    }
    if (!Number.isSafeInteger(response.cursor) || response.cursor < 0) {
      addIssue(issues, 'page_listing', 'INVALID_PAGE_CURSOR');
      break;
    }
    if (seenCursors.has(response.cursor)) {
      addIssue(issues, 'page_listing', 'PAGINATION_LOOP');
      break;
    }
    if (requestCount >= maxPages) {
      addIssue(issues, 'page_listing', 'PAGE_LIST_REQUEST_LIMIT');
      break;
    }
    cursor = response.cursor;
  }

  return pages;
}

function validatePageMetadata(page) {
  if (!page || typeof page !== 'object' || Array.isArray(page)) {
    return undefined;
  }
  if (
    typeof page.url !== 'string' ||
    !page.url ||
    page.url !== page.url.trim() ||
    typeof page.retrieve_id !== 'string' ||
    !page.retrieve_id.trim()
  ) {
    return undefined;
  }

  try {
    const url = new URL(page.url);
    if (!['http:', 'https:'].includes(url.protocol)) {
      return undefined;
    }
  } catch {
    return undefined;
  }

  return { sourceUrl: page.url, retrieveId: page.retrieve_id.trim() };
}

function validatePersistenceResult(result, chunkCount) {
  const counts = ['inserted', 'updated', 'skipped'];
  if (
    !result ||
    !Number.isSafeInteger(result.total) ||
    result.total !== chunkCount ||
    counts.some((key) => !Number.isSafeInteger(result[key]) || result[key] < 0) ||
    result.inserted + result.updated + result.skipped !== chunkCount
  ) {
    throw new Error('Persistence returned an invalid summary');
  }
  return result;
}

async function processCrawlPage(page, pageIndex, context, summary, diagnostics) {
  const metadata = validatePageMetadata(page);
  if (!metadata) {
    summary.failedPages += 1;
    addIssue(summary.issues, 'page_metadata', 'INVALID_PAGE_METADATA', pageIndex);
    diagnostics.log('page_metadata_rejected', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      errorCode: 'INVALID_PAGE_METADATA',
    });
    return;
  }

  let retrieved;
  try {
    diagnostics.log('page_retrieval_started', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
    });
    retrieved = await retrievePage(metadata.retrieveId, diagnostics.requestContext);
  } catch {
    summary.failedPages += 1;
    addIssue(summary.issues, 'retrieval', 'PAGE_RETRIEVAL_FAILED', pageIndex);
    diagnostics.log('page_retrieval_failed', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      errorCode: 'PAGE_RETRIEVAL_FAILED',
    });
    return;
  }
  summary.retrievedPages += 1;
  diagnostics.log('page_retrieval_completed', {
    crawlId: safeCrawlId(diagnostics.crawlId),
    pageIndex,
  });

  const markdownContent = retrieved?.markdown_content;
  if (typeof markdownContent !== 'string' || !markdownContent.trim()) {
    summary.skippedPages += 1;
    addIssue(summary.issues, 'processing', 'EMPTY_MARKDOWN', pageIndex);
    diagnostics.log('page_processing_skipped', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      errorCode: 'EMPTY_MARKDOWN',
    });
    return;
  }

  let chunks;
  try {
    const normalizedMarkdown = normalizeMarkdown(markdownContent);
    chunks = chunkMarkdown(normalizedMarkdown).map(({ content }) => ({
      content,
      ...classifyKnowledgeChunk(content),
    }));
  } catch {
    summary.failedPages += 1;
    addIssue(summary.issues, 'processing', 'MARKDOWN_PROCESSING_FAILED', pageIndex);
    diagnostics.log('page_processing_failed', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      errorCode: 'MARKDOWN_PROCESSING_FAILED',
    });
    return;
  }

  if (chunks.length === 0) {
    summary.skippedPages += 1;
    addIssue(summary.issues, 'processing', 'NO_MARKDOWN_CHUNKS', pageIndex);
    diagnostics.log('page_processing_skipped', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      errorCode: 'NO_MARKDOWN_CHUNKS',
    });
    return;
  }
  summary.processedChunks += chunks.length;

  let persisted;
  diagnostics.log('page_persistence_started', {
    crawlId: safeCrawlId(diagnostics.crawlId),
    pageIndex,
    chunkCount: chunks.length,
  });
  try {
    persisted = validatePersistenceResult(
      await persistKnowledgeChunks({
        ...context,
        sourceUrl: metadata.sourceUrl,
        olostepRetrieveId: metadata.retrieveId,
        chunks,
      }),
      chunks.length
    );
  } catch {
    summary.failedPages += 1;
    summary.failedChunks += chunks.length;
    addIssue(summary.issues, 'persistence', 'PAGE_PERSISTENCE_FAILED', pageIndex);
    diagnostics.log('page_persistence_failed', {
      crawlId: safeCrawlId(diagnostics.crawlId),
      pageIndex,
      chunkCount: chunks.length,
      errorCode: 'PAGE_PERSISTENCE_FAILED',
    });
    return;
  }

  summary.insertedChunks += persisted.inserted;
  summary.updatedChunks += persisted.updated;
  summary.skippedChunks += persisted.skipped;
  diagnostics.log('page_persistence_completed', {
    crawlId: safeCrawlId(diagnostics.crawlId),
    pageIndex,
    chunkCount: chunks.length,
    insertedChunks: persisted.inserted,
    updatedChunks: persisted.updated,
    skippedChunks: persisted.skipped,
  });
}

export async function ingestWebsiteKnowledge(input) {
  validateInput(input);

  const ownerId = validateObjectId(input.ownerId, 'ownerId');
  const storeId = validateObjectId(input.storeId, 'storeId');
  const website = validateWebsiteUrl(input.websiteUrl);
  const options = validatePollingOptions(input);
  const ingestionId = randomUUID();
  const logDiagnostic = createCrawlDiagnosticLogger(ingestionId);
  const diagnosticContext = { ingestionId };
  const ownedStore = await verifyStoreOwnership(storeId, ownerId);
  validateWebsiteDomain(website.hostname, ownedStore);

  try {
    logDiagnostic('dns_preflight_started', {});
    await preflightWebsiteDns(website.hostname);
    logDiagnostic('dns_preflight_completed', { result: 'resolved' });
  } catch (error) {
    const dnsErrors = {
      WEBSITE_DNS_UNRESOLVABLE: {
        message: 'The configured website domain does not currently resolve',
        statusCode: 422,
      },
      WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE: {
        message: 'Website DNS could not be verified; retry the ingestion later',
        statusCode: 503,
      },
      WEBSITE_DNS_PREFLIGHT_FAILED: {
        message: 'Website DNS could not be verified',
        statusCode: 503,
      },
    };
    const errorCode = Object.hasOwn(dnsErrors, error?.code)
      ? error.code
      : 'WEBSITE_DNS_PREFLIGHT_FAILED';
    logDiagnostic('dns_preflight_failed', { errorCode });
    const safeError = dnsErrors[errorCode];
    throw ingestionError(safeError.message, safeError.statusCode, errorCode);
  }

  logDiagnostic('crawl_start_requested', {
    startUrl: sanitizeStartUrl(website.value),
    configuration: options,
  });

  let crawl;
  try {
    crawl = await startCrawl(
      { startUrl: website.value, maxPages: options.maxPages },
      diagnosticContext
    );
  } catch (error) {
    logDiagnostic('crawl_start_failed', {
      errorCode: safeErrorCode(error, 'CRAWL_START_FAILED'),
      ...(safeProviderStatus(error) ? { statusCode: safeProviderStatus(error) } : {}),
    });
    throw ingestionError('Website crawl could not be started', 502, 'CRAWL_START_FAILED');
  }
  if (!crawl || typeof crawl.id !== 'string' || !crawl.id.trim()) {
    logDiagnostic('crawl_creation_invalid', { errorCode: 'INVALID_CRAWL_ID' });
    throw ingestionError('Crawl creation response did not contain a valid ID', 502, 'INVALID_CRAWL_ID');
  }
  const crawlId = crawl.id.trim();
  logDiagnostic('crawl_created', {
    crawlId: safeCrawlId(crawlId),
    maxPages: options.maxPages,
  });

  await pollUntilComplete(crawlId, options, logDiagnostic, diagnosticContext);

  const issues = [];
  const pages = await collectCrawlPages(
    crawlId,
    options.maxPages,
    options.pageListLimit,
    issues,
    logDiagnostic,
    diagnosticContext
  );
  const summary = {
    crawlId,
    discoveredPages: pages.length,
    retrievedPages: 0,
    failedPages: 0,
    skippedPages: 0,
    processedChunks: 0,
    insertedChunks: 0,
    updatedChunks: 0,
    skippedChunks: 0,
    failedChunks: 0,
    issues,
  };
  const context = { ownerId, storeId };

  for (const [pageIndex, page] of pages.entries()) {
    await processCrawlPage(page, pageIndex, context, summary, {
      crawlId,
      ingestionId,
      log: logDiagnostic,
      requestContext: diagnosticContext,
    });
  }

  if (summary.issues.length > 0) {
    summary.status = 'partial';
  } else if (summary.discoveredPages === 0) {
    summary.status = 'empty';
    addIssue(summary.issues, 'page_listing', 'NO_PAGES_DISCOVERED');
  } else if (summary.processedChunks === 0) {
    summary.status = 'empty';
    addIssue(summary.issues, 'processing', 'NO_CHUNKS_PROCESSED');
  } else if (
    summary.insertedChunks + summary.updatedChunks + summary.skippedChunks ===
      summary.processedChunks &&
    summary.failedChunks === 0
  ) {
    summary.status = 'completed';
  } else {
    summary.status = 'partial';
    addIssue(summary.issues, 'persistence', 'INCOMPLETE_PERSISTENCE_SUMMARY');
  }
  logDiagnostic('crawl_ingestion_summary', {
    ingestionId,
    crawlId: safeCrawlId(crawlId),
    status: summary.status,
    discoveredPages: summary.discoveredPages,
    retrievedPages: summary.retrievedPages,
    processedChunks: summary.processedChunks,
    insertedChunks: summary.insertedChunks,
    updatedChunks: summary.updatedChunks,
    skippedChunks: summary.skippedChunks,
    failedPages: summary.failedPages,
    failedChunks: summary.failedChunks,
    issueCodes: summary.issues.map(({ code }) => code),
  });
  return summary;
}
