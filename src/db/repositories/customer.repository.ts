import { Types, type ClientSession, type QueryFilter } from 'mongoose';
import { ScopedRepository, type RepoOptions } from './base.repository';
import { CustomerModel, type CustomerDoc } from '../models/customer.model';
import type { AppContext } from '@/types/domain';

/**
 * Customer repository (plan §12).
 *
 * Balances are derived from the ledger; the cached `balanceP` on the document
 * is only a cache maintained inside the same transaction as ledger writes.
 */

export interface CustomerListFilter {
  search?: string;
  status?: 'ACTIVE' | 'BLOCKED';
  onlyWithBalance?: boolean;
}

export class CustomerRepository extends ScopedRepository<CustomerDoc> {
  constructor() {
    super(CustomerModel as never);
  }

  async list(
    context: AppContext,
    filter: CustomerListFilter = {},
    options: RepoOptions = {},
  ): Promise<CustomerDoc[]> {
    const query: QueryFilter<CustomerDoc> = {
      ...this.softDeleteFilter(context, options),
    };

    if (filter.status) {
      query.status = filter.status;
    }
    if (filter.onlyWithBalance) {
      query.balanceP = { $gt: 0 };
    }
    if (filter.search) {
      const escaped = filter.search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const pattern = new RegExp(escaped, 'i');
      query.$or = [{ name: pattern }, { phone: pattern }];
    }

    return CustomerModel.find(query)
      .session(options.session ?? null)
      .sort({ name: 1 })
      .limit(200)
      .lean()
      .exec() as unknown as Promise<CustomerDoc[]>;
  }

  /**
   * Customers whose outstanding balance exceeds their credit limit.
   *
   * Used by the POS to show a warning before a credit sale (plan U2).
   */
  async listOverLimit(
    context: AppContext,
    options: RepoOptions = {},
  ): Promise<CustomerDoc[]> {
    const customers = await this.list(context, { status: 'ACTIVE' }, options);

    return customers.filter(
      (customer) =>
        customer.creditLimitP !== null &&
        customer.balanceP > customer.creditLimitP,
    );
  }
}

export const customerRepository = new CustomerRepository();

export interface CustomerWriteInput {
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  notes?: string;
  tags?: string[];
  /** Positive means the customer already owes the business this much. */
  openingBalanceP: number;
  /** Null means no limit. */
  creditLimitP: number | null;
  status: 'ACTIVE' | 'BLOCKED';
}

/** Insert a customer. */
export async function insertCustomer(
  context: AppContext,
  input: CustomerWriteInput,
  session?: ClientSession,
): Promise<CustomerDoc> {
  const [customer] = await CustomerModel.create(
    [
      {
        name: input.name,
        phone: input.phone,
        email: input.email,
        address: input.address,
        notes: input.notes,
        tags: input.tags ?? [],
        openingBalanceP: input.openingBalanceP,
        creditLimitP: input.creditLimitP,
        // The balance starts at zero — the OPENING ledger entry establishes it.
        // Pre-setting it here would count the opening balance twice.
        balanceP: 0,
        status: input.status,
        businessId: new Types.ObjectId(context.businessId),
        createdBy: new Types.ObjectId(context.userId),
        deletedAt: null,
      },
    ],
    session ? { session } : undefined,
  );

  return customer;
}

/**
 * Update the mutable fields of a customer.
 *
 * `balanceP` is deliberately absent — the balance only ever moves through a
 * ledger entry (plan §11.3).
 */
export async function updateCustomerFields(
  context: AppContext,
  customerId: string,
  update: Record<string, unknown>,
): Promise<void> {
  await CustomerModel.updateOne(
    {
      _id: new Types.ObjectId(customerId),
      businessId: new Types.ObjectId(context.businessId),
    },
    { $set: update },
  );
}
