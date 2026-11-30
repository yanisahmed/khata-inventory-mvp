import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
/**
 * The landing page reads the session cookie to decide where to send the
 * visitor, so it is rendered on demand rather than prerendered.
 */
export const instant = false;

/**
 * Landing page — sends signed-in users to the app, everyone else to login.
 */
export default async function HomePage() {
  const session = await auth();

  if (session?.user) {
    redirect('/dashboard');
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background px-4">
      <Card className="w-full max-w-md">
        <CardContent className="flex flex-col items-center gap-4 p-8 text-center">
          <div
            aria-hidden="true"
            className="flex h-14 w-14 items-center justify-center rounded-[var(--radius)] bg-primary text-2xl font-bold text-primary-foreground"
          >
            খ
          </div>
          <div>
            <h1 className="text-2xl font-semibold">খাতাডেস্ক</h1>
            <p className="mt-1 text-sm text-muted">
              পস, ডিজিটাল খাতা, স্টক ও ক্রয় — এক অ্যাপে।
            </p>
          </div>
          <div className="flex w-full flex-col gap-2">
            <Button asChild size="lg">
              <Link href="/login">লগ ইন</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/register">অ্যাকাউন্ট খুলুন</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
