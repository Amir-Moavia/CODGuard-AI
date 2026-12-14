import { Router } from 'express';
import { z } from 'zod';
import { searchStoreKnowledge } from '../controllers/knowledgeController.js';
import { authMiddleware } from '../middleware/auth.js';
import { validate } from '../middleware/validate.js';
import { KnowledgeChunk } from '../models/KnowledgeChunk.js';
import { Store } from '../models/Store.js';
import { AppError } from '../middleware/errorHandler.js';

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

const storeSettingsSchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    websiteUrl: z.string().url().optional().or(z.literal('')),
    highValueThresholdPKR: z.number().finite().min(0).optional(),
    duplicateWindowHours: z.number().int().min(1).max(720).optional(),
    maxFollowUps: z.number().int().min(0).max(20).optional(),
    followUpIntervalMinutes: z.number().int().min(5).max(10080).optional(),
  })
  .strict();

router.patch(
  '/',
  authMiddleware,
  validate(storeSettingsSchema),
  async (req, res, next) => {
    try {
      if (!req.storeId) {
        throw new AppError('Store not found for authenticated user', 404, 'STORE_NOT_FOUND');
      }
      if (req.isDemo) {
        throw new AppError('Demo store settings are managed separately', 403, 'DEMO_SETTINGS_READ_ONLY');
      }
      const store = await Store.findOneAndUpdate(
        { _id: req.storeId, ownerId: req.user._id },
        {
          $set: {
            ...(req.body.name ? { name: req.body.name } : {}),
            ...(req.body.websiteUrl !== undefined ? { websiteUrl: req.body.websiteUrl } : {}),
            ...(req.body.highValueThresholdPKR !== undefined ? { 'settings.highValueThresholdPKR': req.body.highValueThresholdPKR } : {}),
            ...(req.body.duplicateWindowHours !== undefined ? { 'settings.duplicateWindowHours': req.body.duplicateWindowHours } : {}),
            ...(req.body.maxFollowUps !== undefined ? { 'settings.maxFollowUps': req.body.maxFollowUps } : {}),
            ...(req.body.followUpIntervalMinutes !== undefined ? { 'settings.followUpIntervalMinutes': req.body.followUpIntervalMinutes } : {}),
          },
        },
        { new: true, runValidators: true }
      );
      if (!store) throw new AppError('Store not found', 404, 'STORE_NOT_FOUND');
      return res.json({ store });
    } catch (error) {
      return next(error);
    }
  }
);

router.get(
  '/knowledge/search',
  authMiddleware,
  validate(searchQuerySchema, 'query'),
  searchStoreKnowledge
);

export default router;
