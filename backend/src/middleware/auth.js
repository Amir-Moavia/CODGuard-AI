import jwt from 'jsonwebtoken';
import { env } from '../config/env.js';
import { AppError } from './errorHandler.js';
import { User } from '../models/User.js';

export async function authMiddleware(req, _res, next) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return next(new AppError('Authentication token required', 401, 'UNAUTHORIZED'));
  }

  const token = authHeader.slice(7);
  let payload;
  try {
    payload = jwt.verify(token, env.JWT_SECRET);
  } catch {
    return next(new AppError('Invalid or expired authentication token', 401, 'UNAUTHORIZED'));
  }

  try {
    const user = await User.findById(payload.sub).select('-passwordHash');
    if (!user) {
      return next(new AppError('User account no longer exists', 401, 'UNAUTHORIZED'));
    }
    req.user = user;
    req.isDemo = user.isDemo === true;
    // Bind authenticated store scope so downstream handlers never trust client-supplied storeId
    req.storeId = user.storeId || null;
    return next();
  } catch (dbError) {
    return next(dbError);
  }
}
