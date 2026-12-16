import type { Metadata } from 'next';
import Link from 'next/link';
import { cookies } from 'next/headers';
import { fetchNav, GatewayError, COOKIE, pathOfScreen } from '../src/gateway';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Garage', template: '%s · Garage' } };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const signedIn = Boolean((await cookies()).get(COOKIE)?.value);
  let nav: Awaited<ReturnType<typeof fetchNav>> | undefined;
  if (signedIn) {
    try {
      nav = await fetchNav();
    } catch (error) {
      if (!(error instanceof GatewayError)) throw error;
    }
  }
  return (
    <html lang="en">
      <body className="font-sans">
        <a href="#content" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-10 focus:rounded-full focus:bg-surface focus:px-md focus:py-2">Skip to the page</a>
        <header className="sticky top-0 z-10 bg-accent-strong text-on-accent shadow-md">
          <div className="mx-auto flex max-w-5xl items-center justify-between gap-md px-md py-sm">
            <Link href="/" className="font-display text-xl">Garage</Link>
            {nav ? (
              <form action="/api/auth/sign-out" method="post" className="flex items-center gap-sm text-sm">
                <span><strong>{nav.me.name}</strong> <span className="opacity-80">· {nav.me.tenant}</span></span>
                <button className="min-h-11 rounded-full border border-on-accent/60 px-md">Sign out</button>
              </form>
            ) : null}
          </div>
          {nav ? (
            <nav aria-label="Pages" className="mx-auto max-w-5xl overflow-x-auto px-md">
              <ul className="flex gap-md whitespace-nowrap">
                {nav.navigation.items.map((item) => (
                  <li key={item.screen}><Link href={pathOfScreen(item.screen)} className="inline-flex min-h-11 items-center border-b-2 border-transparent px-1 hover:border-on-accent">{item.label}</Link></li>
                ))}
              </ul>
            </nav>
          ) : null}
        </header>
        <main id="content" className="mx-auto max-w-5xl px-md py-lg">{children}</main>
      </body>
    </html>
  );
}
