import mongoose from 'mongoose';

const storeSchema = new mongoose.Schema(
  {
    // MVP enforces a 1-to-1 relationship between a merchant user and their store
    ownerId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    name: { type: String, required: true, trim: true },
    websiteUrl: { type: String, default: '', trim: true },
    domain: { type: String, default: '', index: true, trim: true },
    whatsappPhoneNumberId: { type: String, default: '' },
    isDemo: { type: Boolean, default: false, index: true },
    crawlStatus: {
      type: String,
      enum: ['IDLE', 'MAPPING', 'CRAWLING', 'COMPLETED', 'FAILED'],
      default: 'IDLE',
    },
    lastCrawlJobId: { type: String, default: '' },
    lastCrawledAt: { type: Date, default: null },
    settings: {
      highValueThresholdPKR: { type: Number, default: 15000 },
      duplicateWindowHours: { type: Number, default: 24 },
      maxFollowUps: { type: Number, default: 2 },
      followUpIntervalMinutes: { type: Number, default: 30 },
      whatsappMode: { type: String, enum: ['SIMULATOR', 'CLOUD_API'], default: 'SIMULATOR' },
    },
  },
  { timestamps: true }
);

export const Store = mongoose.model('Store', storeSchema);
