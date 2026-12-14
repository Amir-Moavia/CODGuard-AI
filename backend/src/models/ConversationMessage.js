import mongoose from 'mongoose';

const conversationMessageSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: 'Order', required: true, index: true },
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', required: true },
    direction: { type: String, enum: ['OUTBOUND', 'INBOUND'], required: true },
    channel: { type: String, enum: ['WHATSAPP_CLOUD', 'SIMULATOR', 'API'], default: 'SIMULATOR' },
    whatsappMessageId: { type: String, sparse: true, unique: true },
    deliveryStatus: {
      type: String,
      enum: ['QUEUED', 'GENERATED', 'SENT', 'DELIVERED', 'READ', 'FAILED', 'RECEIVED'],
      default: 'GENERATED',
    },
    body: { type: String, required: true },
    detectedIntent: { type: String, default: 'N/A' },
    isDemoExample: { type: Boolean, default: false },
    citations: [
      {
        title: { type: String },
        url: { type: String },
      },
    ],
  },
  { timestamps: true }
);

export const ConversationMessage = mongoose.model('ConversationMessage', conversationMessageSchema);
