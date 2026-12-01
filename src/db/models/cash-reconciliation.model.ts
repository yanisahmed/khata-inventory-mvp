import { Schema, model, models, Types } from 'mongoose';
import { baseFields } from './base';

export interface CashReconciliationDoc {
  branchId: Types.ObjectId;
  cashAccountId: Types.ObjectId;
  /** Business-local day string, 'YYYY-MM-DD'. */
  date: string;
  openingP: number;
  expectedClosingP: number;
  countedP: number;
  /** countedP - expectedClosingP */
  varianceP: number;
  note?: string;
  closedBy: Types.ObjectId;
  closedAt: Date;
  _id: Types.ObjectId;
  businessId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
  createdBy: Types.ObjectId;
  deletedAt: Date | null;
}

const cashReconciliationSchema = new Schema<CashReconciliationDoc>(
  {
    ...baseFields,
    branchId: { type: Schema.Types.ObjectId, required: true, ref: 'Branch' },
    cashAccountId: {
      type: Schema.Types.ObjectId,
      required: true,
      ref: 'CashAccount',
    },
    date: { type: String, required: true },
    openingP: { type: Number, default: 0 },
    expectedClosingP: { type: Number, default: 0 },
    countedP: { type: Number, default: 0 },
    varianceP: { type: Number, default: 0 },
    note: { type: String, trim: true },
    closedBy: { type: Schema.Types.ObjectId, required: true, ref: 'User' },
    closedAt: { type: Date, required: true, default: Date.now },
  },
  { timestamps: true, collection: 'cash_reconciliations' },
);

cashReconciliationSchema.index(
  { businessId: 1, branchId: 1, cashAccountId: 1, date: 1 },
  { unique: true },
);

export const CashReconciliationModel =
  models.CashReconciliation ??
  model('CashReconciliation', cashReconciliationSchema);
