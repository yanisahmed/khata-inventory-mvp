import Link from 'next/link';
import { redirect } from 'next/navigation';
import { auth } from '@/lib/auth';
import { Button } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { connection } from 'next/server';
/**
 * The landing page reads the session cookie to decide where to send the
 * visitor, so it is rendered on demand rather than prerendered.
 */
export const instant = false;

/**
 * Landing page â€” sends signed-in users to the app, everyone else to login.
 */
export default async function HomePage() {
  await connection();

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
            à¦–
          </div>
          <div>
            <h1 className="text-2xl font-semibold">à¦–à¦¾à¦¤à¦¾à¦¡à§‡à¦¸à§à¦•</h1>
            <p className="mt-1 text-sm text-muted">
              à¦ªà¦¸, à¦¡à¦¿à¦œà¦¿à¦Ÿà¦¾à¦² à¦–à¦¾à¦¤à¦¾, à¦¸à§à¦Ÿà¦• à¦“ à¦•à§à¦°à¦¯à¦¼ â€” à¦à¦• à¦…à§à¦¯à¦¾à¦ªà§‡à¥¤
            </p>
          </div>
          <div className="flex w-full flex-col gap-2">
            <Button asChild size="lg">
              <Link href="/login">à¦²à¦— à¦‡à¦¨</Link>
            </Button>
            <Button asChild size="lg" variant="outline">
              <Link href="/register">à¦…à§à¦¯à¦¾à¦•à¦¾à¦‰à¦¨à§à¦Ÿ à¦–à§à¦²à§à¦¨</Link>
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}