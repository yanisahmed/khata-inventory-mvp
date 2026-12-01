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
import { Alert, AlertDescription } from '@/components/ui/alert';
import { useTranslation } from '@/i18n/provider';
import {
  requestPasswordResetAction,
  resetPasswordAction,
} from '@/modules/auth/actions';

const EmailSchema = z.object({
  email: z.string().trim().email('Invalid email address'),
});

const ResetSchema = z
  .object({
    email: z.string().trim().email('Invalid email address'),
    code: z.string().trim().min(4, 'Enter the code from your email'),
    password: z.string().min(8, 'Password must be at least 8 characters'),
    confirmPassword: z.string().min(1, 'Confirm your password'),
  })
  .refine((values) => values.password === values.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });

export function ForgotPasswordForm() {
  const t = useTranslation();
  const [sent, setSent] = React.useState(false);

  const {
    register,
    handleSubmit,
    getValues,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof EmailSchema>>({
    resolver: zodResolver(EmailSchema),
    defaultValues: { email: '' },
  });

  const onSubmit = async (values: z.infer<typeof EmailSchema>) => {
    const result = await requestPasswordResetAction(values);
    if (result.ok) {
      setSent(true);
    } else {
      toast.error(result.error.message || t('error.generic'));
    }
  };

  return (
    <Card className="w-full max-w-sm">
      <CardContent className="p-6">
        {sent ? (
          <ResetPasswordForm defaultEmail={getValues('email')} />
        ) : (
          <form
            onSubmit={handleSubmit(onSubmit)}
            className="flex flex-col gap-4"
            noValidate
          >
            <h1 className="text-center text-lg font-semibold">
              {t('auth.resetPassword')}
            </h1>

            <FormField
              label={t('auth.email')}
              htmlFor="email"
              error={errors.email?.message}
              required
            >
              <Input
                id="email"
                type="email"
                inputMode="email"
                dir="ltr"
                autoComplete="email"
                {...register('email')}
              />
            </FormField>

            <Button type="submit" size="lg" disabled={isSubmitting}>
              {isSubmitting ? t('common.loading') : t('auth.sendCode')}
            </Button>

            <div className="text-center text-sm">
              <a href="/login" className="text-primary hover:underline">
                {t('auth.login')}
              </a>
            </div>
          </form>
        )}
      </CardContent>
    </Card>
  );
}

function ResetPasswordForm({ defaultEmail }: { defaultEmail: string }) {
  const t = useTranslation();
  const router = useRouter();

  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<z.infer<typeof ResetSchema>>({
    resolver: zodResolver(ResetSchema),
    defaultValues: {
      email: defaultEmail,
      code: '',
      password: '',
      confirmPassword: '',
    },
  });

  const onSubmit = async (values: z.infer<typeof ResetSchema>) => {
    const result = await resetPasswordAction(values);
    if (result.ok) {
      toast.success(t('common.save'));
      router.push('/login');
    } else {
      toast.error(result.error.message || t('auth.invalidCode'));
    }
  };

  return (
    <form
      onSubmit={handleSubmit(onSubmit)}
      className="flex flex-col gap-4"
      noValidate
    >
      <div className="flex flex-col gap-2">
        <h1 className="text-center text-lg font-semibold">
          {t('auth.resetPassword')}
        </h1>
        <Alert>
          <AlertDescription>{t('auth.otpSent')}</AlertDescription>
        </Alert>
      </div>

      <FormField label={t('auth.email')} htmlFor="reset-email">
        <Input id="reset-email" type="email" dir="ltr" {...register('email')} />
      </FormField>

      <FormField
        label={t('auth.enterCode')}
        htmlFor="code"
        error={errors.code?.message}
        required
      >
        <Input
          id="code"
          inputMode="numeric"
          dir="ltr"
          maxLength={6}
          {...register('code')}
        />
      </FormField>

      <FormField
        label={t('auth.password')}
        htmlFor="new-password"
        error={errors.password?.message}
        required
      >
        <Input
          id="new-password"
          type="password"
          autoComplete="new-password"
          dir="ltr"
          {...register('password')}
        />
      </FormField>

      <FormField
        label={t('auth.confirmPassword')}
        htmlFor="confirm-password"
        error={errors.confirmPassword?.message}
        required
      >
        <Input
          id="confirm-password"
          type="password"
          autoComplete="new-password"
          dir="ltr"
          {...register('confirmPassword')}
        />
      </FormField>

      <Button type="submit" size="lg" disabled={isSubmitting}>
        {isSubmitting ? t('common.loading') : t('auth.resetPassword')}
      </Button>
    </form>
  );
}
