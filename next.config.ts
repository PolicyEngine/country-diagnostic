import type { NextConfig } from 'next';

// One deployment serves /economy-tracker/uk and /economy-tracker/us (PLAN-US.md section 2):
// a root-served multizone app. Pages and public files sit at the root;
// only the script and style bundles move under the zone's own prefix,
// which policyengine.org proxies to this deployment.
const ASSET_PREFIX = '/_zones/country-diagnostic';

const nextConfig: NextConfig = {
  assetPrefix: ASSET_PREFIX,
  // The pages' first addresses (/uk/economy, /us/economy)
  async redirects() {
    return [{ source: '/:country(uk|us)/economy', destination: '/economy-tracker/:country', permanent: false }];
  },
  async rewrites() {
    return {
      beforeFiles: [
        // The zone serves its own prefixed bundles (as policyengine.org asks for them)
        { source: `${ASSET_PREFIX}/_next/:path+`, destination: '/_next/:path+' },
        // Each country's data
        { source: '/economy-tracker/:country(uk|us)/data/:path*', destination: '/data/:country/:path*' },
        // The page icon (public/icon.svg), under each page's own address
        { source: '/economy-tracker/:country(uk|us)/icon.svg', destination: '/icon.svg' },
        // The chart logo
        { source: '/economy-tracker/:country(uk|us)/assets/:path*', destination: '/assets/:path*' },
        // The data at its first address, for links and pages opened before the move
        { source: '/:country(uk|us)/economy/data/:path*', destination: '/data/:country/:path*' },
      ],
    };
  },
  // The icon's caching as Next gave it when the icon was a route file
  async headers() {
    return [
      {
        source: '/economy-tracker/:country(uk|us)/icon.svg',
        headers: [{ key: 'Cache-Control', value: 'public, max-age=0, must-revalidate' }],
      },
    ];
  },
  // recharts ships CJS interop and relies on browser globals; transpiling it
  // through Next's pipeline avoids ESM/CJS mismatch errors during build.
  transpilePackages: ['recharts'],
  turbopack: {
    root: process.cwd(),
  },
};

export default nextConfig;
