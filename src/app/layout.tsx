import { PolicyEngineShell } from "@policyengine/ui-kit/layout";
import "@policyengine/ui-kit/styles.css";

import type { Metadata, Viewport } from 'next';
import './globals.css';
// The PolicyEngine tokens, bundled with the page instead of fetched from
// unpkg. After globals.css: its spacing values win.
import '@policyengine/ui-kit/legacy/tokens.css';
import './fonts.css';
import './siteHeader.css';
import localFont from 'next/font/local';
import SiteFooter from '@/components/SiteFooter';
import { SITE_HEADER_STYLES, SITE_NAV_ITEMS } from '@/utils/siteNav';
import Script from 'next/script';
import { GA_INIT_SCRIPT, GA_MEASUREMENT_ID } from '@/utils/analytics';

const TITLE = 'UK economy tracker';
const DESCRIPTION =
  'Official statistics on UK prices, jobs, pay, growth, money, housing and the public finances, each against its recent history.';

// The page's public address: served under policyengine.org (multizone)
const CANONICAL = 'https://policyengine.org/uk/economy';

// Inter, committed with the page (fonts/: the variable face, every weight,
// Latin subset; SIL Open Font License in fonts/OFL.txt): the
// build fetches nothing from Google, and the page asks no third party for a
// font. Preloaded, swapped in when it arrives, over an Arial fallback sized
// to Inter's metrics so the swap does not move the text.
const inter = localFont({
  src: './fonts/inter-latin-variable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-inter',
  adjustFontFallback: 'Arial',
});

export const metadata: Metadata = {
  title: TITLE,
  description: DESCRIPTION,
  alternates: { canonical: CANONICAL },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1.0,
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en-GB" className={inter.variable}>
      <body>
        {/* The site header with policyengine.org's own menu and side padding
            (utils/siteNav.js; siteHeader.css for the rest of its look) */}
        <PolicyEngineShell
          country="uk"
          showFooter={false}
          headerProps={{ navItems: SITE_NAV_ITEMS, styles: SITE_HEADER_STYLES }}>
          {children}
          <SiteFooter />
        </PolicyEngineShell>
        {/* Google Analytics, policyengine.org's property, in a production
            build only (utils/analytics.js) */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
            <Script id="google-analytics" strategy="afterInteractive">
              {GA_INIT_SCRIPT}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
