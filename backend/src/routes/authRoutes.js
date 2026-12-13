import { Router } from 'express';
import { z } from 'zod';
import { register, login, demoLogin, me } from '../controllers/authController.js';
import { validate } from '../middleware/validate.js';
import { authMiddleware } from '../middleware/auth.js';
import { createRateLimiter } from '../middleware/rateLimit.js';

const router = Router();
const authRateLimiter = createRateLimiter({ windowMs: 15 * 60 * 1000, max: 20 });

const emailSchema = z.string().trim().toLowerCase().email();

const registerSchema = z.object({
  name: z.string().min(2).max(100),
  email: emailSchema,
  password: z.string().min(6).max(128),
  storeName: z.string().min(2).max(120).optional(),
  websiteUrl: z.string().url().optional().or(z.literal('')),
});

const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1),
});

router.post('/register', authRateLimiter, validate(registerSchema), register);
router.post('/login', authRateLimiter, validate(loginSchema), login);
router.post('/demo', authRateLimiter, demoLogin);
router.get('/me', authMiddleware, me);

export default router;
