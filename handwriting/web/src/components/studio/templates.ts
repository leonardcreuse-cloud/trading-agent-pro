import type { InkId, PaperId, PenId } from '@/config/plans';

/**
 * Modèles de départ. Textes courts, sans donnée personnelle, n'utilisant que le surligneur jaune (disponible dans toutes les offres) :
 * un modèle ne doit jamais déclencher un avertissement de droits. Les choix de papier/style sont des SUGGESTIONS : appliqués seulement si l'offre
 * les accorde (sinon le papier de repli, puis le choix actuel).
 */
export type TemplateId = 'notes' | 'exam' | 'revision' | 'letter' | 'motivation' | 'thanks' | 'meeting' | 'parcel' | 'greeting';
export interface Template {
  id: TemplateId;
  audience: 'students' | 'business' | 'both';
  paper: PaperId;
  fallbackPaper: PaperId;
  style?: string;
  pen?: PenId;
  ink?: InkId;
  markdown?: boolean;
  title: { en: string; fr: string };
  description: { en: string; fr: string };
  text: { en: string; fr: string };
}

export const TEMPLATES: Template[] = [
  {
    id: 'notes', audience: 'students', paper: 'seyes', fallbackPaper: 'grid', style: 'semi', markdown: true,
    title: { en: 'Course notes', fr: 'Notes de cours' },
    description: { en: 'Headings, key points, one highlighted idea', fr: 'Titres, points clés, une idée surlignée' },
    text: {
      en: `# Chapter 3 — The French Revolution

## Causes
- A tax system that weighed on the poor
- Poor harvests and rising bread prices
- ==New ideas about liberty and equality==

## Key dates
- 1789: storming of the Bastille
- 1792: First Republic

To remember: the Revolution changed who held power, not only who wore the crown.`,
      fr: `# Chapitre 3 — La Révolution française

## Les causes
- Un système d'impôts qui pèse sur les plus pauvres
- De mauvaises récoltes et un pain de plus en plus cher
- ==Des idées nouvelles sur la liberté et l'égalité==

## Dates clés
- 1789 : prise de la Bastille
- 1792 : Première République

À retenir : la Révolution a changé qui détient le pouvoir, pas seulement qui porte la couronne.`,
    },
  },
  {
    id: 'exam', audience: 'students', paper: 'exam', fallbackPaper: 'seyes', style: 'rapide',
    title: { en: 'Exam answer', fr: 'Copie d’examen' },
    description: { en: 'Structured answer on an exam sheet', fr: 'Réponse structurée sur feuille d’examen' },
    text: {
      en: `Question 1 — Explain the causes of inflation.

Inflation is a general rise in prices over time. Two main causes can be distinguished. First, demand-pull inflation: when demand exceeds supply, firms raise prices. Second, cost-push inflation: when production costs rise, firms pass them on to consumers.

In conclusion, ==both mechanisms often act together==, which is why central banks watch demand and costs at the same time.`,
      fr: `Question 1 — Expliquez les causes de l'inflation.

L'inflation est une hausse générale des prix au cours du temps. On peut distinguer deux causes principales. D'abord l'inflation par la demande : lorsque la demande dépasse l'offre, les entreprises augmentent leurs prix. Ensuite l'inflation par les coûts : lorsque les coûts de production montent, les entreprises les répercutent sur les consommateurs.

En conclusion, ==ces deux mécanismes agissent souvent ensemble==, c'est pourquoi les banques centrales surveillent à la fois la demande et les coûts.`,
    },
  },
  {
    id: 'revision', audience: 'students', paper: 'grid', fallbackPaper: 'grid', style: 'compacte', markdown: true,
    title: { en: 'Revision sheet', fr: 'Fiche de révision' },
    description: { en: 'Compact sheet: definition, formula, example', fr: 'Fiche compacte : définition, formule, exemple' },
    text: {
      en: `# Pythagorean theorem

**Definition**: in a right triangle, the square of the hypotenuse equals the sum of the squares of the other two sides.

**Formula**: ==a² + b² = c²==

**Example**: a = 3, b = 4 → c = 5 (because 9 + 16 = 25).

Watch out: it only works for right triangles!`,
      fr: `# Théorème de Pythagore

**Définition** : dans un triangle rectangle, le carré de l'hypoténuse est égal à la somme des carrés des deux autres côtés.

**Formule** : ==a² + b² = c²==

**Exemple** : a = 3, b = 4 → c = 5 (car 9 + 16 = 25).

Attention : cela ne marche que pour les triangles rectangles !`,
    },
  },
  {
    id: 'letter', audience: 'both', paper: 'blank', fallbackPaper: 'blank', style: 'cursive',
    title: { en: 'Personal letter', fr: 'Lettre personnelle' },
    description: { en: 'Warm letter with date and signature', fr: 'Lettre chaleureuse avec date et signature' },
    text: {
      en: `March 12

Dear Anna,

I hope this letter finds you well. I wanted to write it by hand, because some things deserve a little more time than a message. Thank you for the lovely weekend: the walk by the river is one of my best memories of the year.

Come and see us soon — the guest room is yours whenever you like.

With all my affection,
Julien`,
      fr: `Le 12 mars

Chère Anna,

J'espère que cette lettre te trouve en pleine forme. J'ai voulu l'écrire à la main, parce que certaines choses méritent un peu plus de temps qu'un message. Merci pour ce merveilleux week-end : la promenade au bord de la rivière est l'un de mes meilleurs souvenirs de l'année.

Viens nous voir bientôt — la chambre d'amis est à toi quand tu veux.

Je t'embrasse affectueusement,
Julien`,
    },
  },
  {
    id: 'motivation', audience: 'students', paper: 'blank', fallbackPaper: 'blank', style: 'ecolier',
    title: { en: 'Cover letter', fr: 'Lettre de motivation' },
    description: { en: 'Short, structured application letter', fr: 'Lettre de candidature courte et structurée' },
    text: {
      en: `Subject: Application for the marketing internship

Dear Sir or Madam,

Currently in my second year of a business degree, I am looking for a four-month internship starting in September. Your company's work on sustainable packaging caught my attention, and I would be glad to contribute my energy and my curiosity.

I would be delighted to discuss this with you at your convenience.

Yours faithfully,
Camille Martin`,
      fr: `Objet : Candidature au stage en marketing

Madame, Monsieur,

Actuellement en deuxième année de licence de gestion, je recherche un stage de quatre mois à partir de septembre. Le travail de votre entreprise sur les emballages durables a retenu mon attention, et je serais heureux d'y apporter mon énergie et ma curiosité.

Je serais ravi d'en discuter avec vous à votre convenance.

Veuillez agréer, Madame, Monsieur, mes salutations distinguées.
Camille Martin`,
    },
  },
  {
    id: 'thanks', audience: 'business', paper: 'blank', fallbackPaper: 'blank', style: 'elegante',
    title: { en: 'Client thank-you note', fr: 'Mot de remerciement client' },
    description: { en: 'A personal touch after a purchase or meeting', fr: 'Une attention personnelle après un achat ou un rendez-vous' },
    text: {
      en: `Dear Mr. Dupont,

Thank you for trusting us with your project. It was a real pleasure to meet you, and I am ==delighted to be working with you==.

Please do not hesitate to call me directly if you have any question.

Warmly,
Sophie Laurent
Customer success`,
      fr: `Cher Monsieur Dupont,

Merci de nous avoir confié votre projet. Ce fut un réel plaisir de vous rencontrer, et je suis ==ravie de travailler avec vous==.

N'hésitez pas à m'appeler directement pour toute question.

Bien cordialement,
Sophie Laurent
Relation client`,
    },
  },
  {
    id: 'meeting', audience: 'business', paper: 'ruled', fallbackPaper: 'ruled', style: 'architecte', markdown: true,
    title: { en: 'Meeting notes', fr: 'Compte rendu de réunion' },
    description: { en: 'Decisions, actions, owners', fr: 'Décisions, actions, responsables' },
    text: {
      en: `# Meeting — Product review

Date: Tuesday — Attendees: Léa, Marc, Inès

## Decisions
- ==Launch moved to the 15th==
- Budget approved for the second phase

## Actions
- Léa: update the roadmap (Friday)
- Marc: contact the supplier (Wednesday)
- Inès: prepare the demo`,
      fr: `# Réunion — Revue produit

Date : mardi — Présents : Léa, Marc, Inès

## Décisions
- ==Lancement repoussé au 15==
- Budget validé pour la deuxième phase

## Actions
- Léa : mettre à jour la feuille de route (vendredi)
- Marc : contacter le fournisseur (mercredi)
- Inès : préparer la démonstration`,
    },
  },
  {
    id: 'parcel', audience: 'business', paper: 'blank', fallbackPaper: 'blank', style: 'ronde',
    title: { en: 'Parcel note', fr: 'Petit mot dans le colis' },
    description: { en: 'A handwritten touch inside every order', fr: 'Une touche manuscrite dans chaque commande' },
    text: {
      en: `Hello Emma,

Thank you so much for your order! I packed it myself, with care. I hope you will ==love it as much as we do==.

See you soon,
The Atelier Lune team`,
      fr: `Bonjour Emma,

Un grand merci pour votre commande ! Je l'ai emballée moi-même, avec soin. J'espère que vous ==l'aimerez autant que nous==.

À très bientôt,
L'équipe de l'Atelier Lune`,
    },
  },
  {
    id: 'greeting', audience: 'both', paper: 'blank', fallbackPaper: 'blank', style: 'aeree',
    title: { en: 'Greeting card', fr: 'Carte de vœux' },
    description: { en: 'Large, airy writing for a card', fr: 'Écriture grande et aérée pour une carte' },
    text: {
      en: `Happy birthday, Lucas!

Wishing you a year full of good surprises, laughter and ==everything that makes you happy==.

With love,
Marie`,
      fr: `Joyeux anniversaire, Lucas !

Je te souhaite une année pleine de bonnes surprises, de rires et de ==tout ce qui te rend heureux==.

Avec toute mon affection,
Marie`,
    },
  },
];

type Locale = 'en' | 'fr';
export const localized = <T extends { en: string; fr: string }>(o: T, locale: string): string => o[(locale === 'fr' ? 'fr' : 'en') as Locale];

/** Applique un modèle en respectant l'offre : papier et style suggérés seulement s'ils sont accordés. */
export function applyTemplate(
  t: Template, locale: string, allowed: { papers: readonly string[]; styles: readonly string[]; pens: readonly string[]; inks: readonly string[] },
): { text: string; markdown: boolean; paper?: PaperId; style?: string; pen?: PenId; ink?: InkId } {
  const paper = allowed.papers.includes(t.paper) ? t.paper : allowed.papers.includes(t.fallbackPaper) ? t.fallbackPaper : undefined;
  return {
    text: localized(t.text, locale), markdown: !!t.markdown, paper,
    style: t.style && allowed.styles.includes(t.style) ? t.style : undefined,
    pen: t.pen && allowed.pens.includes(t.pen) ? t.pen : undefined,
    ink: t.ink && allowed.inks.includes(t.ink) ? t.ink : undefined,
  };
}
