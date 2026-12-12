import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { searchKnowledge } from '../src/services/olostep/knowledgeRetrievalService.js';

vi.mock('../src/services/olostep/knowledgeRetrievalService.js', () => ({
  searchKnowledge: vi.fn(),
}));

describe('GET /api/stores/current/knowledge/search', () => {
  const firstUserId = new mongoose.Types.ObjectId();
  const firstStoreId = new mongoose.Types.ObjectId();
  const secondUserId = new mongoose.Types.ObjectId();
  const secondStoreId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.restoreAllMocks();
    searchKnowledge.mockReset();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function authorizeUsers() {
    const users = new Map([
      [firstUserId.toString(), { _id: firstUserId, storeId: firstStoreId }],
      [secondUserId.toString(), { _id: secondUserId, storeId: secondStoreId }],
    ]);
    vi.spyOn(User, 'findById').mockImplementation((userId) => ({
      select: vi.fn().mockResolvedValue(users.get(userId.toString())),
    }));
  }

  function tokenFor(userId) {
    return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: '1h' });
  }

  it('rejects unauthenticated requests', async () => {
    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns' });

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe('UNAUTHORIZED');
    expect(searchKnowledge).not.toHaveBeenCalled();
  });

  it('returns source-attributed results scoped to each authenticated merchant store', async () => {
    authorizeUsers();
    searchKnowledge.mockImplementation(async ({ storeId }) => [
      {
        storeId,
        sourceUrl: `https://shop.example/${storeId.toString()}`,
        category: 'RETURNS',
        content: 'Returns are accepted within 14 days.',
      },
    ]);

    const firstResponse = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns', category: 'RETURNS', limit: '4' })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);
    const secondResponse = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns' })
      .set('Authorization', `Bearer ${tokenFor(secondUserId)}`);

    expect(firstResponse.status).toBe(200);
    expect(firstResponse.body.results[0]).toMatchObject({
      sourceUrl: `https://shop.example/${firstStoreId.toString()}`,
      category: 'RETURNS',
    });
    expect(secondResponse.status).toBe(200);
    expect(secondResponse.body.results[0].sourceUrl).toContain(secondStoreId.toString());
    expect(searchKnowledge).toHaveBeenNthCalledWith(1, {
      storeId: firstStoreId,
      query: 'returns',
      category: 'RETURNS',
      limit: 4,
    });
    expect(searchKnowledge).toHaveBeenNthCalledWith(2, {
      storeId: secondStoreId,
      query: 'returns',
      category: undefined,
      limit: undefined,
    });
  });

  it('rejects a client-supplied storeId query parameter', async () => {
    authorizeUsers();

    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns', storeId: secondStoreId.toString() })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(searchKnowledge).not.toHaveBeenCalled();
  });

  it('ignores a storeId in the GET body and uses the authenticated store', async () => {
    authorizeUsers();
    searchKnowledge.mockResolvedValue([]);

    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns' })
      .send({ storeId: secondStoreId.toString() })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(200);
    expect(searchKnowledge).toHaveBeenCalledWith({
      storeId: firstStoreId,
      query: 'returns',
      category: undefined,
      limit: undefined,
    });
  });

  it.each([
    ['missing query', {}],
    ['blank query', { q: '  ' }],
    ['invalid category', { q: 'returns', category: 'PAYMENT' }],
    ['invalid limit', { q: 'returns', limit: '0' }],
    ['non-integer limit', { q: 'returns', limit: '1.5' }],
  ])('rejects %s', async (_label, query) => {
    authorizeUsers();

    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query(query)
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe('VALIDATION_ERROR');
    expect(searchKnowledge).not.toHaveBeenCalled();
  });

  it('returns an empty results array when no chunks match', async () => {
    authorizeUsers();
    searchKnowledge.mockResolvedValue([]);

    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'unknown phrase' })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(200);
    expect(response.body).toEqual({ results: [] });
  });

  it('returns a sanitized error when retrieval fails', async () => {
    authorizeUsers();
    searchKnowledge.mockRejectedValue(new Error('Mongo connection string leaked'));

    const response = await request(app)
      .get('/api/stores/current/knowledge/search')
      .query({ q: 'returns' })
      .set('Authorization', `Bearer ${tokenFor(firstUserId)}`);

    expect(response.status).toBe(500);
    expect(response.body.error).toEqual({
      code: 'KNOWLEDGE_SEARCH_FAILED',
      message: 'Knowledge search failed',
    });
    expect(JSON.stringify(response.body)).not.toContain('Mongo connection string leaked');
  });
});
