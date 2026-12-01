'use client';

import * as React from 'react';
import { Button } from '@/components/ui/button';
import { FormField, Input, Select } from '@/components/ui/form';
import { MoneyInput } from '@/components/forms/money-input';
import { createProductAction } from '@/modules/catalog/actions';
import { useRouter } from 'next/navigation';

/**
 * New product form (plan §5.2, screen 13).
 *
 * Prices are entered in taka and converted to poisha by the money input, so
 * no float reaches the action.
 */
export interface ProductCategory {
  id: string;
  name: string;
}

const UNITS = ['PCS', 'KG', 'G', 'L', 'ML', 'BOX', 'PACK', 'DOZEN', 'METER'];

export function NewProductButton({
  label,
  categories,
}: {
  label: string;
  categories: ProductCategory[];
}) {
  const [open, setOpen] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [pending, setPending] = React.useState(false);
  const [costPriceP, setCostPriceP] = React.useState(0);
  const [sellingPriceP, setSellingPriceP] = React.useState(0);
  const router = useRouter();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setPending(true);
    setError(null);

    const form = new FormData(event.currentTarget);

    const result = await createProductAction({
      name: String(form.get('name') ?? ''),
      sku: String(form.get('sku') ?? '') || undefined,
      barcode: String(form.get('barcode') ?? '') || undefined,
      categoryId: String(form.get('categoryId') ?? '') || undefined,
      brand: String(form.get('brand') ?? '') || undefined,
      unit: String(form.get('unit') ?? 'PCS'),
      costPrice: costPriceP / 100,
      sellingPrice: sellingPriceP / 100,
      minStock: Number(form.get('minStock') ?? 0),
      trackStock: form.get('trackStock') === 'on',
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
    return (
      <Button onClick={() => setOpen(true)}>{label}</Button>
    );
  }

  return (
    <div className="rounded-[var(--radius)] border border-border bg-surface p-4">
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <FormField label="পণ্যের নাম" htmlFor="product-name" required>
          <Input id="product-name" name="name" required maxLength={200} />
        </FormField>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="SKU" htmlFor="product-sku">
            <Input id="product-sku" name="sku" maxLength={64} />
          </FormField>

          <FormField label="বারকোড" htmlFor="product-barcode">
            <Input id="product-barcode" name="barcode" maxLength={64} />
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="ক্যাটাগরি" htmlFor="product-category">
            <Select id="product-category" name="categoryId" defaultValue="">
              <option value="">—</option>
              {categories.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="ব্র্যান্ড" htmlFor="product-brand">
            <Input id="product-brand" name="brand" maxLength={80} />
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="একক" htmlFor="product-unit">
            <Select id="product-unit" name="unit" defaultValue="PCS">
              {UNITS.map((unit) => (
                <option key={unit} value={unit}>
                  {unit}
                </option>
              ))}
            </Select>
          </FormField>

          <FormField label="সর্বনিম্ন স্টক" htmlFor="product-min-stock">
            <Input
              id="product-min-stock"
              name="minStock"
              type="number"
              min={0}
              step="any"
              defaultValue={0}
            />
          </FormField>
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <FormField label="ক্রয়মূল্য" htmlFor="product-cost" required>
            <MoneyInput
              id="product-cost"
              valueP={costPriceP}
              onValueChange={setCostPriceP}
              className="max-w-48"
            />
          </FormField>

          <FormField label="বিক্রয়মূল্য" htmlFor="product-selling" required>
            <MoneyInput
              id="product-selling"
              valueP={sellingPriceP}
              onValueChange={setSellingPriceP}
              className="max-w-48"
            />
          </FormField>
        </div>

        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="trackStock"
            defaultChecked
            className="h-4 w-4 rounded border-border"
          />
          স্টক ট্র্যাক করুন
        </label>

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
