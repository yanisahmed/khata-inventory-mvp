import { Types, type QueryFilter, type Model, type ClientSession } from 'mongoose';
import type { AppContext } from '@/types/domain';

/**
 * Business-scoped repository layer (plan Â§12, Â§15.1).
 *
 * Every business-owned query in the application goes through this layer. The
 * `businessId` is always taken from the resolved session context, never from
 * client input â€” this is the primary control against cross-tenant access
 * (IDOR).
 */

export type ScopedModel<T> = Model<T>;

export interface RepoOptions {
  /** Include soft-deleted documents when true. */
  includeDeleted?: boolean;
  /** Attach a Mongo session so the query joins an in-flight transaction. */
  session?: ClientSession;
}

/**
 * Base repository for a business-owned collection.
 *
 * Subclasses expose domain-meaningful methods; the raw model stays private so
 * no caller can accidentally bypass the scoping filter.
 */
export class ScopedRepository<T> {
  protected readonly model: Model<T>;

  constructor(model: Model<T>) {
    this.model = model;
  }

  /** The scoping filter applied to every read and write. */
  protected scope(context: AppContext): QueryFilter<T> {
    return { businessId: new Types.ObjectId(context.businessId) } as QueryFilter<T>;
  }

  protected softDeleteFilter(
    context: AppContext,
    options: RepoOptions = {},
  ): QueryFilter<T> {
    const filter = this.scope(context);
    if (!options.includeDeleted) {
      (filter as Record<string, unknown>).deletedAt = null;
    }
    return filter;
  }

  async findById(
    context: AppContext,
    id: string,
    options: RepoOptions = {},
  ): Promise<T | null> {
    if (!Types.ObjectId.isValid(id)) return null;
    return this.model
      .findOne({
        _id: new Types.ObjectId(id),
        ...this.softDeleteFilter(context, options),
      } as QueryFilter<T>)
      .session(options.session ?? null)
      .exec();
  }

  async exists(
    context: AppContext,
    id: string,
    options: RepoOptions = {},
  ): Promise<boolean> {
    const found = await this.findById(context, id, options);
    return found !== null;
  }

  async count(
    context: AppContext,
    filter: QueryFilter<T> = {},
    options: RepoOptions = {},
  ): Promise<number> {
    return this.model
      .countDocuments({ ...this.softDeleteFilter(context, options), ...filter } as QueryFilter<T>)
      .session(options.session ?? null)
      .exec();
  }
}

/** Convert a string id to an ObjectId, or null when invalid. */
export function toObjectId(id: string | null | undefined): Types.ObjectId | null {
  if (!id || !Types.ObjectId.isValid(id)) return null;
  return new Types.ObjectId(id);
}

/**
 * Narrow a set of ids to those the context may access.
 *
 * Owner and Manager see every branch in the business; Cashier and Inventory
 * staff are restricted to the branches on their membership (plan Â§13).
 */
export function allowedBranchIds(context: AppContext): Types.ObjectId[] | null {
  if (context.role === 'OWNER' || context.role === 'MANAGER') {
    return null; // no branch restriction
  }
  return context.branchIds.map((id) => new Types.ObjectId(id));
}

/**
 * Build a branch filter for the context.
 *
 * Returns `{}` (no restriction) for unrestricted roles, otherwise a filter
 * that matches only the permitted branch ids.
 */
export function branchFilter(context: AppContext): Record<string, unknown> {
  const allowed = allowedBranchIds(context);
  if (allowed === null) return {};
  if (allowed.length === 0) {
    // No branches assigned â€” match nothing rather than everything.
    return { branchId: { $in: [] } };
  }
  return { branchId: { $in: allowed } };
}
