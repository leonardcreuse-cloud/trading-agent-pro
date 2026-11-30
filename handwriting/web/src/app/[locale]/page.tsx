import Image from 'next/image';
import { hasLocale } from 'next-intl';
import { getTranslations, setRequestLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';
import type { Metadata } from 'next';
import { JsonLd } from '@/components/JsonLd';
import { PlanSummary } from '@/components/marketing/PlanSummary';
import { Link } from '@/i18n/navigation';
import { routing } from '@/i18n/routing';
import { BRAND } from '@/config/brand';
import { PLAN_LIST } from '@/config/plans';
import { siteUrl } from '@/config/site';
import { planFacts, fillAll } from '@/lib/planFacts';
import { buildMetadata, pageUrl } from '@/lib/seo';
import styles from './page.module.css';

type Item = { title: string; body: string; alt?: string; note?: string };

export async function generateMetadata({ params }: PageProps<'/[locale]'>): Promise<Metadata> {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) return {};
  const t = await getTranslations({ locale, namespace: 'Meta' });
  return { ...buildMetadata({ locale, path: '', title: `${BRAND.name} — ${t('title')}`, description: t('description') }), title: { absolute: `${BRAND.name} — ${t('title')}` } };
}

export default async function HomePage({ params }: PageProps<'/[locale]'>) {
  const { locale } = await params;
  if (!hasLocale(routing.locales, locale)) notFound();
  setRequestLocale(locale);
  const t = await getTranslations('Landing');
  const m = await getTranslations('Meta');
  const facts = planFacts(locale === 'fr' ? 'fr' : 'en');
  const steps = fillAll(t.raw('steps') as Item[], facts);
  const features = fillAll(t.raw('features') as Item[], facts);
  const showcase = fillAll(t.raw('showcase') as Item[], facts);
  const audience = fillAll(t.raw('audience') as Item[], facts);
  const hero = `/samples/hero-${locale === 'fr' ? 'fr' : 'en'}.jpg`;
  const shots = [`/samples/math.jpg`, `/samples/table.jpg`, `/samples/photo-${locale === 'fr' ? 'fr' : 'en'}.jpg`];
  const dims: [number, number][] = [[1002, 421], [998, 425], [1061, 1415]];
  return (
    <main>
      <JsonLd data={{
        '@context': 'https://schema.org', '@graph': [
          { '@type': 'Organization', name: BRAND.name, url: siteUrl(), logo: `${siteUrl()}/icon.svg` },
          { '@type': 'WebSite', name: BRAND.name, url: pageUrl(locale, ''), inLanguage: locale },
          {
            '@type': 'SoftwareApplication', name: BRAND.name, applicationCategory: 'UtilitiesApplication', operatingSystem: 'Web', description: m('description'), url: pageUrl(locale, ''),
            offers: PLAN_LIST.map((p) => ({ '@type': 'Offer', name: p.name, price: (p.priceCents / 100).toFixed(2), priceCurrency: 'EUR' })),
          },
        ],
      }} />

      <section className={`container ${styles.hero}`}>
        <div className={styles.heroText}>
          <p className={styles.eyebrow}>{t('eyebrow')}</p>
          <h1 className={styles.title}>{t('title')}</h1>
          <p className={styles.lead}>{t('lead', { brand: BRAND.name })}</p>
          <p className={styles.ctas}>
            <Link href="/convert" className={styles.cta} data-testid="cta-primary">{t('ctaPrimary')}</Link>
            <Link href="/pricing" className={styles.ctaGhost}>{t('ctaSecondary')}</Link>
          </p>
          <p className={styles.reassure}>{t('reassure')}</p>
        </div>
        <div className={styles.heroImg}>
          <Image src={hero} alt={t('heroAlt')} width={952} height={421} priority sizes="(max-width: 900px) 100vw, 560px" />
        </div>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="steps">
        <h2 id="steps" className={styles.h2}>{t('stepsTitle')}</h2>
        <ol className={styles.steps}>
          {steps.map((s, i) => (
            <li key={s.title}><span className={styles.stepNo} aria-hidden="true">{i + 1}</span><h3>{s.title}</h3><p>{s.body}</p></li>
          ))}
        </ol>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="features">
        <h2 id="features" className={styles.h2}>{t('featuresTitle')}</h2>
        <div className={styles.cards}>
          {features.map((f) => (<article key={f.title} className={styles.card}><h3>{f.title}</h3><p>{f.body}</p></article>))}
        </div>
      </section>

      <section className={`container ${styles.showcase}`} aria-label={t('featuresTitle')}>
        {showcase.map((s, i) => (
          <article key={s.title} className={styles.show} data-flip={i % 2 === 1}>
            <div>
              <h3>{s.title}</h3>
              <p>{s.body}</p>
            </div>
            <Image src={shots[i]!} alt={s.alt ?? ''} width={dims[i]![0]} height={dims[i]![1]} sizes="(max-width: 900px) 100vw, 520px" loading="lazy" className={i === 2 ? styles.tall : undefined} />
          </article>
        ))}
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="audience">
        <h2 id="audience" className={styles.h2}>{t('audienceTitle')}</h2>
        <div className={styles.cards}>
          {audience.map((a) => (<article key={a.title} className={styles.card}><h3>{a.title}</h3><p>{a.body}</p>{a.note && <p className={styles.note}>{a.note}</p>}</article>))}
        </div>
      </section>

      <section className={`container ${styles.privacy}`} aria-labelledby="privacy">
        <h2 id="privacy" className={styles.h2}>{t('privacyTitle')}</h2>
        <p>{t('privacyBody')}</p>
      </section>

      <section className={`container ${styles.section}`} aria-labelledby="pricing">
        <h2 id="pricing" className={styles.h2}>{t('pricingTitle')}</h2>
        <PlanSummary />
        <p className={styles.more}><Link href="/pricing">{t('pricingLink')} →</Link></p>
      </section>

      <section className={`container ${styles.final}`}>
        <h2 className={styles.h2}>{t('finalTitle')}</h2>
        <p>{t('finalBody')}</p>
        <p><Link href="/convert" className={styles.cta}>{t('ctaPrimary')}</Link></p>
        <p className={styles.more}><Link href="/faq">{t('faqLink')} →</Link></p>
      </section>
    </main>
  );
}
