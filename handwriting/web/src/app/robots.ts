import type { MetadataRoute } from 'next';
import { routing } from '@/i18n/routing';
import { PRIVATE_PATHS, siteUrl } from '@/config/site';

export default function robots(): MetadataRoute.Robots {
  const disallow = ['/api/', ...routing.locales.flatMap((l) => PRIVATE_PATHS.map((p) => `/${l}${p}`))];
  return { rules: [{ userAgent: '*', allow: '/', disallow }], sitemap: `${siteUrl()}/sitemap.xml`, host: siteUrl() };
}
