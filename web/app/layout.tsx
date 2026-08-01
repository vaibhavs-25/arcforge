import './globals.css';
import type { Metadata } from 'next';
import { getSession } from '@/lib/session';

export const metadata: Metadata = {
  title: 'Arcforge Console',
  description: 'Forge any API into a governed tool for your AI agents — every call authenticated, policy-checked, and audited.',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  const session = getSession();
  return (
    <html lang="en">
      <body>
        <header className="nav">
          <div className="inner">
            <a className="brand" href="/">Arcforge</a>
            <nav>
              {session ? (
                <>
                  <a href="/dashboard">Capabilities</a>
                  <a href="/register">Register</a>
                  <a href="/policies">Policies</a>
                  <a href="/audit">Audit</a>
                  <a href="/connect">Connect</a>
                  <a href="/" data-signout>Sign out</a>
                </>
              ) : (
                <a href="/">Sign in</a>
              )}
            </nav>
          </div>
        </header>
        <main className="container">{children}</main>
        <script
          dangerouslySetInnerHTML={{
            __html: `document.addEventListener('click',function(e){var t=e.target;if(t&&t.getAttribute&&t.getAttribute('data-signout')!==null){e.preventDefault();fetch('/api/auth',{method:'DELETE'}).then(function(){location.href='/';});}});`,
          }}
        />
      </body>
    </html>
  );
}
