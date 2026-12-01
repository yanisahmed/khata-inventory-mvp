'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormField, Input, Select } from '@/components/ui/form';
import { useTranslation } from '@/i18n/provider';
import { registerAction } from '@/modules/auth/actions';
import { signInAction } from '@/modules/auth/actions';

const RegisterSchema = z
  .object({
    name: z.string().trim().min(2, 'Enter your name'),
    email: z.string().trim().email('Invalid email address'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(1, 'Confirm your password'),
    businessName: z.string().trim().min(2, 'Enter your business name'),
    businessType: z.enum(['RETAIL', 'WHOLESALE', 'DISTRIBUTION', 'SERVICE']),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

type RegisterValues = z.infer<typeof RegisterSchema>;

export function RegisterForm() {
  const t = useTranslation();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterValues>({
    resolver: zodResolver(RegisterSchema),
    defaultValues: {
      name: '',
      email: '',
      password: '',
      confirmPassword: '',
      businessName: '',
      businessType: 'RETAIL',
    },
  });

  const onSubmit = async (values: RegisterValues) => {
    const result = await registerAction({
      name: values.name,
      email: values.email,
      password: values.password,
      businessName: values.businessName,
      businessType: values.businessType,
      locale: 'bn',
    });

    if (!result.ok) {
      toast.error(result.error.message || t('error.generic'));
      return;
    }

    const signInResult = await signInAction({
      email: values.email,
      password: values.password,
    });

    if (signInResult.ok) {
      router.push('/dashboard');
      router.refresh();
    } else {
      router.push('/login');
    }
  };

  return (
    <Card className="w-full max-w-md">
      <CardContent className="p-6">
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="text-center">
            <h1 className="text-lg font-semibold">{t('auth.register')}</h1>
          </div>

          <FormField
            label={t('common.name')}
            htmlFor="name"
            error={errors.name?.message}
            required
          >
            <Input id="name" autoComplete="name" {...register('name')} />
          </FormField>

          <FormField
            label={t('auth.email')}
            htmlFor="email"
            error={errors.email?.message}
            required
          >
            <Input
              id="email"
              type="email"
              autoComplete="email"
              inputMode="email"
              dir="ltr"
              {...register('email')}
            />
          </FormField>

          <FormField
            label={t('auth.password')}
            htmlFor="password"
            error={errors.password?.message}
            required
          >
            <Input
              id="password"
              type="password"
              autoComplete="new-password"
              dir="ltr"
              {...register('password')}
            />
          </FormField>

          <FormField
            label={t('auth.confirmPassword')}
            htmlFor="confirmPassword"
            error={errors.confirmPassword?.message}
            required
          >
            <Input
              id="confirmPassword"
              type="password"
              autoComplete="new-password"
              dir="ltr"
              {...register('confirmPassword')}
            />
          </FormField>

          <div className="my-1 h-px bg-border" />

          <FormField
            label={t('onboarding.businessName')}
            htmlFor="businessName"
            error={errors.businessName?.message}
            required
          >
            <Input
              id="businessName"
              {...register('businessName')}
            />
          </FormField>

          <FormField
            label={t('onboarding.businessType')}
            htmlFor="businessType"
            error={errors.businessType?.message}
          >
            <Select id="businessType" {...register('businessType')}>
              <option value="RETAIL">Retail / খুচরো</option>
              <option value="WHOLESALE">Wholesale / পাইকারি</option>
              <option value="DISTRIBUTION">Distribution / বিতরণ</option>
              <option value="SERVICE">Service / সেবা</option>
            </Select>
          </FormField>

          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? t('common.loading') : t('auth.register')}
          </Button>

          <div className="text-center text-sm">
            <a href="/login" className="text-primary hover:underline">
              {t('auth.login')}
            </a>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
