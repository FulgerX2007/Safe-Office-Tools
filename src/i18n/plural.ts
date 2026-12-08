export type Locale = 'ru' | 'ro' | 'en';

/** BCP 47 tags used with Intl. */
export const INTL_TAG: Record<Locale, string> = { ru: 'ru-RU', ro: 'ro-RO', en: 'en-US' };

/**
 * Plural forms by CLDR category; `#` is replaced with the number.
 *   ru: one (1, 21), few (2–4, 22–24), many (5–20, 25…)
 *   ro: one (1), few (0, 2–19, 101–119), other (20–100…: "20 de pagini")
 *   en: one, other
 */
export interface PluralForms {
  one: string;
  few?: string;
  many?: string;
  other: string;
}

const rules = new Map<Locale, Intl.PluralRules>();

export function count(locale: Locale, n: number, forms: PluralForms): string {
  let pr = rules.get(locale);
  if (!pr) rules.set(locale, (pr = new Intl.PluralRules(INTL_TAG[locale])));
  const category = pr.select(n);
  const form = (category === 'one' || category === 'few' || category === 'many' ? forms[category] : undefined) ?? forms.other;
  return form.replace('#', new Intl.NumberFormat(INTL_TAG[locale]).format(n));
}
