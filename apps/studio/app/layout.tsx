import type { Metadata } from 'next';
import Link from 'next/link';
import { whoami } from '../src/server';
import './globals.css';

export const metadata: Metadata = { title: { default: 'Garage studio', template: '%s · Garage studio' } };
export const dynamic = 'force-dynamic';

export default async function RootLayout({ children }: { children: React.ReactNode }) {
  const who = await whoami();
  const links = [['/', 'Screens'], ['/new', 'New screen'], ['/profiles', 'Profiles'], ['/graph', 'Graph'], ['/components', 'Components']] as const;
  return (
    <html lang="en">
      <body className="font-sans">
        <header className="sticky top-0 z-10 bg-ink text-on-accent shadow-md">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-md px-md py-sm">
            <Link href="/" className="font-display text-xl">Garage studio</Link>
            {who ? (
              <form action="/api/auth/sign-out" method="post" className="flex items-center gap-sm text-sm">
                <span><strong>{who.name}</strong> <span className="opacity-80">· {who.ns === '*' ? 'platform team' : who.ns ? `${who.ns.replace(',', ' and ')} team` : 'viewer'}</span></span>
                <button className="min-h-11 rounded-full border border-on-accent/60 px-md">Sign out</button>
              </form>
            ) : null}
          </div>
          {who ? (
            <nav aria-label="Studio" className="mx-auto max-w-6xl overflow-x-auto px-md">
              <ul className="flex gap-md whitespace-nowrap">
                {links.map(([href, label]) => <li key={href}><Link href={href} className="inline-flex min-h-11 items-center border-b-2 border-transparent px-1 hover:border-on-accent">{label}</Link></li>)}
                <li><a href="http://127.0.0.1:5420" className="inline-flex min-h-11 items-center border-b-2 border-transparent px-1 hover:border-on-accent">Flags</a></li>
              </ul>
            </nav>
          ) : null}
        </header>
        <main className="mx-auto max-w-6xl px-md py-lg">{children}</main>
      </body>
    </html>
  );
}
