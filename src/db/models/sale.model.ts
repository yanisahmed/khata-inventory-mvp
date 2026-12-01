import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface SaleItemDoc {
  productId: Types.ObjectId;
  name: string;
  sku?: string;
  barcode?: string;
  quantity: number;
  unit: string;
  unitPriceP: number;
  discountP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
  /** Cost snapshot per unit (from WAC at sale time) â€” drives COGS. */
  unitCostP: number;
  cogsP: number;
  returnedQuantity: number;
}

export interface SaleDoc {
  branchId: Types.ObjectId;
  invoiceNumber: string;
  status: 'COMPLETED' | 'PARTIALLY_PAID' | 'VOIDED';
  paymentMode: 'CASH' | 'CREDIT' | 'SPLIT';
  customerId: Types.ObjectId | null;
  customerNameSnapshot?: string;
  cashierId: Types.ObjectId;
  items: SaleItemDoc[];
  totals: {
    subtotalP: number;
    discountP: number;
    taxP: number;
    totalP: number;
  };
  paidP: number;
  dueP: number;
  dueDate: Date | null;
  taxInclusive: boolean;
  /** Sum of item cogsP â€” the cost of goods sold for this sale. */
  costTotalP: number;
  /** Idempotency key for the checkout write (plan Â§14.2). */
  idempotencyKey: string;
  note?: string;
  voidedAt: Date | null;
  voidReason?: string;
  receiptNo?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const saleItemSchema = new Schema<SaleItemDoc>(
  {
    productId: { type: Schema.Types.ObjectId, required: true, ref: 'Product' },
    name: { type: String, required: true },
    sku: { type: String },
    barcode: { type: String },
    quantity: { type: Number, required: true },
    unit: { type: String, required: true },
    unitPriceP: { type: Number, required: true },
    discountP: { type: Number, default: 0 },
    taxRateBps: { type: Number, default: 0 },
    taxP: { type: Number, default: 0 },
    lineTotalP: { type: Number, required: true },
    unitCostP: { type: Number, default: 0 },
    cogsP: { type: Number, default: 0 },
    returnedQuantity: { type: Number, default: 0 },
  },
  { _id: false },
);

const saleSchema = new Schema<SaleDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    invoiceNumber: { type: String, required: true },
    status: {
      type: String,
      enum: ['COMPLETED', 'PARTIALLY_PAID', 'VOIDED'],
      default: 'COMPLETED',
    },
    paymentMode: {
      type: String,
      enum: ['CASH', 'CREDIT', 'SPLIT'],
      default: 'CASH',
    },
    customerId: { type: Schema.Types.ObjectId, default: null, ref: 'Customer' },
    customerNameSnapshot: { type: String },
    cashierId: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
    items: { type: [saleItemSchema], default: [] },
    totals: {
      subtotalP: { type: Number, default: 0 },
      discountP: { type: Number, default: 0 },
      taxP: { type: Number, default: 0 },
      totalP: { type: Number, default: 0 },
    },
    paidP: { type: Number, default: 0 },
    dueP: { type: Number, default: 0 },
    dueDate: { type: Date, default: null },
    taxInclusive: { type: Boolean, default: false },
    costTotalP: { type: Number, default: 0 },
    idempotencyKey: { type: String, required: true },
    note: { type: String, trim: true },
    voidedAt: { type: Date, default: null },
    voidReason: { type: String, trim: true },
    receiptNo: { type: String },
  },
  { timestamps: true, collection: 'sales' },
);

// The idempotency guarantee: one sale per (business, checkout key).
saleSchema.index({ businessId: 1, idempotencyKey: 1 }, { unique: true });
saleSchema.index({ businessId: 1, branchId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, customerId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, cashierId: 1, createdAt: -1 });
saleSchema.index({ businessId: 1, invoiceNumber: 1 }, { unique: true });

export const SaleModel = models.Sale ?? model('Sale', saleSchema);
