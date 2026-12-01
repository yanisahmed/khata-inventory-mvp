import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface ProductDoc {
  name: string;
  sku?: string;
  barcode?: string;
  categoryId?: Types.ObjectId;
  brand?: string;
  unit: string;
  /** Cost price per unit in poisha. */
  costPriceP: number;
  /** Selling price per unit in poisha. */
  sellingPriceP: number;
  mrpPriceP?: number;
  /** Overrides the business tax rate when set. */
  taxRateBps?: number;
  minStock: number;
  trackStock: boolean;
  imageUrl?: string;
  imagePublicId?: string;
  status: 'ACTIVE' | 'ARCHIVED';
  /** Set on variant rows; each variant is its own stock-bearing product (U4). */
  parentProductId: Types.ObjectId | null;
  variantLabel?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const productSchema = new Schema<ProductDoc>(
  {
    ...baseFields,
    name: { type: String, required: true, trim: true, index: true },
    sku: { type: String, trim: true },
    barcode: { type: String, trim: true },
    categoryId: { type: Schema.Types.ObjectId, ref: 'Category' },
    brand: { type: String, trim: true },
    unit: {
      type: String,
      enum: ['PCS', 'KG', 'G', 'L', 'ML', 'BOX', 'PACK', 'DOZEN', 'METER'],
      default: 'PCS',
    },
    costPriceP: { type: Number, required: true, min: 0 },
    sellingPriceP: { type: Number, required: true, min: 0 },
    mrpPriceP: { type: Number, min: 0 },
    taxRateBps: { type: Number, min: 0, max: 10000 },
    minStock: { type: Number, default: 0 },
    trackStock: { type: Boolean, default: true },
    imageUrl: { type: String },
    imagePublicId: { type: String },
    status: { type: String, enum: ['ACTIVE', 'ARCHIVED'], default: 'ACTIVE' },
    parentProductId: { type: Schema.Types.ObjectId, default: null, ref: 'Product' },
    variantLabel: { type: String, trim: true },
  },
  { timestamps: true, collection: 'products' },
);

// Sparse unique indexes: products may omit SKU/barcode, but when present
// they must be unique within the business.
productSchema.index(
  { businessId: 1, sku: 1 },
  { unique: true, sparse: true },
);
productSchema.index(
  { businessId: 1, barcode: 1 },
  { unique: true, sparse: true },
);
productSchema.index({ businessId: 1, categoryId: 1, status: 1 });
productSchema.index({ businessId: 1, name: 1 });
productSchema.index({ businessId: 1, parentProductId: 1 });

export const ProductModel = models.Product ?? model('Product', productSchema);
