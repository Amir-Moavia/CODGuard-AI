import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeChunk } from '../src/models/KnowledgeChunk.js';
import { Store } from '../src/models/Store.js';
import { persistKnowledgeChunks } from '../src/services/olostep/knowledgePersistenceService.js';

describe('persistKnowledgeChunks', () => {
  const ownerId = new mongoose.Types.ObjectId();
  const storeId = new mongoose.Types.ObjectId();
  const sourceUrl = 'https://shop.example/policies/returns?region=pk#returns';

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function prepareSuccessfulOwnershipCheck() {
    vi.spyOn(Store, 'exists').mockResolvedValue({ _id: storeId });
  }

  it('persists validated chunks in bulk and returns inserted, updated, and skipped counts', async () => {
    prepareSuccessfulOwnershipCheck();
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite').mockResolvedValue({
      upsertedCount: 1,
      modifiedCount: 1,
    });

    const result = await persistKnowledgeChunks({
      ownerId,
      storeId,
      sourceUrl,
      title: 'Returns Policy',
      olostepRetrieveId: 'retrieve-123',
      scrapedAt: new Date('2026-12-12T10:00:00.000Z'),
      chunks: [
        {
          content: 'Items may be returned within 14 days.',
          category: 'RETURNS',
          confidence: 0.9,
          reason: 'Matched return policy signals.',
        },
        { content: 'Refunds are processed in five days.', category: 'RETURNS' },
        { content: 'Store credit is available.', category: 'RETURNS' },
      ],
    });

    expect(result).toEqual({ total: 3, inserted: 1, updated: 1, skipped: 1 });
    expect(Store.exists).toHaveBeenCalledWith({ _id: storeId, ownerId });
    expect(bulkWrite).toHaveBeenCalledOnce();
    expect(bulkWrite.mock.calls[0][0]).toHaveLength(3);
  });

  it('associates chunks with the verified store and preserves source attribution and category', async () => {
    prepareSuccessfulOwnershipCheck();
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite').mockResolvedValue({
      upsertedCount: 1,
      modifiedCount: 0,
    });

    await persistKnowledgeChunks({
      ownerId,
      storeId,
      sourceUrl,
      chunks: [{ content: 'Delivery takes three days.', category: 'DELIVERY' }],
    });

    const [operation] = bulkWrite.mock.calls[0][0];
    expect(operation.updateOne.filter).toEqual({
      storeId,
      sourceUrl,
      content: 'Delivery takes three days.',
    });
    expect(operation.updateOne.update.$setOnInsert).toEqual({
      storeId,
      sourceUrl,
      content: 'Delivery takes three days.',
    });
    expect(operation.updateOne.update.$set).toEqual({ category: 'DELIVERY' });
    expect(operation.updateOne.upsert).toBe(true);
  });

  it('does not persist classifier confidence or reason absent from the model schema', async () => {
    prepareSuccessfulOwnershipCheck();
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite').mockResolvedValue({
      upsertedCount: 1,
      modifiedCount: 0,
    });

    await persistKnowledgeChunks({
      ownerId,
      storeId,
      sourceUrl,
      chunks: [
        {
          content: 'The product is made of cotton.',
          category: 'PRODUCT',
          confidence: 0.85,
          reason: 'Matched product details.',
        },
      ],
    });

    const [operation] = bulkWrite.mock.calls[0][0];
    expect(operation.updateOne.update.$set).toEqual({ category: 'PRODUCT' });
    expect(operation.updateOne.update.$setOnInsert).not.toHaveProperty('confidence');
    expect(operation.updateOne.update.$setOnInsert).not.toHaveProperty('reason');
  });

  it('is idempotent when the same source and content are processed again', async () => {
    prepareSuccessfulOwnershipCheck();
    vi.spyOn(KnowledgeChunk, 'bulkWrite')
      .mockResolvedValueOnce({ upsertedCount: 1, modifiedCount: 0 })
      .mockResolvedValueOnce({ upsertedCount: 0, modifiedCount: 0 });
    const input = {
      ownerId,
      storeId,
      sourceUrl,
      chunks: [{ content: 'Returns accepted within 14 days.', category: 'RETURNS' }],
    };

    const firstResult = await persistKnowledgeChunks(input);
    const repeatedResult = await persistKnowledgeChunks(input);

    expect(firstResult).toEqual({ total: 1, inserted: 1, updated: 0, skipped: 0 });
    expect(repeatedResult).toEqual({ total: 1, inserted: 0, updated: 0, skipped: 1 });
    const bulkWrite = KnowledgeChunk.bulkWrite;
    expect(bulkWrite.mock.calls[0][0][0].updateOne.filter).toEqual(
      bulkWrite.mock.calls[1][0][0].updateOne.filter
    );
  });

  it('rejects invalid chunks before accessing the database', async () => {
    const storeExists = vi.spyOn(Store, 'exists');
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite');

    await expect(
      persistKnowledgeChunks({
        ownerId,
        storeId,
        sourceUrl,
        chunks: [{ content: '', category: 'GENERAL' }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_KNOWLEDGE_CHUNK', statusCode: 400 });
    await expect(
      persistKnowledgeChunks({
        ownerId,
        storeId,
        sourceUrl,
        chunks: [{ content: 'content', category: 'PAYMENT' }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_KNOWLEDGE_CHUNK', statusCode: 400 });

    expect(storeExists).not.toHaveBeenCalled();
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it('rejects empty chunk content and empty batches', async () => {
    await expect(
      persistKnowledgeChunks({
        ownerId,
        storeId,
        sourceUrl,
        chunks: [{ content: ' \t ', category: 'GENERAL' }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_KNOWLEDGE_CHUNK' });
    await expect(
      persistKnowledgeChunks({ ownerId, storeId, sourceUrl, chunks: [] })
    ).rejects.toMatchObject({ code: 'INVALID_KNOWLEDGE_CHUNKS' });
  });

  it('rejects a missing store ID before database operations', async () => {
    const storeExists = vi.spyOn(Store, 'exists');
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite');

    await expect(
      persistKnowledgeChunks({
        ownerId,
        sourceUrl,
        chunks: [{ content: 'Store policy content.', category: 'GENERAL' }],
      })
    ).rejects.toMatchObject({ code: 'INVALID_ID', statusCode: 400 });

    expect(storeExists).not.toHaveBeenCalled();
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it('rejects writes when the store does not belong to the authenticated owner', async () => {
    const storeExists = vi.spyOn(Store, 'exists').mockResolvedValue(null);
    const bulkWrite = vi.spyOn(KnowledgeChunk, 'bulkWrite');

    await expect(
      persistKnowledgeChunks({
        ownerId,
        storeId,
        sourceUrl,
        chunks: [{ content: 'Store policy content.', category: 'GENERAL' }],
      })
    ).rejects.toMatchObject({ code: 'STORE_NOT_FOUND', statusCode: 404 });

    expect(storeExists).toHaveBeenCalledWith({ _id: storeId, ownerId });
    expect(bulkWrite).not.toHaveBeenCalled();
  });

  it('propagates database failures for the centralized error handler', async () => {
    prepareSuccessfulOwnershipCheck();
    const databaseError = new Error('Database unavailable');
    vi.spyOn(KnowledgeChunk, 'bulkWrite').mockRejectedValue(databaseError);

    await expect(
      persistKnowledgeChunks({
        ownerId,
        storeId,
        sourceUrl,
        chunks: [{ content: 'Delivery details.', category: 'DELIVERY' }],
      })
    ).rejects.toBe(databaseError);
  });
});
