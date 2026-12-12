import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import mongoose from 'mongoose';
import { Store } from '../src/models/Store.js';

vi.mock('../src/services/olostep/olostepClient.js', () => ({
  getCrawlPages: vi.fn(),
  getCrawlStatus: vi.fn(),
  retrievePage: vi.fn(),
  startCrawl: vi.fn(),
}));
vi.mock('../src/services/olostep/knowledgePersistenceService.js', () => ({
  persistKnowledgeChunks: vi.fn(),
}));
vi.mock('../src/services/olostep/websiteDnsPreflight.js', () => ({
  preflightWebsiteDns: vi.fn(),
}));

import {
  getCrawlPages,
  getCrawlStatus,
  retrievePage,
  startCrawl,
} from '../src/services/olostep/olostepClient.js';
import { persistKnowledgeChunks } from '../src/services/olostep/knowledgePersistenceService.js';
import { preflightWebsiteDns } from '../src/services/olostep/websiteDnsPreflight.js';
import { ingestWebsiteKnowledge } from '../src/services/olostep/knowledgeIngestionService.js';

describe('ingestWebsiteKnowledge', () => {
  let diagnosticSpy;
  const ownerId = new mongoose.Types.ObjectId();
  const storeId = new mongoose.Types.ObjectId();
  const firstPage = {
    url: 'https://shop.example/policies/delivery?region=pk',
    retrieve_id: 'retrieve-delivery',
  };
  const secondPage = {
    url: 'https://shop.example/policies/returns',
    retrieve_id: 'retrieve-returns',
  };
  const ownedStore = {
    websiteUrl: 'https://shop.example',
    domain: 'shop.example',
  };
  const markdown = '# Delivery Policy\r\n\r\nDelivery takes 3 to 5 business days.  \r\n';

  beforeEach(() => {
    vi.restoreAllMocks();
    diagnosticSpy = vi.spyOn(console, 'info').mockImplementation(() => {});
    startCrawl.mockReset().mockResolvedValue({ id: 'crawl-123', status: 'in_progress' });
    getCrawlStatus.mockReset().mockResolvedValue({ id: 'crawl-123', status: 'completed' });
    getCrawlPages.mockReset().mockResolvedValue({ pages: [firstPage] });
    retrievePage.mockReset().mockResolvedValue({ markdown_content: markdown });
    persistKnowledgeChunks.mockReset().mockResolvedValue({
      total: 1,
      inserted: 1,
      updated: 0,
      skipped: 0,
    });
    vi.spyOn(Store, 'findOne').mockResolvedValue(ownedStore);
    preflightWebsiteDns.mockReset().mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.useRealTimers();
  });

  function input(overrides = {}) {
    return {
      ownerId,
      storeId,
      websiteUrl: 'https://shop.example',
      pollIntervalMs: 0,
      ...overrides,
    };
  }

  it('logs structured crawl progress without sensitive URL parts or provider payloads', async () => {
    getCrawlStatus
      .mockResolvedValueOnce({ status: 'in_progress' })
      .mockResolvedValueOnce({ status: 'completed' });
    getCrawlPages
      .mockResolvedValueOnce({ pages: [firstPage], cursor: 20 })
      .mockResolvedValueOnce({ pages: [secondPage] });

    const result = await ingestWebsiteKnowledge(input({
      websiteUrl: 'https://shop.example/policies?token=private-query#fragment',
      maxPages: 12,
      maxPollAttempts: 2,
    }));

    expect(result.status).toBe('completed');
    const records = diagnosticSpy.mock.calls.map(([record]) => JSON.parse(record));
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'crawl_start_requested',
      startUrl: 'https://shop.example',
      configuration: {
        maxPages: 12,
        pollIntervalMs: 0,
        maxPollAttempts: 2,
        pageListLimit: 20,
      },
    });
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'crawl_created',
      crawlId: 'crawl-123',
      maxPages: 12,
    });
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'crawl_status_transition',
      crawlId: 'crawl-123',
      status: 'in_progress',
    });
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'crawl_page_list_response',
      crawlId: 'crawl-123',
      pageCount: 1,
      discoveredPages: 1,
      cursorPresent: true,
    });
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'crawl_ingestion_summary',
      crawlId: 'crawl-123',
      status: 'completed',
      discoveredPages: 2,
      retrievedPages: 2,
      processedChunks: 2,
      insertedChunks: 2,
      updatedChunks: 0,
      skippedChunks: 0,
      failedPages: 0,
      failedChunks: 0,
      issueCodes: [],
    });
    expect(new Set(records.map(({ ingestionId }) => ingestionId)).size).toBe(1);
    expect(records).toContainEqual({
      component: 'olostep',
      ingestionId: expect.any(String),
      event: 'page_persistence_completed',
      crawlId: 'crawl-123',
      pageIndex: 0,
      chunkCount: 1,
      insertedChunks: 1,
      updatedChunks: 0,
      skippedChunks: 0,
    });
    const loggedText = JSON.stringify(records);
    expect(loggedText).not.toContain('private-query');
    expect(loggedText).not.toContain('fragment');
    expect(loggedText).not.toContain('/policies');
    expect(loggedText).not.toContain(markdown);
    expect(loggedText).not.toContain(ownerId.toString());
    expect(loggedText).not.toContain(storeId.toString());
  });

  it('completes a crawl, processes Markdown, classifies it, and persists the source-attributed chunk', async () => {
    const result = await ingestWebsiteKnowledge(input({ maxPages: 12 }));

    expect(Store.findOne).toHaveBeenCalledWith(
      { _id: storeId, ownerId },
      { websiteUrl: 1, domain: 1 }
    );
    expect(preflightWebsiteDns).toHaveBeenCalledWith('shop.example');
    expect(startCrawl).toHaveBeenCalledWith({
      startUrl: 'https://shop.example',
      maxPages: 12,
    }, { ingestionId: expect.any(String) });
    expect(getCrawlStatus).toHaveBeenCalledWith('crawl-123', {
      ingestionId: expect.any(String),
    });
    expect(getCrawlPages).toHaveBeenCalledWith(
      'crawl-123',
      { cursor: 0, limit: 20 },
      { ingestionId: expect.any(String) }
    );
    expect(retrievePage).toHaveBeenCalledWith('retrieve-delivery', {
      ingestionId: expect.any(String),
    });
    expect(persistKnowledgeChunks).toHaveBeenCalledWith({
      ownerId,
      storeId,
      sourceUrl: firstPage.url,
      olostepRetrieveId: 'retrieve-delivery',
      chunks: [
        {
          content: '# Delivery Policy\n\nDelivery takes 3 to 5 business days.',
          category: 'DELIVERY',
          confidence: expect.any(Number),
          reason: expect.any(String),
        },
      ],
    });
    expect(result).toMatchObject({
      status: 'completed',
      crawlId: 'crawl-123',
      discoveredPages: 1,
      retrievedPages: 1,
      failedPages: 0,
      processedChunks: 1,
      insertedChunks: 1,
      updatedChunks: 0,
      skippedChunks: 0,
      failedChunks: 0,
      issues: [],
    });
  });

  it('treats successfully recognized duplicate chunks as completed processing', async () => {
    persistKnowledgeChunks.mockResolvedValue({
      total: 1,
      inserted: 0,
      updated: 0,
      skipped: 1,
    });

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'completed',
      processedChunks: 1,
      insertedChunks: 0,
      updatedChunks: 0,
      skippedChunks: 1,
      issues: [],
    });
  });

  it('keeps inconsistent persistence counts partial instead of reporting completion', async () => {
    persistKnowledgeChunks.mockResolvedValue({
      total: 1,
      inserted: 0,
      updated: 0,
      skipped: 0,
    });

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'partial',
      processedChunks: 1,
      failedChunks: 1,
      issues: [
        {
          stage: 'persistence',
          code: 'PAGE_PERSISTENCE_FAILED',
          pageIndex: 0,
        },
      ],
    });
  });

  it('rejects invalid URLs and IDs before database or Olostep operations', async () => {
    await expect(ingestWebsiteKnowledge(input({ websiteUrl: 'ftp://shop.example' }))).rejects
      .toMatchObject({ code: 'INVALID_WEBSITE_URL', statusCode: 400 });
    await expect(ingestWebsiteKnowledge(input({ websiteUrl: 'http://shop.example' }))).rejects
      .toMatchObject({ code: 'INVALID_WEBSITE_URL', statusCode: 400 });
    await expect(
      ingestWebsiteKnowledge(input({ websiteUrl: 'https://user:pass@shop.example' }))
    ).rejects.toMatchObject({ code: 'INVALID_WEBSITE_URL', statusCode: 400 });
    await expect(
      ingestWebsiteKnowledge(input({ websiteUrl: 'https://shop.example:8443' }))
    ).rejects.toMatchObject({ code: 'INVALID_WEBSITE_URL', statusCode: 400 });
    await expect(
      ingestWebsiteKnowledge(input({ websiteUrl: 'https:shop.example' }))
    ).rejects.toMatchObject({ code: 'INVALID_WEBSITE_URL', statusCode: 400 });
    await expect(ingestWebsiteKnowledge(input({ ownerId: 'invalid' }))).rejects.toMatchObject({
      code: 'INVALID_ID',
      statusCode: 400,
    });
    await expect(ingestWebsiteKnowledge(input({ storeId: 'invalid' }))).rejects.toMatchObject({
      code: 'INVALID_ID',
      statusCode: 400,
    });

    expect(Store.findOne).not.toHaveBeenCalled();
    expect(startCrawl).not.toHaveBeenCalled();
  });

  it('rejects unrelated domains before DNS or Olostep operations', async () => {
    await expect(
      ingestWebsiteKnowledge(input({ websiteUrl: 'https://shop.example.attacker.test' }))
    ).rejects.toMatchObject({ code: 'WEBSITE_DOMAIN_MISMATCH', statusCode: 400 });

    expect(preflightWebsiteDns).not.toHaveBeenCalled();
    expect(startCrawl).not.toHaveBeenCalled();
  });

  it('allows HTTPS subdomains of the configured merchant domain', async () => {
    const result = await ingestWebsiteKnowledge(
      input({ websiteUrl: 'https://www.shop.example/policies' })
    );

    expect(preflightWebsiteDns).toHaveBeenCalledWith('www.shop.example');
    expect(startCrawl).toHaveBeenCalledWith(
      { startUrl: 'https://www.shop.example/policies', maxPages: 20 },
      { ingestionId: expect.any(String) }
    );
    expect(result.status).toBe('completed');
  });

  it('rejects missing and inconsistent configured store domains', async () => {
    Store.findOne.mockResolvedValueOnce({ websiteUrl: '', domain: '' });
    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'STORE_WEBSITE_NOT_CONFIGURED',
      statusCode: 409,
    });

    Store.findOne.mockResolvedValueOnce({
      websiteUrl: 'https://shop.example',
      domain: 'other.example',
    });
    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'STORE_WEBSITE_CONFIG_INVALID',
      statusCode: 409,
    });
    expect(preflightWebsiteDns).not.toHaveBeenCalled();
    expect(startCrawl).not.toHaveBeenCalled();
  });

  it('does not contact Olostep when the configured domain has no DNS records', async () => {
    preflightWebsiteDns.mockRejectedValue(
      Object.assign(new Error('private resolver details'), {
        code: 'WEBSITE_DNS_UNRESOLVABLE',
        statusCode: 422,
        isOperational: true,
      })
    );

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'WEBSITE_DNS_UNRESOLVABLE',
      message: 'The configured website domain does not currently resolve',
    });
    expect(startCrawl).not.toHaveBeenCalled();
    expect(getCrawlStatus).not.toHaveBeenCalled();
    expect(getCrawlPages).not.toHaveBeenCalled();
    expect(retrievePage).not.toHaveBeenCalled();
    expect(JSON.stringify(diagnosticSpy.mock.calls)).not.toContain('private resolver details');
  });

  it('keeps temporary DNS errors separate from definitive non-resolution', async () => {
    preflightWebsiteDns.mockRejectedValue(
      Object.assign(new Error('Temporary resolver failure'), {
        code: 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE',
        statusCode: 503,
        isOperational: true,
      })
    );

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'WEBSITE_DNS_PREFLIGHT_TEMPORARY_FAILURE',
      statusCode: 503,
    });
    expect(startCrawl).not.toHaveBeenCalled();
  });

  it('does not start a crawl for a store not owned by the authenticated merchant', async () => {
    Store.findOne.mockResolvedValue(null);

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'STORE_NOT_FOUND',
      statusCode: 404,
    });
    expect(Store.findOne).toHaveBeenCalledWith(
      { _id: storeId, ownerId },
      { websiteUrl: 1, domain: 1 }
    );
    expect(preflightWebsiteDns).not.toHaveBeenCalled();
    expect(startCrawl).not.toHaveBeenCalled();
  });

  it('sanitizes crawl creation failures', async () => {
    startCrawl.mockRejectedValue(new Error('Authorization Bearer private-key'));

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'CRAWL_START_FAILED',
      message: 'Website crawl could not be started',
    });
    const loggedText = JSON.stringify(diagnosticSpy.mock.calls);
    expect(loggedText).toContain('CRAWL_START_FAILED');
    expect(loggedText).not.toContain('private-key');
    expect(loggedText).not.toContain('Authorization');
  });

  it.each([undefined, null, {}, { id: 123 }])('rejects a crawl response without a valid ID (%s)', async (crawl) => {
    startCrawl.mockResolvedValue(crawl);

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'INVALID_CRAWL_ID',
      statusCode: 502,
    });
    expect(getCrawlStatus).not.toHaveBeenCalled();
  });

  it('polls an in-progress crawl until the documented completed status', async () => {
    getCrawlStatus
      .mockResolvedValueOnce({ status: 'in_progress' })
      .mockResolvedValueOnce({ status: 'completed' });

    const result = await ingestWebsiteKnowledge(input({ maxPollAttempts: 2 }));

    expect(getCrawlStatus).toHaveBeenCalledTimes(2);
    expect(getCrawlStatus).toHaveBeenNthCalledWith(
      1,
      'crawl-123',
      { ingestionId: expect.any(String) }
    );
    expect(result.status).toBe('completed');
  });

  it('waits for the configured interval between status requests', async () => {
    vi.useFakeTimers();
    getCrawlStatus
      .mockResolvedValueOnce({ status: 'in_progress' })
      .mockResolvedValueOnce({ status: 'completed' });

    const ingestion = ingestWebsiteKnowledge(input({ maxPollAttempts: 2, pollIntervalMs: 250 }));
    await vi.advanceTimersByTimeAsync(0);
    expect(getCrawlStatus).toHaveBeenCalledOnce();

    await vi.advanceTimersByTimeAsync(249);
    expect(getCrawlStatus).toHaveBeenCalledOnce();
    await vi.advanceTimersByTimeAsync(1);
    await expect(ingestion).resolves.toMatchObject({ status: 'completed' });
    expect(getCrawlStatus).toHaveBeenCalledTimes(2);
  });

  it('rejects failed and undocumented crawl statuses', async () => {
    getCrawlStatus.mockResolvedValueOnce({ status: 'failed' });
    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'CRAWL_FAILED',
      statusCode: 502,
    });
    expect(JSON.stringify(diagnosticSpy.mock.calls)).toContain('CRAWL_FAILED');

    getCrawlStatus.mockResolvedValueOnce({ status: 'queued' });
    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'INVALID_CRAWL_STATUS',
      statusCode: 502,
    });
  });

  it('sanitizes crawl status request failures', async () => {
    getCrawlStatus.mockRejectedValue(new Error('private provider response'));

    await expect(ingestWebsiteKnowledge(input())).rejects.toMatchObject({
      code: 'CRAWL_STATUS_FAILED',
      message: 'Crawl status could not be retrieved',
    });
  });

  it('stops polling after the configured maximum attempts', async () => {
    getCrawlStatus.mockResolvedValue({ status: 'in_progress' });

    await expect(
      ingestWebsiteKnowledge(input({ maxPollAttempts: 3, pollIntervalMs: 0 }))
    ).rejects.toMatchObject({ code: 'CRAWL_TIMEOUT', statusCode: 504 });

    expect(getCrawlStatus).toHaveBeenCalledTimes(3);
    expect(getCrawlPages).not.toHaveBeenCalled();
  });

  it('reports an empty result when the completed crawl discovers no pages', async () => {
    getCrawlPages.mockResolvedValue({ pages: [] });

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'empty',
      discoveredPages: 0,
      retrievedPages: 0,
      processedChunks: 0,
      issues: [{ stage: 'page_listing', code: 'NO_PAGES_DISCOVERED' }],
    });
    expect(retrievePage).not.toHaveBeenCalled();
    expect(persistKnowledgeChunks).not.toHaveBeenCalled();
  });

  it('keeps a failed page-list request partial rather than reporting an empty crawl', async () => {
    getCrawlPages.mockRejectedValue(new Error('private page-list response'));

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'partial',
      discoveredPages: 0,
      retrievedPages: 0,
      processedChunks: 0,
      issues: [{ stage: 'page_listing', code: 'PAGE_LIST_FAILED' }],
    });
  });

  it('processes multiple pages sequentially and preserves each source URL and store association', async () => {
    getCrawlPages.mockResolvedValue({ pages: [firstPage, secondPage] });
    retrievePage.mockImplementation(async (retrieveId) => ({
      markdown_content:
        retrieveId === 'retrieve-delivery'
          ? '# Delivery Policy\n\nDelivery takes 3 to 5 business days.'
          : '# Returns Policy\n\nReturns accepted within 14 days.',
    }));

    const result = await ingestWebsiteKnowledge(input());

    expect(retrievePage.mock.calls.map(([id]) => id)).toEqual([
      'retrieve-delivery',
      'retrieve-returns',
    ]);
    expect(persistKnowledgeChunks).toHaveBeenCalledTimes(2);
    expect(persistKnowledgeChunks).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({ ownerId, storeId, sourceUrl: firstPage.url })
    );
    expect(persistKnowledgeChunks).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({ ownerId, storeId, sourceUrl: secondPage.url })
    );
    expect(result).toMatchObject({
      discoveredPages: 2,
      retrievedPages: 2,
      processedChunks: 2,
      insertedChunks: 2,
      status: 'completed',
    });
  });

  it('follows page-list cursors until the documented cursor field is absent', async () => {
    getCrawlPages
      .mockResolvedValueOnce({ pages: [firstPage], cursor: 10 })
      .mockResolvedValueOnce({ pages: [secondPage] });

    const result = await ingestWebsiteKnowledge(input({ pageListLimit: 10 }));

    expect(getCrawlPages).toHaveBeenNthCalledWith(
      1,
      'crawl-123',
      { cursor: 0, limit: 10 },
      { ingestionId: expect.any(String) }
    );
    expect(getCrawlPages).toHaveBeenNthCalledWith(
      2,
      'crawl-123',
      { cursor: 10, limit: 10 },
      { ingestionId: expect.any(String) }
    );
    expect(result.discoveredPages).toBe(2);
    expect(result.status).toBe('completed');
  });

  it('detects repeated pagination cursors and returns collected pages as partial results', async () => {
    getCrawlPages
      .mockResolvedValueOnce({ pages: [firstPage], cursor: 10 })
      .mockResolvedValueOnce({ pages: [secondPage], cursor: 10 });

    const result = await ingestWebsiteKnowledge(input());

    expect(getCrawlPages).toHaveBeenCalledTimes(2);
    expect(result.status).toBe('partial');
    expect(result.discoveredPages).toBe(2);
    expect(result.issues).toContainEqual({
      stage: 'page_listing',
      code: 'PAGINATION_LOOP',
    });
    expect(persistKnowledgeChunks).toHaveBeenCalledTimes(2);
  });

  it('bounds pagination requests when the API keeps advancing without returning pages', async () => {
    getCrawlPages.mockImplementation(async (_crawlId, { cursor }) => ({
      pages: [],
      cursor: cursor + 1,
    }));

    const result = await ingestWebsiteKnowledge(input({ maxPages: 3 }));

    expect(getCrawlPages).toHaveBeenCalledTimes(3);
    expect(result.status).toBe('partial');
    expect(result.issues).toContainEqual({
      stage: 'page_listing',
      code: 'PAGE_LIST_REQUEST_LIMIT',
    });
  });

  it('records an individual page retrieval failure and continues with later pages', async () => {
    getCrawlPages.mockResolvedValue({ pages: [firstPage, secondPage] });
    retrievePage
      .mockRejectedValueOnce(new Error('private Olostep response details'))
      .mockResolvedValueOnce({ markdown_content: '# Delivery Policy\n\nDelivery takes 3 days.' });

    const result = await ingestWebsiteKnowledge(input());

    expect(retrievePage).toHaveBeenCalledTimes(2);
    expect(persistKnowledgeChunks).toHaveBeenCalledOnce();
    expect(result).toMatchObject({
      status: 'partial',
      retrievedPages: 1,
      failedPages: 1,
      insertedChunks: 1,
    });
    expect(result.issues).toContainEqual({
      stage: 'retrieval',
      code: 'PAGE_RETRIEVAL_FAILED',
      pageIndex: 0,
    });
    expect(JSON.stringify(result)).not.toContain('private Olostep response details');
  });

  it('reports discovered pages with no successful retrieval as partial', async () => {
    getCrawlPages.mockResolvedValue({ pages: [firstPage] });
    retrievePage.mockRejectedValue(new Error('private Olostep response details'));

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'partial',
      discoveredPages: 1,
      retrievedPages: 0,
      processedChunks: 0,
      failedPages: 1,
      issues: [{ stage: 'retrieval', code: 'PAGE_RETRIEVAL_FAILED', pageIndex: 0 }],
    });
    expect(persistKnowledgeChunks).not.toHaveBeenCalled();
    expect(JSON.stringify(result)).not.toContain('private Olostep response details');
  });

  it('never reports successful ingestion when a retrieved page has no usable Markdown', async () => {
    retrievePage.mockResolvedValue({ markdown_content: ' \r\n\t ' });

    const result = await ingestWebsiteKnowledge(input());

    expect(result).toMatchObject({
      status: 'partial',
      retrievedPages: 1,
      skippedPages: 1,
      processedChunks: 0,
    });
    expect(result.issues).toContainEqual({
      stage: 'processing',
      code: 'EMPTY_MARKDOWN',
      pageIndex: 0,
    });
    expect(persistKnowledgeChunks).not.toHaveBeenCalled();
  });

  it('records page persistence failures without discarding other pages', async () => {
    getCrawlPages.mockResolvedValue({ pages: [firstPage, secondPage] });
    persistKnowledgeChunks
      .mockRejectedValueOnce(new Error('private database details'))
      .mockResolvedValueOnce({ total: 1, inserted: 1, updated: 0, skipped: 0 });

    const result = await ingestWebsiteKnowledge(input());

    expect(persistKnowledgeChunks).toHaveBeenCalledTimes(2);
    expect(result).toMatchObject({
      status: 'partial',
      processedChunks: 2,
      insertedChunks: 1,
      failedChunks: 1,
      failedPages: 1,
    });
    expect(result.issues).toContainEqual({
      stage: 'persistence',
      code: 'PAGE_PERSISTENCE_FAILED',
      pageIndex: 0,
    });
    expect(JSON.stringify(result)).not.toContain('private database details');
  });

  it('rejects invalid ingestion limits before starting the crawl', async () => {
    await expect(ingestWebsiteKnowledge(input({ maxPages: 101 }))).rejects.toMatchObject({
      code: 'INVALID_INGESTION_OPTIONS',
      statusCode: 400,
    });
    await expect(ingestWebsiteKnowledge(input({ maxPollAttempts: 0 }))).rejects.toMatchObject({
      code: 'INVALID_INGESTION_OPTIONS',
      statusCode: 400,
    });
    await expect(ingestWebsiteKnowledge(input({ pageListLimit: 51 }))).rejects.toMatchObject({
      code: 'INVALID_INGESTION_OPTIONS',
      statusCode: 400,
    });
    expect(startCrawl).not.toHaveBeenCalled();
  });
});
