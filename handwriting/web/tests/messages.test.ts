import { describe, expect, it } from 'vitest';
import en from '../messages/en.json';
import fr from '../messages/fr.json';
import { planFacts } from '@/lib/planFacts';

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };

/** Aplatit les messages : chemin → texte (les tableaux sont indexés : « Faq.items.3.q »). */
function flatten(v: Json, prefix = '', out: Record<string, string> = {}): Record<string, string> {
  if (typeof v === 'string') out[prefix] = v;
  else if (Array.isArray(v)) v.forEach((x, i) => flatten(x, `${prefix}.${i}`, out));
  else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) flatten(x, prefix ? `${prefix}.${k}` : k, out);
  return out;
}

const E = flatten(en as Json), F = flatten(fr as Json);
/** Arguments ICU d'un message : {brand}, {n, plural, …}, {plan}… (les branches de pluriel « one {# page} » n'ont pas de nom). */
const args = (s: string): string[] => Array.from(new Set(Array.from(s.matchAll(/\{([a-zA-Z]+)\s*[,}]/g), (m) => m[1]!))).sort();

describe('messages EN / FR', () => {
  it('mêmes clés dans les deux langues (aucun texte oublié)', () => {
    const only = (a: Record<string, string>, b: Record<string, string>) => Object.keys(a).filter((k) => !(k in b));
    expect(only(E, F), 'présentes en EN seulement').toEqual([]);
    expect(only(F, E), 'présentes en FR seulement').toEqual([]);
  });

  it('mêmes arguments dans les deux langues pour chaque message', () => {
    const diff = Object.keys(E).filter((k) => JSON.stringify(args(E[k]!)) !== JSON.stringify(args(F[k]!)));
    expect(diff).toEqual([]);
  });

  it('aucun texte vide', () => {
    for (const [k, v] of Object.entries({ ...E, ...F })) expect(v.trim().length, k).toBeGreaterThan(0);
  });

  it('l\'ancien nom n\'apparaît plus (le nom vient de BRAND, jamais écrit en dur dans un message)', () => {
    for (const [k, v] of Object.entries({ ...E, ...F })) {
      expect(/\bManuscrit\b/.test(v), k).toBe(false);
      expect(/\bCalamo\b/.test(v), `${k} : utiliser {brand}`).toBe(false);
    }
  });

  it('les textes du site n\'emploient que des repères que l\'application sait remplir (offres, mentions légales)', () => {
    const legalTokens = ['publisher', 'legalForm', 'address', 'registration', 'vat', 'vatLine', 'priceTax', 'director', 'email', 'law', 'host', 'hostUrl'];
    for (const [loc, M] of [['en', E], ['fr', F]] as const) {
      const known = new Set([...Object.keys(planFacts(loc)), ...legalTokens]);
      for (const [k, v] of Object.entries(M)) {
        if (!/^(Landing\.(steps|features|showcase|audience)|Faq\.items|Pricing\.faq|Legal\.(terms|privacy|notice)\.sections)\./.test(k)) continue;
        for (const m of v.matchAll(/\{([a-zA-Z]+)\}/g)) expect(known.has(m[1]!), `${loc} ${k} : {${m[1]}} inconnu`).toBe(true);
      }
    }
  });

  it('chaque repère d\'un message ICU de page est fourni par la page (arguments connus)', () => {
    // les messages ICU du site ne dépendent que de ces arguments (passés par les composants)
    const allowed = new Set(['brand', 'n', 'price', 'plan', 'pages', 'months', 'fields', 'date', 'language', 'vat']);
    for (const [k, v] of Object.entries(E)) {
      if (!/^(Landing|Pricing|Legal|Nav|Footer|Meta)\./.test(k) || /\.(steps|features|showcase|audience|items|faq|sections)\./.test(k)) continue;
      for (const a of args(v)) expect(allowed.has(a), `${k} : argument {${a}}`).toBe(true);
    }
  });
});
