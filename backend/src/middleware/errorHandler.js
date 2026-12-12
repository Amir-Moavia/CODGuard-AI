import { env } from '../config/env.js';

/**
 * Custom application error for predictable HTTP error responses.
 */
export class AppError extends Error {
  constructor(message, statusCode = 500, code = 'INTERNAL_ERROR', details = undefined) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.isOperational = true;
  }
}

export function notFoundHandler(req, _res, next) {
  next(new AppError(`Route not found: ${req.method} ${req.originalUrl}`, 404, 'NOT_FOUND'));
}

function safeErrorLogMetadata(err, code, statusCode) {
  const name = typeof err?.name === 'string' && /^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(err.name)
    ? err.name
    : 'Error';
  const safeCode = typeof code === 'string' && /^[A-Z0-9_]{1,64}$/.test(code)
    ? code
    : 'INTERNAL_ERROR';

  return { name, code: safeCode, statusCode };
}

export function errorHandler(err, _req, res, _next) {
  let statusCode = err.statusCode || 500;
  let code = err.code || 'INTERNAL_ERROR';
  let message = err.message || 'An unexpected error occurred';
  let details = err.details;

  if (err.name === 'ValidationError') {
    statusCode = 400;
    code = 'MONGOOSE_VALIDATION_ERROR';
    message = 'Database validation failed';
    details = Object.values(err.errors).map((e) => e.message);
  } else if (err.code === 11000) {
    statusCode = 409;
    code = 'DUPLICATE_KEY';
    message = 'A record with this unique value already exists';
  } else if (err.name === 'CastError') {
    statusCode = 400;
    code = 'INVALID_ID';
    message = `Invalid identifier for ${err.path}`;
  }

  if (statusCode >= 500) {
    if (env.NODE_ENV === 'production') {
      console.error('[Error]', safeErrorLogMetadata(err, code, statusCode));
    } else if (env.NODE_ENV !== 'test') {
      console.error('[Error]', err);
    }
    if (env.NODE_ENV === 'production' && !err.isOperational) {
      message = 'Internal server error';
      details = undefined;
    } else if (statusCode === 500 && !err.isOperational && process.env.NODE_ENV === 'production') {
      message = 'Internal server error';
      details = undefined;
    }
  }

  res.status(statusCode).json({
    error: {
      code,
      message,
      ...(details ? { details } : {}),
    },
  });
}
