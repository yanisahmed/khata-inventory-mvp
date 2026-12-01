'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select, Textarea } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { createPurchaseAction } from '@/modules/purchases/actions';
import { useRouter } from 'next/navigation';

/**
 * New purchase order form (plan §5.2, screen 18).
 *
 * The order records the intent; the stock only moves when the goods are
 * received. The action validates and prices the lines on the server — the
 * client total is a preview only.
 */

export interface PurchaseProductOption {
  id: string;
  name: string;
  sku?: string;
  costPriceP: number;
}

export interface PurchaseBranchOption {
  id: string;
  name: string;
}

export interface PurchaseSupplierOption {
  id: string;
  name: string;
}

interface PurchaseLine {
  productId: string;
  quantity: number;
  unitCostP: number;
}

export function NewPurchaseButton({
  label,
  products,
  branches,
  suppliers,
}: {
  label: string;
  products: PurchaseProductOption[];
  branches: PurchaseBranchOption[];
  suppliers: PurchaseSupplierOption[];
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [branchId, setBranchId] = React.useState(branches[0]?.id ?? '');
  const [supplierId, setSupplierId] = React.useState(suppliers[0]?.id ?? '');
  const [lines, setLines] = React.useState<PurchaseLine[]>([
    { productId: products[0]?.id ?? '', quantity: 1, unitCostP: products[0]?.costPriceP ?? 0 },
  ]);
  const router = useRouter();

  const totalP = lines.reduce(
    (sum, line) => sum + Math.round(line.quantity * line.unitCostP),
    0,
  );

  function updateLine(index: number, patch: Partial<PurchaseLine>) {
    setLines((current) =>
      current.map((line, position) =>
        position === index ? { ...line, ...patch } : line,
      ),
    );
  }

  function updateProduct(index: number, productId: string) {
    const product = products.find((entry) => entry.id === productId);
    updateLine(index, {
      productId,
      unitCostP: product?.costPriceP ?? 0,
    });
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await createPurchaseAction({
      branchId,
      supplierId,
      supplierInvoiceNo:
        String(form.get('supplierInvoiceNo') ?? '') || undefined,
      note: String(form.get('note') ?? '') || undefined,
      items: lines
        .filter((line) => line.productId && line.quantity > 0)
        .map((line) => ({
          productId: line.productId,
          quantity: line.quantity,
          unitCostP: line.unitCostP,
        })),
    });

    setPending(false);

    if (!result.ok) {
      setError(result.error.message);
      return;
    }

    setOpen(false);
    router.refresh();
  }

  if (!open) {
    return <Button onClick={() => setOpen(true)}>{label}</Button>;
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="শাখা" htmlFor="purchase-branch" required>
            <Select
              id="purchase-branch"
              value={branchId}
              onChange={(event) => setBranchId(event.target.value)}
            >
              {branches.map((branch) => (
                <option key={branch.id} value={branch.id}>
                  {branch.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="সরবরাহকারী" htmlFor="purchase-supplier" required>
            <Select
              id="purchase-supplier"
              value={supplierId}
              onChange={(event) => setSupplierId(event.target.value)}
            >
              {suppliers.map((supplier) => (
                <option key={supplier.id} value={supplier.id}>
                  {supplier.name}
                </option>
              ))}
            </Select>
          </FormField>
        </div>

        <div className="flex flex-col gap-2">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium">পণ্য</p>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setLines((current) => [
                  ...current,
                  {
                    productId: products[0]?.id ?? '',
                    quantity: 1,
                    unitCostP: products[0]?.costPriceP ?? 0,
                  },
                ])
              }
            >
              পণ্য যোগ করুন
            </Button>
          </div>

          {lines.map((line, index) => (
            <div
              key={index}
              className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto]"
            >
              <Select
                aria-label="পণ্য"
                value={line.productId}
                onChange={(event) =>
                  updateProduct(index, event.target.value)
                }
              >
                {products.map((product) => (
                  <option key={product.id} value={product.id}>
                    {product.name}
                    {product.sku ? ` (${product.sku})` : ''}
                  </option>
                ))}
              </Select>

              <Input
                aria-label="পরিমাণ"
                type="number"
                min="0"
                step="any"
                value={line.quantity}
                onChange={(event) =>
                  updateLine(index, {
                    quantity: Number(event.target.value) || 0,
                  })
                }
              />

              <MoneyInput
                aria-label="ক্রয়মূল্য"
                valueP={line.unitCostP}
                onValueChange={(poisha) =>
                  updateLine(index, { unitCostP: poisha })
                }
              />

              <Button
                type="button"
                variant="ghost"
                size="sm"
                aria-label="সরান"
                disabled={lines.length === 1}
                onClick={() =>
                  setLines((current) =>
                    current.filter((_, position) => position !== index),
                  )
                }
              >
                সরান
              </Button>
            </div>
          ))}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField
            label="সরবরাহকারীর ইনভয়েস নম্বর"
            htmlFor="purchase-invoice"
          >
            <Input id="purchase-invoice" name="supplierInvoiceNo" maxLength={64} />
          </FormField>

          <FormField label="নোট" htmlFor="purchase-note">
            <Textarea id="purchase-note" name="note" maxLength={500} />
          </FormField>
        </div>

        <p className="text-sm">
          মোট: <span className="tnum font-semibold">৳{totalP / 100}</span>
        </p>

        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}

        <div className="flex gap-2">
          <Button type="submit" disabled={pending}>
            {pending ? 'সংরক্ষণ হচ্ছে…' : 'সংরক্ষণ করুন'}
          </Button>
          <Button type="button" variant="secondary" onClick={() => setOpen(false)}>
            বাতিল
          </Button>
        </div>
      </form>
    </div>
  );
}
