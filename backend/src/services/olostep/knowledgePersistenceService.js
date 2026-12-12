import { Types } from 'mongoose';
import { KnowledgeChunk } from '../../models/KnowledgeChunk.js';
import { Store } from '../../models/Store.js';

const CHUNK_FIELDS = new Set(['content', 'category', 'confidence', 'reason']);
const INPUT_FIELDS = new Set([
  'ownerId',
  'storeId',
  'sourceUrl',
  'title',
  'olostepRetrieveId',
  'scrapedAt',
  'chunks',
]);
const CATEGORY_VALUES = KnowledgeChunk.schema.path('category').enumValues;

class KnowledgePersistenceError extends Error {
  constructor(message, statusCode, code) {
    super(message);
    this.name = 'KnowledgePersistenceError';
    this.statusCode = statusCode;
    this.code = code;
    this.isOperational = true;
  }
}

function validateInput(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new KnowledgePersistenceError(
      'Knowledge persistence input must be an object',
      400,
      'INVALID_KNOWLEDGE_INPUT'
    );
  }
  if (Object.keys(input).some((key) => !INPUT_FIELDS.has(key))) {
    throw new KnowledgePersistenceError(
      'Knowledge persistence input contains unsupported fields',
      400,
      'INVALID_KNOWLEDGE_INPUT'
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
  throw new KnowledgePersistenceError(`${fieldName} must be a valid ID`, 400, 'INVALID_ID');
}

function validateSourceUrl(sourceUrl) {
  if (
    typeof sourceUrl !== 'string' ||
    !sourceUrl ||
    sourceUrl !== sourceUrl.trim()
  ) {
    throw new KnowledgePersistenceError(
      'sourceUrl must be a valid HTTP or HTTPS URL',
      400,
      'INVALID_SOURCE_URL'
    );
  }

  let parsedUrl;
  try {
    parsedUrl = new URL(sourceUrl);
  } catch {
    throw new KnowledgePersistenceError(
      'sourceUrl must be a valid HTTP or HTTPS URL',
      400,
      'INVALID_SOURCE_URL'
    );
  }
  if (!['http:', 'https:'].includes(parsedUrl.protocol)) {
    throw new KnowledgePersistenceError(
      'sourceUrl must be a valid HTTP or HTTPS URL',
      400,
      'INVALID_SOURCE_URL'
    );
  }

  return sourceUrl;
}

function validateChunks(chunks) {
  if (!Array.isArray(chunks) || chunks.length === 0) {
    throw new KnowledgePersistenceError(
      'At least one knowledge chunk is required',
      400,
      'INVALID_KNOWLEDGE_CHUNKS'
    );
  }

  return chunks.map((chunk, index) => {
    if (!chunk || typeof chunk !== 'object' || Array.isArray(chunk)) {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} must be an object`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    if (Object.keys(chunk).some((key) => !CHUNK_FIELDS.has(key))) {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} contains unsupported fields`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    if (typeof chunk.content !== 'string' || !chunk.content.trim()) {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} must have non-empty content`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    if (!CATEGORY_VALUES.includes(chunk.category)) {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} has an invalid category`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    if (
      chunk.confidence !== undefined &&
      (typeof chunk.confidence !== 'number' ||
        !Number.isFinite(chunk.confidence) ||
        chunk.confidence < 0 ||
        chunk.confidence > 1)
    ) {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} has an invalid confidence`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    if (chunk.reason !== undefined && typeof chunk.reason !== 'string') {
      throw new KnowledgePersistenceError(
        `Knowledge chunk at index ${index} has an invalid reason`,
        400,
        'INVALID_KNOWLEDGE_CHUNK'
      );
    }
    return chunk;
  });
}

function validateOptionalMetadata(input) {
  const metadata = {};
  if (input.title !== undefined) {
    if (typeof input.title !== 'string') {
      throw new KnowledgePersistenceError('title must be a string', 400, 'INVALID_KNOWLEDGE_INPUT');
    }
    metadata.title = input.title;
  }
  if (input.olostepRetrieveId !== undefined) {
    if (typeof input.olostepRetrieveId !== 'string') {
      throw new KnowledgePersistenceError(
        'olostepRetrieveId must be a string',
        400,
        'INVALID_KNOWLEDGE_INPUT'
      );
    }
    metadata.olostepRetrieveId = input.olostepRetrieveId;
  }
  if (input.scrapedAt !== undefined) {
    if (
      !(input.scrapedAt instanceof Date) &&
      (typeof input.scrapedAt !== 'string' || !input.scrapedAt.trim())
    ) {
      throw new KnowledgePersistenceError(
        'scrapedAt must be a valid date',
        400,
        'INVALID_KNOWLEDGE_INPUT'
      );
    }
    const scrapedAt = input.scrapedAt instanceof Date ? input.scrapedAt : new Date(input.scrapedAt);
    if (Number.isNaN(scrapedAt.getTime())) {
      throw new KnowledgePersistenceError(
        'scrapedAt must be a valid date',
        400,
        'INVALID_KNOWLEDGE_INPUT'
      );
    }
    metadata.scrapedAt = scrapedAt;
  }
  return metadata;
}

export async function persistKnowledgeChunks(input) {
  validateInput(input);

  const ownerId = validateObjectId(input.ownerId, 'ownerId');
  const storeId = validateObjectId(input.storeId, 'storeId');
  const sourceUrl = validateSourceUrl(input.sourceUrl);
  const chunks = validateChunks(input.chunks);
  const metadata = validateOptionalMetadata(input);

  const ownedStore = await Store.exists({ _id: storeId, ownerId });
  if (!ownedStore) {
    throw new KnowledgePersistenceError(
      'Store not found for authenticated merchant',
      404,
      'STORE_NOT_FOUND'
    );
  }

  const operations = chunks.map((chunk) => ({
    updateOne: {
      filter: { storeId, sourceUrl, content: chunk.content },
      update: {
        $set: { category: chunk.category, ...metadata },
        $setOnInsert: { storeId, sourceUrl, content: chunk.content },
      },
      upsert: true,
    },
  }));
  const result = await KnowledgeChunk.bulkWrite(operations);

  const inserted = result.upsertedCount || 0;
  const updated = result.modifiedCount || 0;
  return {
    total: operations.length,
    inserted,
    updated,
    skipped: operations.length - inserted - updated,
  };
}
