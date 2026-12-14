import mongoose from 'mongoose';

const orderSchema = new mongoose.Schema(
  {
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true, index: true },
    customerId: { type: mongoose.Schema.Types.ObjectId, ref: 'Customer', default: null },
    externalOrderId: { type: String, required: true, trim: true },
    customerName: { type: String, required: true, trim: true },
    phoneRaw: { type: String, required: true, trim: true },
    phoneNormalized: { type: String, required: true, index: true, trim: true },
    shippingAddress: {
      raw: { type: String, required: true },
      city: { type: String, default: '' },
      area: { type: String, default: '' },
      streetOrLandmark: { type: String, default: '' },
      isComplete: { type: Boolean, default: false },
      missingFields: [{ type: String }],
    },
    items: [
      {
        name: { type: String, required: true },
        sku: { type: String, default: '' },
        quantity: { type: Number, required: true, min: 1 },
        pricePKR: { type: Number, required: true, min: 0 },
      },
    ],
    totalAmountPKR: { type: Number, required: true, min: 0 },
    riskAssessment: {
      score: { type: Number, default: 0, min: 0, max: 100 },
      level: { type: String, enum: ['LOW', 'MEDIUM', 'HIGH'], default: 'LOW' },
      reasons: [
        {
          code: { type: String },
          message: { type: String },
          points: { type: Number },
        },
      ],
      isDuplicate: { type: Boolean, default: false },
      duplicateOfOrderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', default: null },
      recommendedAction: { type: String, default: '' },
    },
    rtoCountedAt: { type: Date, default: null },
    verificationStatus: {
      type: String,
      enum: [
        'PENDING_VERIFICATION',
        'AWAITING_REPLY',
        'CLARIFICATION_NEEDED',
        'CONFIRMED',
        'CANCELLED',
        'RTO',
        'UNREACHABLE',
        'NEEDS_HUMAN_REVIEW',
      ],
      default: 'PENDING_VERIFICATION',
      index: true,
    },
    followUpCount: { type: Number, default: 0 },
    followUpStatus: {
      type: String,
      enum: ['NOT_SCHEDULED', 'PENDING', 'ATTEMPTED', 'SENT', 'FAILED'],
      default: 'NOT_SCHEDULED',
      index: true,
    },
    nextFollowUpAt: { type: Date, default: null, index: true },
    auditLog: [
      {
        action: { type: String, required: true },
        actor: { type: String, required: true },
        note: { type: String, default: '' },
        timestamp: { type: Date, default: Date.now },
      },
    ],
  },
  { timestamps: true }
);

// Prevent duplicate external orders within the same store
orderSchema.index({ storeId: 1, externalOrderId: 1 }, { unique: true });
// Support automated follow-up worker queries for due orders
orderSchema.index({ storeId: 1, verificationStatus: 1, nextFollowUpAt: 1 });
// Support fast duplicate-phone and velocity pattern checks
orderSchema.index({ storeId: 1, phoneNormalized: 1, createdAt: -1 });

export const Order = mongoose.model('Order', orderSchema);
