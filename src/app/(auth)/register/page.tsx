import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { RegisterForm } from '@/modules/auth/components/register-form';
import { connection } from 'next/server';
/**
 * This route reads the session cookie at request time, so it is rendered
 * on demand rather than prerendered.
 */
export const instant = false;

export default async function RegisterPage() {
  await connection();

  const session = await auth();
  if (session?.user) {
    redirect('/dashboard');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4 py-8">
      <RegisterForm />
    </div>
  );
}