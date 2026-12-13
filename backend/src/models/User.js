import mongoose from 'mongoose';

const userSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    passwordHash: { type: String, required: true },
    role: { type: String, enum: ['MERCHANT', 'ADMIN'], default: 'MERCHANT' },
    storeId: { type: mongoose.Schema.Types.ObjectId, ref: 'Store', default: null },
    isDemo: { type: Boolean, default: false, index: true },
  },
  { timestamps: true }
);

export const User = mongoose.model('User', userSchema);
