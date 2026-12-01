import { Schema, Types, type Model } from 'mongoose';

/**
 * Base document for every business-owned collection (plan §9).
 *
 * `businessId` is present on all business-owned documents and is the primary
 * isolation key. `createdBy` is the acting user. `deletedAt` implements soft
 * deletion — financial documents are never hard-deleted (plan §14.5).
 */
export interface BaseDoc {
  /** Mongo's document id — present on every persisted document. */
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

export type BaseModel<T = BaseDoc> = Model<T>;

/**
 * The standard base-field definitions, applied to each schema.
 *
 * Mongoose 9 removed the typed `schema.add()` overload, so the fields are
 * declared as a plain object that each model spreads into its own definition.
 * `businessId` is indexed because every repository query filters on it.
 */
export const baseFields = {
  businessId: {
    type: Schema.Types.ObjectId,
    required: true,
    index: true,
    ref: 'Business',
  },
  createdBy: {
    type: Schema.Types.ObjectId,
    required: true,
    ref: 'User',
  },
  deletedAt: { type: Date, default: null, index: true },
} as const;
