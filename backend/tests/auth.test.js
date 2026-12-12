import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import app from '../src/app.js';
import { env } from '../src/config/env.js';
import { User } from '../src/models/User.js';
import { Store } from '../src/models/Store.js';

describe('Authentication & Store Scoping', () => {
  const userId = new mongoose.Types.ObjectId();
  const storeId = new mongoose.Types.ObjectId();
  const otherStoreId = new mongoose.Types.ObjectId();

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a merchant, hashes password, creates default store, and omits passwordHash', async () => {
    let savedPasswordHash = '';
    const mockUser = {
      _id: userId,
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      role: 'MERCHANT',
      storeId: null,
      save: vi.fn().mockResolvedValue(true),
    };
    const mockStore = {
      _id: storeId,
      ownerId: userId,
      name: 'Karachi Wear',
      websiteUrl: 'https://karachiwear.pk',
      domain: 'karachiwear.pk',
    };

    vi.spyOn(User, 'findOne').mockResolvedValue(null);
    vi.spyOn(mongoose, 'startSession').mockRejectedValue(
      new Error('Transaction numbers are only allowed on a replica set member')
    );
    vi.spyOn(User, 'create').mockImplementation(async (docs) => {
      savedPasswordHash = docs[0].passwordHash;
      return [mockUser];
    });
    vi.spyOn(Store, 'create').mockResolvedValue([mockStore]);

    const res = await request(app).post('/api/auth/register').send({
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      password: 'StrongPassword123',
      storeName: 'Karachi Wear',
      websiteUrl: 'https://karachiwear.pk',
    });

    expect(res.status).toBe(201);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user.email).toBe('ayesha@store.pk');
    expect(res.body.user.storeId).toBe(storeId.toString());
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(res.body.store.name).toBe('Karachi Wear');
    expect(savedPasswordHash).not.toBe('StrongPassword123');
    expect(await bcrypt.compare('StrongPassword123', savedPasswordHash)).toBe(true);
  });

  it('rolls back created user if default store creation fails during registration', async () => {
    const mockUser = {
      _id: userId,
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      role: 'MERCHANT',
      storeId: null,
    };

    vi.spyOn(User, 'findOne').mockResolvedValue(null);
    vi.spyOn(mongoose, 'startSession').mockRejectedValue(
      new Error('Transaction numbers are only allowed on a replica set member')
    );
    vi.spyOn(User, 'create').mockResolvedValue([mockUser]);
    vi.spyOn(Store, 'create').mockRejectedValue(new Error('Store write failed'));
    const deleteSpy = vi.spyOn(User, 'deleteOne').mockResolvedValue({ deletedCount: 1 });

    const res = await request(app).post('/api/auth/register').send({
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      password: 'StrongPassword123',
    });

    expect(res.status).toBe(500);
    expect(deleteSpy).toHaveBeenCalledWith({ _id: userId });
  });

  it('rejects duplicate email registration with 409 EMAIL_EXISTS', async () => {
    vi.spyOn(User, 'findOne').mockResolvedValue({ _id: userId, email: 'ayesha@store.pk' });

    const res = await request(app).post('/api/auth/register').send({
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      password: 'StrongPassword123',
    });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('EMAIL_EXISTS');
  });

  it('logs in with valid credentials and returns JWT + store', async () => {
    const passwordHash = await bcrypt.hash('StrongPassword123', 10);
    vi.spyOn(User, 'findOne').mockResolvedValue({
      _id: userId,
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      passwordHash,
      role: 'MERCHANT',
      storeId,
    });
    vi.spyOn(Store, 'findById').mockResolvedValue({
      _id: storeId,
      ownerId: userId,
      name: 'Karachi Wear',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'ayesha@store.pk',
      password: 'StrongPassword123',
    });

    expect(res.status).toBe(200);
    expect(res.body.token).toBeTruthy();
    expect(res.body.user).not.toHaveProperty('passwordHash');
    expect(res.body.store._id).toBe(storeId.toString());
  });

  it('rejects incorrect password with generic 401 message', async () => {
    const passwordHash = await bcrypt.hash('StrongPassword123', 10);
    vi.spyOn(User, 'findOne').mockResolvedValue({
      _id: userId,
      email: 'ayesha@store.pk',
      passwordHash,
    });

    const res = await request(app).post('/api/auth/login').send({
      email: 'ayesha@store.pk',
      password: 'WrongPassword!',
    });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(res.body.error.message).toBe('Invalid email or password');
  });

  it('allows access to GET /api/auth/me with valid JWT and scopes to user store only', async () => {
    const token = jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: '1h' });

    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockResolvedValue({
        _id: userId,
        name: 'Ayesha Khan',
        email: 'ayesha@store.pk',
        role: 'MERCHANT',
        storeId,
      }),
    });
    const storeSpy = vi.spyOn(Store, 'findById').mockResolvedValue({
      _id: storeId,
      ownerId: userId,
      name: 'Karachi Wear',
    });

    // Even if a client tries to pass another storeId in query, backend uses authenticated req.storeId
    const res = await request(app)
      .get(`/api/auth/me?storeId=${otherStoreId.toString()}`)
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(200);
    expect(storeSpy).toHaveBeenCalledWith(storeId);
    expect(res.body.store._id).toBe(storeId.toString());
  });

  it('rejects expired JWT on protected routes with 401 UNAUTHORIZED', async () => {
    const expiredToken = jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: -10 });

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${expiredToken}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('forwards database errors in authMiddleware as 500 instead of 401', async () => {
    const token = jwt.sign({ sub: userId.toString() }, env.JWT_SECRET, { expiresIn: '1h' });

    vi.spyOn(User, 'findById').mockReturnValue({
      select: vi.fn().mockRejectedValue(new Error('MongoNetworkError: connection timed out')),
    });

    const res = await request(app)
      .get('/api/auth/me')
      .set('Authorization', `Bearer ${token}`);

    expect(res.status).toBe(500);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });

  it('does not swallow unrelated programming errors in registration transaction fallback', async () => {
    vi.spyOn(User, 'findOne').mockResolvedValue(null);
    vi.spyOn(mongoose, 'startSession').mockRejectedValue(
      new TypeError('someHelper is not a function')
    );
    const createSpy = vi.spyOn(User, 'create');

    const res = await request(app).post('/api/auth/register').send({
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      password: 'StrongPassword123',
    });

    expect(res.status).toBe(500);
    expect(createSpy).not.toHaveBeenCalled();
  });

  it('normalizes uppercase email during registration', async () => {
    const mockUser = {
      _id: userId,
      name: 'Ayesha Khan',
      email: 'ayesha.upper@store.pk',
      role: 'MERCHANT',
      storeId: null,
      save: vi.fn().mockResolvedValue(true),
    };
    const mockStore = {
      _id: storeId,
      ownerId: userId,
      name: 'Karachi Wear',
    };

    const findOneSpy = vi.spyOn(User, 'findOne').mockResolvedValue(null);
    vi.spyOn(mongoose, 'startSession').mockRejectedValue(
      new Error('Transaction numbers are only allowed on a replica set member')
    );
    const createUserSpy = vi.spyOn(User, 'create').mockResolvedValue([mockUser]);
    vi.spyOn(Store, 'create').mockResolvedValue([mockStore]);

    const res = await request(app).post('/api/auth/register').send({
      name: 'Ayesha Khan',
      email: 'AYESHA.UPPER@STORE.PK',
      password: 'StrongPassword123',
      storeName: 'Karachi Wear',
    });

    expect(res.status).toBe(201);
    expect(findOneSpy).toHaveBeenCalledWith({ email: 'ayesha.upper@store.pk' });
    expect(createUserSpy.mock.calls[0][0][0].email).toBe('ayesha.upper@store.pk');
  });

  it('normalizes uppercase email and surrounding whitespace during login', async () => {
    const passwordHash = await bcrypt.hash('StrongPassword123', 10);
    const findOneSpy = vi.spyOn(User, 'findOne').mockResolvedValue({
      _id: userId,
      name: 'Ayesha Khan',
      email: 'ayesha@store.pk',
      passwordHash,
      role: 'MERCHANT',
      storeId,
    });
    vi.spyOn(Store, 'findById').mockResolvedValue({
      _id: storeId,
      ownerId: userId,
      name: 'Karachi Wear',
    });

    const res = await request(app).post('/api/auth/login').send({
      email: '  AYESHA@STORE.PK  ',
      password: 'StrongPassword123',
    });

    expect(res.status).toBe(200);
    expect(findOneSpy).toHaveBeenCalledWith({ email: 'ayesha@store.pk' });
  });
});
