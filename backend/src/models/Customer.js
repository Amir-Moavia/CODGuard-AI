import mongoose from 'mongoose';

const customerSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
    phoneNormalized: { type: String, required: true, trim: true },
    name: { type: String, default: '', trim: true },
    totalOrders: { type: Number, default: 0 },
    confirmedOrders: { type: Number, default: 0 },
    cancelledOrders: { type: Number, default: 0 },
    rtoCount: { type: Number, default: 0 },
    lastOrderAt: { type: Date, default: null },
  },
  { timestamps: true }
);

customerSchema.index({ storeId: 1, phoneNormalized: 1 }, { unique: true });

export const Customer = mongoose.model('Customer', customerSchema);
