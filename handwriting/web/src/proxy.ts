import createMiddleware from 'next-intl/middleware';
import { routing } from './i18n/routing';

/**
 * Next.js 16 : la convention `middleware` est devenue `proxy`. Pour l'instant il ne fait que le routage par langue ;
 * la politique CSP (nonce par requête) et les gardes d'accès s'y ajouteront aux jalons J5 et J9.
 */
export default createMiddleware(routing);

export const config = {
  // tout sauf l'API, les internes de Next et les fichiers statiques (qui ont une extension)
  matcher: ['/((?!api|trpc|_next|_vercel|.*\\..*).*)'],
};
