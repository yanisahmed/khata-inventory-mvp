import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface CategoryDoc {
  name: string;
  parentId: Types.ObjectId | null;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const categorySchema = new Schema<CategoryDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true },
    parentId: { type: Schema.Types.ObjectId, default: null, ref: 'Category' },
  },
  { timestamps: true, collection: 'categories' },
);

categorySchema.index({ businessId: 1, name: 1 }, { unique: true });

export const CategoryModel =
  models.Category ?? model('Category', categorySchema);
