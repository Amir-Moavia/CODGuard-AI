import mongoose from 'mongoose';
import { env, isLocalDemoMongoUri } from '../src/config/env.js';
import { connectDB } from '../src/config/db.js';
import { User } from '../src/models/User.js';
import { Store } from '../src/models/Store.js';
import { ensureDemoData } from '../src/services/demoDataService.js';
import bcrypt from 'bcryptjs';
import { randomUUID } from 'node:crypto';

if (env.DEMO_MODE !== 'true') {
  console.error('Demo seeding requires DEMO_MODE=true');
  process.exit(1);
}
if (env.NODE_ENV === 'production') {
  console.error('Demo seeding is prohibited in production');
  process.exit(1);
}
if (!isLocalDemoMongoUri(env.MONGO_URI)) {
  console.error('Demo seeding requires the isolated local codguard_demo database');
  process.exit(1);
}

try {
  if (!(await connectDB())) throw new Error('Database connection is unavailable');

  let user = await User.findOne({ email: env.DEMO_USER_EMAIL });
  if (user && user.isDemo !== true) {
    throw new Error('Configured demo email conflicts with a real merchant');
  }

  let store;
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
      throw new Error('Demo merchant is not linked to an isolated demo store');
    }
  }

  const result = await ensureDemoData({ storeId: store._id });
  console.log(JSON.stringify({
    demoEmail: env.DEMO_USER_EMAIL,
    storeId: store._id.toString(),
    ...result,
  }, null, 2));
} catch (error) {
  console.error('Demo seed failed:', error.code ?? error.name ?? 'UnknownError');
  process.exitCode = 1;
} finally {
  await mongoose.disconnect();
}
