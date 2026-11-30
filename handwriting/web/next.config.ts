import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/i18n/request.ts');

/**
 * En-têtes de sécurité de base, valables partout. La politique CSP (avec nonce) est posée par `src/proxy.ts` (jalon J9).
 * `frame-ancestors` est doublé par X-Frame-Options pour les anciens navigateurs.
 */
const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(self), microphone=(), geolocation=(), payment=(self)' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  // dossier de sortie dédié aux tests de bout en bout en développement : un serveur `next dev` ne doit pas partager `.next` avec un build de production
  distDir: process.env.NEXT_DIST_DIR || '.next',
  reactStrictMode: true,
  allowedDevOrigins: ['127.0.0.1'],            // tests de bout en bout en développement (jamais utilisé en production)
  poweredByHeader: false,
  // Le rendu serveur utilise un canvas natif (Skia) : il doit rester un `require` Node, pas un module empaqueté.
  serverExternalPackages: ['@napi-rs/canvas'],
  // Le moteur (copie de ../js dans ./engine) est chargé dynamiquement : on force son inclusion dans les fonctions serverless.
  outputFileTracingIncludes: { '/api/**': ['./engine/**/*'] },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default withNextIntl(nextConfig);
