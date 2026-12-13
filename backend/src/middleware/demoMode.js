import { AppError } from './errorHandler.js';

export function demoReadOnlyMiddleware(req, _res, next) {
  if (req.isDemo) {
    return next(
      new AppError(
        'Demo accounts are read-only. Create a merchant account to change order data.',
        403,
        'DEMO_READ_ONLY'
      )
    );
  }
  return next();
}
