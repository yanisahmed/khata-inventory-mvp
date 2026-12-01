import { Schema, model, models, Types } from 'mongoose';

export interface UserDoc {
  _id: Types.ObjectId;
  email: string;
  name: string;
  phone?: string;
  passwordHash?: string;
  emailVerifiedAt: Date | null;
  locale: 'bn' | 'en';
  imageUrl?: string;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDoc>(
  {
    email: {
      type: String,
      required: true,
      unique: true,
      lowercase: true,
      trim: true,
      index: true,
    },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    passwordHash: { type: String },
    emailVerifiedAt: { type: Date, default: null },
    locale: { type: String, enum: ['bn', 'en'], default: 'bn' },
    imageUrl: { type: String },
  },
  { timestamps: true, collection: 'users' },
);

export const UserModel = models.User ?? model('User', userSchema);
