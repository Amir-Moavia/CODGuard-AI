import mongoose from 'mongoose';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeChunk } from '../src/models/KnowledgeChunk.js';
import { searchKnowledge } from '../src/services/olostep/knowledgeRetrievalService.js';

describe('searchKnowledge', () => {
  const storeId = new mongoose.Types.ObjectId();

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function mockSearchResults(results = []) {
    const query = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockResolvedValue(results),
    };
    const find = vi.spyOn(KnowledgeChunk, 'find').mockReturnValue(query);
    return { find, query };
  }

  it('searches keywords using the indexed text fields and returns relevant chunks', async () => {
    const chunks = [
      {
        _id: new mongoose.Types.ObjectId(),
        content: 'Returns are accepted within 14 days.',
        sourceUrl: 'https://shop.example/returns',
        category: 'RETURNS',
        score: 2.4,
      },
    ];
    const { find, query } = mockSearchResults(chunks);

    const result = await searchKnowledge({ storeId: storeId.toString(), query: ' return policy ' });

    expect(find).toHaveBeenCalledWith({ storeId, $text: { $search: 'return policy' } });
    expect(query.sort).toHaveBeenCalledWith({ score: { $meta: 'textScore' } });
    expect(query.limit).toHaveBeenCalledWith(5);
    expect(query.lean).toHaveBeenCalledOnce();
    expect(result).toBe(chunks);
    expect(result[0]).toMatchObject({
      sourceUrl: 'https://shop.example/returns',
      category: 'RETURNS',
    });
  });

  it('scopes every search to the supplied store and applies category filtering', async () => {
    const { find } = mockSearchResults();

    await searchKnowledge({ storeId, query: 'delivery times', category: 'DELIVERY' });

    expect(find).toHaveBeenCalledWith({
      storeId,
      $text: { $search: 'delivery times' },
      category: 'DELIVERY',
    });
  });

  it('caps requested limits at the configured maximum', async () => {
    const { query } = mockSearchResults();

    await searchKnowledge({ storeId, query: 'shipping', limit: 500 });

    expect(query.limit).toHaveBeenCalledWith(20);
  });

  it('rejects a missing or invalid store ID before querying', async () => {
    const find = vi.spyOn(KnowledgeChunk, 'find');

    await expect(searchKnowledge({ query: 'returns' })).rejects.toMatchObject({
      code: 'STORE_ID_REQUIRED',
      statusCode: 400,
    });
    await expect(searchKnowledge({ storeId: 'not-an-id', query: 'returns' })).rejects.toMatchObject({
      code: 'INVALID_STORE_ID',
      statusCode: 400,
    });

    expect(find).not.toHaveBeenCalled();
  });

  it('rejects invalid queries and categories before querying', async () => {
    const find = vi.spyOn(KnowledgeChunk, 'find');

    await expect(searchKnowledge({ storeId, query: ' \t ' })).rejects.toMatchObject({
      code: 'INVALID_QUERY',
      statusCode: 400,
    });
    await expect(
      searchKnowledge({ storeId, query: 'delivery', category: 'PAYMENT' })
    ).rejects.toMatchObject({ code: 'INVALID_KNOWLEDGE_CATEGORY', statusCode: 400 });

    expect(find).not.toHaveBeenCalled();
  });

  it('returns an empty result when the text search has no matches', async () => {
    const { query } = mockSearchResults([]);

    await expect(searchKnowledge({ storeId, query: 'unknown phrase' })).resolves.toEqual([]);
    expect(query.limit).toHaveBeenCalledWith(5);
  });

  it('propagates database errors for centralized handling', async () => {
    const databaseError = new Error('Database unavailable');
    const query = {
      sort: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      lean: vi.fn().mockRejectedValue(databaseError),
    };
    vi.spyOn(KnowledgeChunk, 'find').mockReturnValue(query);

    await expect(searchKnowledge({ storeId, query: 'returns' })).rejects.toBe(databaseError);
  });

  it('rejects invalid result limits', async () => {
    const find = vi.spyOn(KnowledgeChunk, 'find');

    await expect(searchKnowledge({ storeId, query: 'returns', limit: 0 })).rejects.toMatchObject({
      code: 'INVALID_RESULT_LIMIT',
      statusCode: 400,
    });
    await expect(searchKnowledge({ storeId, query: 'returns', limit: 1.5 })).rejects.toMatchObject({
      code: 'INVALID_RESULT_LIMIT',
      statusCode: 400,
    });
    expect(find).not.toHaveBeenCalled();
  });
});
