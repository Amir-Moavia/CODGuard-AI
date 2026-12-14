import mongoose from 'mongoose';
import { env } from './env.js';

/**
 * Connect to the validated MongoDB target using Mongoose.
 * Returns false if MONGO_URI is not configured yet so the server can still
 * report degraded health or run unit tests without crashing.
 */
export async function connectDB() {
  if (!env.MONGO_URI) {
    console.warn('MONGO_URI is not set. Database connection skipped.');
    return false;
  }

  try {
    await mongoose.connect(env.MONGO_URI);
    console.log(`MongoDB connected: ${mongoose.connection.host}`);
    return true;
  } catch (error) {
    if (env.NODE_ENV === 'production') {
      console.error('MongoDB connection failed');
    } else {
      console.error('MongoDB connection error:', error.message);
    }
    throw error;
  }
}

export function getDbStatus() {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  return states[mongoose.connection.readyState] || 'unknown';
}
