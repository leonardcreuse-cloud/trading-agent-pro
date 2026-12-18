import { defineRouting } from 'next-intl/routing';

/** Anglais par défaut (marché principal), français en second. Le préfixe de langue est toujours présent : URL stables, hreflang propre. */
export const routing = defineRouting({
  locales: ['en', 'fr'],
  defaultLocale: 'en',
  localePrefix: 'always',
});

export type Locale = (typeof routing.locales)[number];
