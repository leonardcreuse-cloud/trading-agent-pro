import { PLAN_LIST, type PlanConfig } from '@/config/plans';
import { capabilities, type Capabilities } from '@/lib/converter/policy';

/** Nom de l'offre la plus basse qui accorde une capacité (affiché sur ce qui est verrouillé). */
export function unlockedBy(test: (caps: Capabilities, plan: PlanConfig) => boolean, styleIds: readonly string[]): string | null {
  const p = PLAN_LIST.find((pl) => test(capabilities(pl, styleIds), pl));
  return p ? p.name : null;
}
