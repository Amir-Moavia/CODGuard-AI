import mongoose from 'mongoose';

const knowledgeChunkSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    sourceUrl: { type: String, required: true, trim: true },
    title: { type: String, default: '', trim: true },
    category: {
      type: String,
      enum: ['DELIVERY', 'RETURNS', 'FAQ', 'PRODUCT', 'GENERAL'],
      default: 'GENERAL',
    },
    content: { type: String, required: true },
    olostepRetrieveId: { type: String, default: '' },
    scrapedAt: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

knowledgeChunkSchema.index({ title: 'text', content: 'text' });

export const KnowledgeChunk = mongoose.model('KnowledgeChunk', knowledgeChunkSchema);
