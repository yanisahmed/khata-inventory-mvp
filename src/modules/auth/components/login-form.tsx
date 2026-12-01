'use client';

import * as React from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { FormField, Input } from '@/components/ui/form';
import { useTranslation } from '@/i18n/provider';
import { signInAction } from '@/modules/auth/actions';

const LoginSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
  password: z.string().min(1, 'Enter your password'),
});

type LoginValues = z.infer<typeof LoginSchema>;

export function LoginForm() {
  const t = useTranslation();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginValues>({
    resolver: zodResolver(LoginSchema),
    defaultValues: { email: '', password: '' },
  });

  const onSubmit = async (values: LoginValues) => {
    const result = await signInAction(values);
    if (result.ok) {
      router.push('/dashboard');
      router.refresh();
    } else {
      toast.error(result.error.message || t('auth.invalidCredentials'));
    }
  };

  return (
    <Card className="w-full max-w-sm">
      <CardContent className="p-6">
        <form
          onSubmit={handleSubmit(onSubmit)}
          className="flex flex-col gap-4"
          noValidate
        >
          <div className="text-center">
            <div
              aria-hidden="true"
              className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-[var(--radius)] bg-primary text-xl font-bold text-primary-foreground"
            >
              খ
            </div>
            <h1 className="text-lg font-semibold">{t('auth.login')}</h1>
          </div>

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
              autoComplete="current-password"
              dir="ltr"
              {...register('password')}
            />
          </FormField>

          <Button type="submit" size="lg" disabled={isSubmitting}>
            {isSubmitting ? t('common.loading') : t('auth.login')}
          </Button>

          <div className="flex items-center justify-between text-sm">
            <a
              href="/forgot-password"
              className="text-primary hover:underline"
            >
              {t('auth.forgotPassword')}
            </a>
            <a href="/register" className="text-primary hover:underline">
              {t('auth.register')}
            </a>
          </div>
        </form>
      </CardContent>
    </Card>
  );
}
