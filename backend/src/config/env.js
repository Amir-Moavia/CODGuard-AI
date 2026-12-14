import dotenv from 'dotenv';
import { z } from 'zod';

if (process.env.NODE_ENV !== 'test' && !process.env.DEMO_MONGO_URI) {
  dotenv.config();
}

const DEV_FALLBACK_JWT_SECRET = 'dev_jwt_secret_change_in_production_12345';
const DEFAULT_CLIENT_URL = 'http://localhost:5173';

export function isLocalDemoMongoUri(uri) {
  if (typeof uri !== 'string' || uri.length === 0) return false;

  try {
    const parsed = new URL(uri);
    const searchParams = [...parsed.searchParams.entries()];
    const directConnectionOnly =
      searchParams.length === 1 &&
      searchParams[0][0] === 'directConnection' &&
      searchParams[0][1] === 'true';

    return (
      parsed.protocol === 'mongodb:' &&
      ['127.0.0.1', '[::1]'].includes(parsed.hostname) &&
      parsed.pathname === '/codguard_demo' &&
      !parsed.username &&
      !parsed.password &&
      !parsed.hash &&
      directConnectionOnly
    );
  } catch {
    return false;
  }
}

const envSchema = z
  .object({
    PORT: z.coerce.number().int().positive().default(5000),
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    CLIENT_URL: z.string().url().default(DEFAULT_CLIENT_URL),
    MONGO_URI: z.string().optional().default(''),
    DEMO_MONGO_URI: z.string().optional().default(''),
    JWT_SECRET: z.string().optional(),
    JWT_EXPIRES_IN: z.string().min(1).default('7d'),
    OLOSTEP_API_KEY: z.string().optional().default(''),
    LLM_PROVIDER: z.enum(['gemini', 'openai']).default('gemini'),
    LLM_API_KEY: z.string().optional().default(''),
    GEMINI_API_KEY: z.string().optional().default(''),
    ALLOW_SYNTHETIC_TEST_PHONE: z.enum(['true', 'false']).default('false'),
    GEMINI_MODEL: z
      .string()
      .trim()
      .min(1)
      .max(100)
      .regex(/^[a-z0-9][a-z0-9.-]*$/)
      .default('gemini-3.5-flash-lite'),
    WHATSAPP_MODE: z.enum(['SIMULATOR', 'CLOUD_API']).default('SIMULATOR'),
    WHATSAPP_VERIFY_TOKEN: z.string().optional().default(''),
    WHATSAPP_ACCESS_TOKEN: z.string().optional().default(''),
    WHATSAPP_APP_SECRET: z.string().optional().default(''),
    WHATSAPP_PHONE_NUMBER_ID: z.string().optional().default(''),
    WHATSAPP_API_VERSION: z.string().trim().regex(/^v\d+(?:\.\d+)*$/).default('v22.0'),
    DEMO_MODE: z.enum(['true', 'false']).default('false'),
    DEMO_USER_NAME: z.string().trim().min(1).max(100).default('CODGuard Demo Merchant'),
    DEMO_USER_EMAIL: z.string().trim().email().default('demo@codguard.local'),
    DEMO_STORE_NAME: z.string().trim().min(1).max(120).default('CODGuard Demo Store'),
  })
  .superRefine((data, ctx) => {
    if (
      data.ALLOW_SYNTHETIC_TEST_PHONE === 'true' &&
      data.NODE_ENV !== 'development'
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['ALLOW_SYNTHETIC_TEST_PHONE'],
        message: 'Synthetic test phone is only available in development',
      });
    }

    if (data.NODE_ENV === 'production') {
      if (data.DEMO_MODE === 'true') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEMO_MODE'],
          message: 'Demo mode is not permitted in production',
        });
      }
      if (!data.MONGO_URI || !data.MONGO_URI.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['MONGO_URI'],
          message: 'MONGO_URI is required in production',
        });
      }
      if (!data.JWT_SECRET || data.JWT_SECRET.trim().length < 32) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'JWT_SECRET must be explicitly set and at least 32 characters in production',
        });
      }
      if (data.JWT_SECRET?.trim() === DEV_FALLBACK_JWT_SECRET) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_SECRET'],
          message: 'Predictable default JWT_SECRET is not allowed in production',
        });
      }
      let clientUrl;
      try {
        clientUrl = new URL(data.CLIENT_URL);
      } catch {
        clientUrl = null;
      }
      if (
        !clientUrl ||
        data.CLIENT_URL === DEFAULT_CLIENT_URL ||
        clientUrl.protocol !== 'https:' ||
        clientUrl.username ||
        clientUrl.password ||
        clientUrl.pathname !== '/' ||
        clientUrl.search ||
        clientUrl.hash
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['CLIENT_URL'],
          message: 'CLIENT_URL must be an explicit HTTPS origin in production',
        });
      }
    }

    if (data.DEMO_MODE === 'true') {
      if (!data.DEMO_MONGO_URI.trim()) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEMO_MONGO_URI'],
          message: 'DEMO_MONGO_URI is required when DEMO_MODE=true',
        });
      } else if (!isLocalDemoMongoUri(data.DEMO_MONGO_URI)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['DEMO_MONGO_URI'],
          message: 'DEMO_MONGO_URI must target local codguard_demo with directConnection=true',
        });
      }
    }
  })
  .transform((data) => ({
    ...data,
    MONGO_URI: data.DEMO_MODE === 'true' ? data.DEMO_MONGO_URI : data.MONGO_URI,
    JWT_SECRET:
      data.JWT_SECRET && data.JWT_SECRET.trim().length > 0
        ? data.JWT_SECRET.trim()
        : DEV_FALLBACK_JWT_SECRET,
  }));

export function parseEnv(rawEnv = process.env) {
  return envSchema.safeParse(rawEnv);
}

const parsed = parseEnv(process.env);

if (!parsed.success) {
  console.error('Invalid environment configuration:', parsed.error.flatten().fieldErrors);
  process.exit(1);
}

export const env = parsed.data;
