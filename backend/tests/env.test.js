import { describe, it, expect } from 'vitest';
import { parseEnv } from '../src/config/env.js';

describe('Environment Configuration Validation', () => {
  it('allows convenient defaults in development and test', () => {
    const devResult = parseEnv({ NODE_ENV: 'development' });
    expect(devResult.success).toBe(true);
    expect(devResult.data.JWT_SECRET.length).toBeGreaterThanOrEqual(16);
    expect(devResult.data.OLOSTEP_API_KEY).toBe('');
    expect(devResult.data.GEMINI_MODEL).toBe('gemini-3.5-flash-lite');
    expect(devResult.data.ALLOW_SYNTHETIC_TEST_PHONE).toBe('false');

    const testResult = parseEnv({ NODE_ENV: 'test' });
    expect(testResult.success).toBe(true);
    expect(testResult.data.LLM_API_KEY).toBe('');
  });

  it('requires an explicitly configured local demo database and never selects MONGO_URI', () => {
    const missingDemoUri = parseEnv({
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      MONGO_URI: 'mongodb://remote.example/PracticeDB',
    });
    expect(missingDemoUri.success).toBe(false);
    expect(missingDemoUri.error.issues.map(({ path }) => path[0])).toContain('DEMO_MONGO_URI');

    const remoteDemoUri = parseEnv({
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      DEMO_MONGO_URI: 'mongodb+srv://remote.example/codguard_demo',
    });
    expect(remoteDemoUri.success).toBe(false);
    expect(JSON.stringify(remoteDemoUri.error.flatten().fieldErrors)).not.toContain('remote.example');

    const wrongDatabase = parseEnv({
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      DEMO_MONGO_URI: 'mongodb://127.0.0.1:27017/PracticeDB?directConnection=true',
    });
    expect(wrongDatabase.success).toBe(false);

    const isolatedDemo = parseEnv({
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      MONGO_URI: 'mongodb://remote.example/PracticeDB',
      DEMO_MONGO_URI: 'mongodb://127.0.0.1:27017/codguard_demo?directConnection=true',
    });
    expect(isolatedDemo.success).toBe(true);
    expect(isolatedDemo.data.MONGO_URI).toBe(
      'mongodb://127.0.0.1:27017/codguard_demo?directConnection=true'
    );

    const isolatedIpv6Demo = parseEnv({
      NODE_ENV: 'development',
      DEMO_MODE: 'true',
      DEMO_MONGO_URI: 'mongodb://[::1]:27017/codguard_demo?directConnection=true',
    });
    expect(isolatedIpv6Demo.success).toBe(true);
  });

  it('rejects demo database configurations that can discover remote MongoDB members', () => {
    for (const DEMO_MONGO_URI of [
      'mongodb://localhost:27017/codguard_demo?directConnection=true',
      'mongodb://127.0.0.1:27017/codguard_demo',
      'mongodb://127.0.0.1:27017/codguard_demo?replicaSet=demo',
      'mongodb://127.0.0.1:27017/codguard_demo?directConnection=false',
    ]) {
      expect(
        parseEnv({ NODE_ENV: 'development', DEMO_MODE: 'true', DEMO_MONGO_URI }).success
      ).toBe(false);
    }
  });

  it('rejects demo mode in production', () => {
    const result = parseEnv({
      NODE_ENV: 'production',
      DEMO_MODE: 'true',
      DEMO_MONGO_URI: 'mongodb://127.0.0.1:27017/codguard_demo?directConnection=true',
      MONGO_URI: 'mongodb://remote.example/PracticeDB',
      JWT_SECRET: 'a_very_strong_random_production_secret_key_64_chars_long_12345',
      CLIENT_URL: 'https://dashboard.example',
    });
    expect(result.success).toBe(false);
    expect(result.error.issues.map(({ path }) => path[0])).toContain('DEMO_MODE');
  });

  it('only enables synthetic test phones in development', () => {
    const development = parseEnv({
      NODE_ENV: 'development',
      ALLOW_SYNTHETIC_TEST_PHONE: 'true',
    });
    expect(development.success).toBe(true);

    for (const NODE_ENV of ['test', 'production']) {
      const result = parseEnv({
        NODE_ENV,
        ALLOW_SYNTHETIC_TEST_PHONE: 'true',
        ...(NODE_ENV === 'production'
          ? {
              MONGO_URI: 'mongodb://localhost/codguard',
              JWT_SECRET: 'a_very_strong_random_production_secret_key_64_chars_long_12345',
            }
          : {}),
      });
      expect(result.success).toBe(false);
      expect(result.error.issues.map(({ path }) => path[0]).flat()).toContain(
        'ALLOW_SYNTHETIC_TEST_PHONE'
      );
    }

    expect(
      parseEnv({ NODE_ENV: 'development', ALLOW_SYNTHETIC_TEST_PHONE: 'enabled' }).success
    ).toBe(false);
  });

  it('accepts safe Gemini model identifiers and rejects URL path values', () => {
    const configuredModel = parseEnv({
      NODE_ENV: 'development',
      GEMINI_MODEL: 'gemini-3.6-flash',
    });
    expect(configuredModel.success).toBe(true);
    expect(configuredModel.data.GEMINI_MODEL).toBe('gemini-3.6-flash');

    const invalidModel = parseEnv({
      NODE_ENV: 'development',
      GEMINI_MODEL: 'gemini/../unexpected',
    });
    expect(invalidModel.success).toBe(false);
  });

  it('accepts an optional generic LLM provider key', () => {
    const apiKey = 'test-llm-provider-key';
    const configured = parseEnv({
      NODE_ENV: 'development',
      LLM_API_KEY: apiKey,
    });

    expect(configured.success).toBe(true);
    expect(configured.data.LLM_API_KEY).toBe(apiKey);
    expect(JSON.stringify(configured.error?.flatten?.().fieldErrors ?? {})).not.toContain(apiKey);
  });

  it('accepts an optional Olostep key without exposing it in validation errors', () => {
    const apiKey = 'test-olostep-api-key';
    const configured = parseEnv({
      NODE_ENV: 'development',
      OLOSTEP_API_KEY: apiKey,
    });

    expect(configured.success).toBe(true);
    expect(configured.data.OLOSTEP_API_KEY).toBe(apiKey);

    const invalidProductionConfig = parseEnv({
      NODE_ENV: 'production',
      OLOSTEP_API_KEY: apiKey,
    });

    expect(invalidProductionConfig.success).toBe(false);
    expect(JSON.stringify(invalidProductionConfig.error.flatten().fieldErrors)).not.toContain(apiKey);
  });

  it('rejects missing MONGO_URI and weak/default JWT_SECRET in production', () => {
    const missingBoth = parseEnv({ NODE_ENV: 'production' });
    expect(missingBoth.success).toBe(false);

    const predictableSecret = parseEnv({
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/codguard',
      JWT_SECRET: 'dev_jwt_secret_change_in_production_12345',
    });
    expect(predictableSecret.success).toBe(false);

    const paddedPredictableSecret = parseEnv({
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/codguard',
      JWT_SECRET: ' dev_jwt_secret_change_in_production_12345 ',
      CLIENT_URL: 'https://dashboard.example',
    });
    expect(paddedPredictableSecret.success).toBe(false);
  });

  it('accepts valid explicit secrets in production', () => {
    const validProd = parseEnv({
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/codguard',
      JWT_SECRET: 'a_very_strong_random_production_secret_key_64_chars_long_12345',
      CLIENT_URL: 'https://dashboard.example',
    });
    expect(validProd.success).toBe(true);
  });

  it('requires an explicit HTTPS frontend origin in production', () => {
    const productionEnv = {
      NODE_ENV: 'production',
      MONGO_URI: 'mongodb+srv://user:pass@cluster.mongodb.net/codguard',
      JWT_SECRET: 'a_very_strong_random_production_secret_key_64_chars_long_12345',
    };

    expect(parseEnv(productionEnv).success).toBe(false);
    expect(parseEnv({ ...productionEnv, CLIENT_URL: 'http://dashboard.example' }).success).toBe(false);
    expect(parseEnv({ ...productionEnv, CLIENT_URL: 'not-a-url' }).success).toBe(false);
    expect(parseEnv({ ...productionEnv, CLIENT_URL: 'https://dashboard.example' }).success).toBe(true);
  });
});
