import { AppError } from '../middleware/errorHandler.js';
import { searchKnowledge } from '../services/olostep/knowledgeRetrievalService.js';

export async function searchStoreKnowledge(req, res, next) {
  try {
    if (!req.storeId) {
      throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
    }

    const { q: query, category, limit } = req.query;
    const results = await searchKnowledge({
      storeId: req.storeId,
      query,
      category,
      limit,
    });

    return res.json({ results });
  } catch (error) {
    if (Number.isInteger(error?.statusCode) && error.statusCode < 500) {
      return next(error);
    }
    return next(new AppError('Knowledge search failed', 500, 'KNOWLEDGE_SEARCH_FAILED'));
  }
}
