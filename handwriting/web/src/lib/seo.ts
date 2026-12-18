import type { Metadata } from 'next';
import { routing } from '@/i18n/routing';
import { BRAND } from '@/config/brand';
import { siteUrl } from '@/config/site';

export interface PageSeo {
  locale: string;
  /** Chemin sans préfixe de langue : '' (accueil), '/pricing'… */
  path: string;
  title: string;
  description: string;
  /** Exclut la page des moteurs de recherche. */
  noindex?: boolean;
}

/** URL absolue d'une page dans une langue. */
export const pageUrl = (locale: string, path: string): string => `${siteUrl()}/${locale}${path}`;

/** Métadonnées d'une page : titre, description, lien canonique, alternates hreflang (+ x-default), Open Graph, Twitter, robots. */
export function buildMetadata({ locale, path, title, description, noindex }: PageSeo): Metadata {
  const languages: Record<string, string> = Object.fromEntries(routing.locales.map((l) => [l, pageUrl(l, path)]));
  languages['x-default'] = pageUrl(routing.defaultLocale, path);
  const image = `${siteUrl()}/og-${locale === 'fr' ? 'fr' : 'en'}.jpg`;
  return {
    metadataBase: new URL(siteUrl()),
    title,
    description,
    alternates: { canonical: pageUrl(locale, path), languages },
    openGraph: { type: 'website', siteName: BRAND.name, title, description, url: pageUrl(locale, path), locale: locale === 'fr' ? 'fr_FR' : 'en_US', images: [{ url: image, width: 1200, height: 630, alt: BRAND.name }] },
    twitter: { card: 'summary_large_image', title, description, images: [image] },
    robots: noindex ? { index: false, follow: false } : { index: true, follow: true },
  };
}
