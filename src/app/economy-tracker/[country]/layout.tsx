import { PolicyEngineShell } from "@policyengine/ui-kit/layout";
import "@policyengine/ui-kit/styles.css";

import type { Metadata, Viewport } from 'next';
import { notFound } from 'next/navigation';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import '../../globals.css';
// The PolicyEngine tokens, bundled with the page instead of fetched from
// unpkg. After globals.css: its spacing values win.
import '@policyengine/ui-kit/legacy/tokens.css';
import '../../fonts.css';
import '../../siteHeader.css';
import localFont from 'next/font/local';
import SiteFooter from '@/components/SiteFooter';
import { SITE_HEADER_STYLES } from '@/utils/siteNav';
import Script from 'next/script';
import { GA_MEASUREMENT_ID, gaInitScript } from '@/utils/analytics';
import { COUNTRIES, ENABLED_COUNTRIES } from '@/countries';
import { CountryProvider } from '@/utils/country';

// Inter, committed with the page (fonts/: the variable face, every weight,
// Latin subset; SIL Open Font License in fonts/OFL.txt): the
// build fetches nothing from Google, and the page asks no third party for a
// font. Preloaded, swapped in when it arrives, over an Arial fallback sized
// to Inter's metrics so the swap does not move the text.
const inter = localFont({
  src: '../../fonts/inter-latin-variable.woff2',
  weight: '100 900',
  style: 'normal',
  display: 'swap',
  variable: '--font-inter',
  adjustFontFallback: 'Arial',
});

// One build serves each enabled country (PLAN-US.md section 2); any other
// address segment is a 404
export const dynamicParams = false;
export function generateStaticParams() {
  return ENABLED_COUNTRIES.map((country) => ({ country }));
}

type Params = Promise<{ country: string }>;

// The page icon: public/icon.svg, served at /economy-tracker/<country>/icon.svg
// (next.config.ts), with its content hash in the address so a new icon is
// fetched afresh. (An icon file inside the [country] folder gets a broken
// address from Next, "/economy-tracker/-/icon.svg".)
const ICON_HASH = createHash('sha256')
  .update(readFileSync(path.join(process.cwd(), 'public', 'icon.svg')))
  .digest('hex')
  .slice(0, 12);

const configFor = async (params: Params) => {
  const { country } = await params;
  const config = COUNTRIES[country as keyof typeof COUNTRIES];
  if (!config || !ENABLED_COUNTRIES.includes(country)) notFound();
  return config;
};

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const config = await configFor(params);
  return {
    title: config.title,
    description: config.description,
    // The page's public address: served under policyengine.org (multizone)
    alternates: { canonical: config.canonical },
    icons: { icon: [{ url: `${config.base}/icon.svg?icon.${ICON_HASH}.svg`, sizes: 'any', type: 'image/svg+xml' }] },
    // The US page is not launched: kept out of search results until it is
    ...('noindex' in config && config.noindex ? { robots: { index: false, follow: true } } : {}),
  };
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1.0,
};

export default async function RootLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Params;
}) {
  const config = await configFor(params);
  return (
    <html lang={config.lang} className={inter.variable}>
      <body>
        {/* The site header with policyengine.org's own menu and side padding
            (utils/siteNav.js; siteHeader.css for the rest of its look) */}
        <PolicyEngineShell
          country={config.code}
          showFooter={false}
          headerProps={{ navItems: config.siteNav, styles: SITE_HEADER_STYLES }}>
          <CountryProvider country={config.code}>
            {children}
          </CountryProvider>
          <SiteFooter links={config.footerLinks} home={config.home} homeLabel={config.homeLabel} />
        </PolicyEngineShell>
        {/* Google Analytics, policyengine.org's property, in a production
            build only (utils/analytics.js) */}
        {process.env.NODE_ENV === 'production' && (
          <>
            <Script src={`https://www.googletagmanager.com/gtag/js?id=${GA_MEASUREMENT_ID}`} strategy="afterInteractive" />
            <Script id="google-analytics" strategy="afterInteractive">
              {gaInitScript(config.code)}
            </Script>
          </>
        )}
      </body>
    </html>
  );
}
