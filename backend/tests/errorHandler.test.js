import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/config/env.js', () => ({
  env: { NODE_ENV: 'production' },
}));

import { errorHandler } from '../src/middleware/errorHandler.js';

describe('production error handling', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('does not expose internal error details in logs or responses', () => {
    const secretDetail = 'database-password=must-not-be-logged';
    const error = new Error(secretDetail);
    const log = vi.spyOn(console, 'error').mockImplementation(() => {});
    const response = {
      status: vi.fn(function (statusCode) {
        this.statusCode = statusCode;
        return this;
      }),
      json: vi.fn(function (body) {
        this.body = body;
        return this;
      }),
    };

    errorHandler(error, {}, response, vi.fn());

    expect(log).toHaveBeenCalledWith('[Error]', {
      name: 'Error',
      code: 'INTERNAL_ERROR',
      statusCode: 500,
    });
    expect(JSON.stringify(log.mock.calls)).not.toContain(secretDetail);
    expect(response.statusCode).toBe(500);
    expect(response.body.error.message).toBe('Internal server error');
    expect(JSON.stringify(response.body)).not.toContain(secretDetail);
  });
});
