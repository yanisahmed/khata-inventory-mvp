import { ForgotPasswordForm } from '@/modules/auth/components/forgot-password-form';
/**
 * This route reads no request-time data — it renders a static form — so it is
 * safe to prerender.
 */
export const instant = false;

export default function ForgotPasswordPage() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <ForgotPasswordForm />
    </div>
  );
}