/** Insère à la sélection en conservant l'historique « annuler » natif du navigateur (execCommand), avec repli si indisponible. */
export function insertKeepingUndo(el: HTMLTextAreaElement, from: number, to: number, text: string): void {
  el.focus();
  el.setSelectionRange(from, to);
  if (!document.execCommand('insertText', false, text)) {
    el.setRangeText(text, from, to, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  }
}

/**
 * Le curseur est-il dans une formule ? Comptage des « $ » non échappés avant lui : « $$ » ouvre/ferme une formule isolée, un « $ » seul une formule en ligne
 * (même règle d'appariement approchée que le moteur ; suffisant pour décider s'il faut entourer un extrait de « $ »).
 */
export function insideMath(text: string, pos: number): boolean {
  const before = text.slice(0, pos);
  const dd = (before.match(/(?<!\\)\$\$/g) ?? []).length;
  const single = (before.replace(/(?<!\\)\$\$/g, '').match(/(?<!\\)\$/g) ?? []).length;
  return dd % 2 === 1 || single % 2 === 1;
}

/** Insère un extrait LaTeX : « § » marque la place du curseur (remplacé par la sélection éventuelle). Hors formule, l'extrait est entouré de « $ ». */
export function insertSnippet(el: HTMLTextAreaElement, snippet: string, wrap?: '$' | '$$'): void {
  const a = el.selectionStart, b = el.selectionEnd;
  const sel = el.value.slice(a, b);
  const open = wrap ?? (insideMath(el.value, a) ? '' : '$');
  const marker = snippet.indexOf('§');
  const body = marker >= 0 ? snippet.replace('§', sel) : snippet;
  const text = open + body + open;
  insertKeepingUndo(el, a, b, text);
  const caret = marker >= 0 ? a + open.length + marker + sel.length : a + text.length - open.length;
  el.setSelectionRange(caret, caret);
}
