import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { LoginForm } from '@/modules/auth/components/login-form';
import { connection } from 'next/server';
/**
 * This route reads the session cookie at request time, so it is rendered
 * on demand rather than prerendered.
 */
export const instant = false;

export default async function LoginPage() {
  await connection();

  const session = await auth();
  if (session?.user) {
    redirect('/dashboard');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <LoginForm />
    </div>
  );
}