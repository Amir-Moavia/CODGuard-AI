import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { User } from '../models/User.js';
import { Store } from '../models/Store.js';
import { AppError } from '../middleware/errorHandler.js';
import { ensureDemoData } from '../services/demoDataService.js';

function signToken(userId) {
  return jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, {
    expiresIn: env.JWT_EXPIRES_IN,
  });
}

function extractDomain(websiteUrl) {
  if (!websiteUrl) return '';
  try {
    return new URL(websiteUrl).hostname;
  } catch {
    return '';
  }
}

function formatUserResponse(user) {
  return {
    id: user._id,
    name: user.name,
    email: user.email,
    role: user.role,
    storeId: user.storeId,
    isDemo: user.isDemo === true,
  };
}

function isTransactionUnsupportedError(error) {
  const msg = error?.message || '';
  return (
    error?.code === 20 ||
    error?.codeName === 'IllegalOperation' ||
    msg.includes('Transaction numbers are only allowed on a replica set') ||
    msg.includes('sessions are not supported')
  );
}

async function createMerchantAndStore({ name, email, passwordHash, storeName, websiteUrl }, session = null) {
  const userOpts = session ? { session } : {};
  const [user] = await User.create([{ name, email, passwordHash, role: 'MERCHANT' }], userOpts);

  let store;
  try {
    const [createdStore] = await Store.create(
      [
        {
          ownerId: user._id,
          name: storeName || `${name}'s Store`,
          websiteUrl: websiteUrl || '',
          domain: extractDomain(websiteUrl),
        },
      ],
      userOpts
    );
    store = createdStore;

    user.storeId = store._id;
    await user.save(userOpts);
    return { user, store };
  } catch (error) {
    // Compensating rollback when running without an active MongoDB transaction
    if (!session) {
      if (store?._id) {
        await Store.deleteOne({ _id: store._id }).catch(() => {});
      }
      if (user?._id) {
        await User.deleteOne({ _id: user._id }).catch(() => {});
      }
    }
    throw error;
  }
}

export async function register(req, res, next) {
  try {
    const { name, email, password, storeName, websiteUrl } = req.body;

    const existing = await User.findOne({ email });
    if (existing) {
      throw new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS');
    }

    const passwordHash = await bcrypt.hash(password, 10);
    const payload = { name, email, passwordHash, storeName, websiteUrl };

    let result;
    let session = null;

    try {
      session = await mongoose.startSession();
      await session.withTransaction(async () => {
        result = await createMerchantAndStore(payload, session);
      });
    } catch (txError) {
      if (!isTransactionUnsupportedError(txError)) {
        throw txError;
      }
      // Fallback to compensating rollback if MongoDB deployment does not support transactions
      result = await createMerchantAndStore(payload, null);
    } finally {
      if (session) {
        await session.endSession().catch(() => {});
      }
    }

    const { user, store } = result;
    const token = signToken(user._id);

    res.status(201).json({
      token,
      user: formatUserResponse(user),
      store,
    });
  } catch (error) {
    if (error?.code === 11000 && error?.keyPattern?.email) {
      return next(new AppError('An account with this email already exists', 409, 'EMAIL_EXISTS'));
    }
    return next(error);
  }
}

export async function login(req, res, next) {
  try {
    const { email, password } = req.body;

    const user = await User.findOne({ email });
    if (!user) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const isValid = await bcrypt.compare(password, user.passwordHash);
    if (!isValid) {
      throw new AppError('Invalid email or password', 401, 'INVALID_CREDENTIALS');
    }

    const store = user.storeId ? await Store.findById(user.storeId) : null;
    const token = signToken(user._id);

    res.json({
      token,
      user: formatUserResponse(user),
      store,
    });
  } catch (error) {
    next(error);
  }
}

export async function demoLogin(_req, res, next) {
  try {
    if (env.DEMO_MODE !== 'true') {
      throw new AppError('Demo mode is not enabled', 404, 'DEMO_NOT_AVAILABLE');
    }
    if (env.NODE_ENV === 'production') {
      throw new AppError('Demo login is disabled in production', 403, 'DEMO_DISABLED');
    }

    let user = await User.findOne({ email: env.DEMO_USER_EMAIL });
    if (user && user.isDemo !== true) {
      throw new AppError('The configured demo email belongs to a real merchant account', 409, 'DEMO_ACCOUNT_CONFLICT');
    }

    let store = null;
    if (!user) {
      const passwordHash = await bcrypt.hash(randomUUID(), 12);
      [user] = await User.create([{
        name: env.DEMO_USER_NAME,
        email: env.DEMO_USER_EMAIL,
        passwordHash,
        role: 'MERCHANT',
        isDemo: true,
      }]);

      [store] = await Store.create([{
        ownerId: user._id,
        name: env.DEMO_STORE_NAME,
        websiteUrl: 'https://demo.codguard.ai',
        domain: 'demo.codguard.ai',
        isDemo: true,
        crawlStatus: 'COMPLETED',
        lastCrawledAt: new Date(),
        lastCrawlJobId: 'DEMO-PRELOADED-KNOWLEDGE',
      }]);
      user.storeId = store._id;
      await user.save();
    } else {
      store = user.storeId ? await Store.findById(user.storeId) : null;
      if (!store || store.isDemo !== true) {
        throw new AppError('The demo merchant does not have an isolated demo store', 409, 'DEMO_STORE_CONFLICT');
      }
    }

    await ensureDemoData({ storeId: store._id });
    const token = signToken(user._id);
    res.json({
      token,
      user: formatUserResponse(user),
      store,
    });
  } catch (error) {
    next(error);
  }
}

export async function me(req, res, next) {
  try {
    // Always scope store lookup to the authenticated user's storeId, never a client-supplied ID
    const store = req.storeId ? await Store.findById(req.storeId) : null;
    res.json({
      user: formatUserResponse(req.user),
      store,
    });
  } catch (error) {
    next(error);
  }
}
