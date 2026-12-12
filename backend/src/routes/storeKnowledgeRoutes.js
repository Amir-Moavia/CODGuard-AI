import { Router } from 'express';
import { z } from 'zod';
import { searchStoreKnowledge } from '../controllers/knowledgeController.js';
import { authMiddleware } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { KnowledgeChunk } from '../models/KnowledgeChunk.js';

const router = Router();
const categoryValues = KnowledgeChunk.schema.path('category').enumValues;
const searchQuerySchema = z
  .object({
    q: z.string().trim().min(1, 'Search query is required'),
    category: z.enum(categoryValues).optional(),
    limit: z
      .string()
      .regex(/^[1-9]\d*$/, 'limit must be a positive integer')
      .transform(Number)
      .refine(Number.isSafeInteger, 'limit must be a positive safe integer')
      .optional(),
  })
  .strict();

router.get(
  '/knowledge/search',
  authMiddleware,
  validate(searchQuerySchema, 'query'),
  searchStoreKnowledge
);

export default router;
