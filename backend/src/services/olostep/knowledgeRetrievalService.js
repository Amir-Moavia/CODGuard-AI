import { Types } from 'mongoose';
import { AppError } from '../../middleware/errorHandler.js';
import { KnowledgeChunk } from '../../models/KnowledgeChunk.js';

const DEFAULT_RESULT_LIMIT = 5;
const MAX_RESULT_LIMIT = 20;
const CATEGORY_VALUES = KnowledgeChunk.schema.path('category').enumValues;
const OBJECT_ID_PATTERN = /^[a-f\d]{24}$/i;

function validateStoreId(storeId) {
  if (storeId === undefined || storeId === null || storeId === '') {
    throw new AppError('storeId is required', 400, 'STORE_ID_REQUIRED');
  }
  if (storeId instanceof Types.ObjectId) {
    return storeId;
  }
  if (typeof storeId === 'string' && OBJECT_ID_PATTERN.test(storeId)) {
    return new Types.ObjectId(storeId);
  }
  throw new AppError('storeId must be a valid ID', 400, 'INVALID_STORE_ID');
}

function validateQuery(query) {
  if (typeof query !== 'string' || !query.trim()) {
    throw new AppError('query must be a non-empty string', 400, 'INVALID_QUERY');
  }
  return query.trim();
}

function validateCategory(category) {
  if (category !== undefined && !CATEGORY_VALUES.includes(category)) {
    throw new AppError('category is invalid', 400, 'INVALID_KNOWLEDGE_CATEGORY');
  }
}

function resolveLimit(limit) {
  if (limit === undefined) {
    return DEFAULT_RESULT_LIMIT;
  }
  if (!Number.isSafeInteger(limit) || limit < 1) {
    throw new AppError('limit must be a positive integer', 400, 'INVALID_RESULT_LIMIT');
  }
  return Math.min(limit, MAX_RESULT_LIMIT);
}

export async function searchKnowledge(options = {}) {
  if (!options || typeof options !== 'object' || Array.isArray(options)) {
    throw new AppError('search options must be an object', 400, 'INVALID_SEARCH_OPTIONS');
  }

  const { storeId, query, category, limit } = options;
  const validatedStoreId = validateStoreId(storeId);
  const searchQuery = validateQuery(query);
  validateCategory(category);
  const resultLimit = resolveLimit(limit);

  const filter = {
    storeId: validatedStoreId,
    $text: { $search: searchQuery },
    ...(category === undefined ? {} : { category }),
  };

  return KnowledgeChunk.find(filter)
    .sort({ score: { $meta: 'textScore' } })
    .limit(resultLimit)
    .lean();
}
