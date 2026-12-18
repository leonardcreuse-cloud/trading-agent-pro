import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { PUBLIC_PATHS } from '@/config/site';
import { legalComplete } from '@/config/legal';
import { pageUrl } from '@/lib/seo';

/** Plan du site : chaque page publique dans chaque langue, avec ses alternates hreflang. Les pages légales n'y figurent qu'une fois complétées. */
export default function sitemap(): MetadataRoute.Sitemap {
  const now = new Date();
  const paths = PUBLIC_PATHS.filter((p) => legalComplete() || !p.startsWith('/legal'));
  return paths.flatMap((path) =>
    routing.locales.map((locale) => ({
      url: pageUrl(locale, path),
      lastModified: now,
      changeFrequency: path === '' || path === '/pricing' ? ('weekly' as const) : ('monthly' as const),
      priority: path === '' ? 1 : path === '/convert' || path === '/pricing' ? 0.9 : 0.6,
      alternates: { languages: Object.fromEntries(routing.locales.map((l) => [l, pageUrl(l, path)])) },
    })),
  );
}
