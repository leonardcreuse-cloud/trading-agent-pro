import type { routing } from './routing';
import type en from '../../messages/en.json';

// Clés de traduction typées : une clé inexistante ou mal orthographiée ne compile pas.
declare module 'next-intl' {
  interface AppConfig {
    Locale: (typeof routing.locales)[number];
    Messages: typeof en;
  }
}
