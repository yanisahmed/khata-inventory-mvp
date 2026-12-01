import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface PurchaseItemDoc {
  productId: Types.ObjectId;
  name: string;
  sku?: string;
  quantityOrdered: number;
  quantityReceived: number;
  unitCostP: number;
  taxRateBps: number;
  taxP: number;
  lineTotalP: number;
  quantityReturned: number;
}

export interface PurchaseDoc {
  branchId: Types.ObjectId;
  purchaseOrderNumber: string;
  supplierId: Types.ObjectId;
  supplierNameSnapshot: string;
  status: 'DRAFT' | 'PARTIAL' | 'RECEIVED' | 'CANCELLED';
  items: PurchaseItemDoc[];
  totals: {
    subtotalP: number;
    discountP: number;
    taxP: number;
    totalP: number;
  };
  paidP: number;
  dueP: number;
  supplierInvoiceNo?: string;
  expectedAt: Date | null;
  receivedAt: Date | null;
  note?: string;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const purchaseItemSchema = new Schema<PurchaseItemDoc>(
  {
    productId: { type: Schema.Types.ObjectId, required: true, ref: 'Product' },
    name: { type: String, required: true },
    sku: { type: String },
    quantityOrdered: { type: Number, required: true },
    quantityReceived: { type: Number, default: 0 },
    unitCostP: { type: Number, required: true },
    taxRateBps: { type: Number, default: 0 },
    taxP: { type: Number, default: 0 },
    lineTotalP: { type: Number, required: true },
    quantityReturned: { type: Number, default: 0 },
  },
  { _id: false },
);

const purchaseSchema = new Schema<PurchaseDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    purchaseOrderNumber: { type: String, required: true },
    supplierId: { type: Schema.Types.ObjectId, required: true, ref: 'Supplier' },
    supplierNameSnapshot: { type: String, required: true },
    status: {
      type: String,
      enum: ['DRAFT', 'PARTIAL', 'RECEIVED', 'CANCELLED'],
      default: 'DRAFT',
    },
    items: { type: [purchaseItemSchema], default: [] },
    totals: {
      subtotalP: { type: Number, default: 0 },
      discountP: { type: Number, default: 0 },
      taxP: { type: Number, default: 0 },
      totalP: { type: Number, default: 0 },
    },
    paidP: { type: Number, default: 0 },
    dueP: { type: Number, default: 0 },
    supplierInvoiceNo: { type: String, trim: true },
    expectedAt: { type: Date, default: null },
    receivedAt: { type: Date, default: null },
    note: { type: String, trim: true },
  },
  { timestamps: true, collection: 'purchases' },
);

purchaseSchema.index({ businessId: 1, branchId: 1, createdAt: -1 });
purchaseSchema.index({ businessId: 1, supplierId: 1, createdAt: -1 });
purchaseSchema.index(
  { businessId: 1, purchaseOrderNumber: 1 },
  { unique: true },
);

export const PurchaseModel =
  models.Purchase ?? model('Purchase', purchaseSchema);
