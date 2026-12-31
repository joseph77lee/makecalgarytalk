/** The operator dashboard's menus and their addresses: `/?operator=<section>` (requirement v2.42 §20.1). */
export const SECTIONS = [
  ['reports', 'Reports'],
  ['suspensions', 'Suspensions'],
  ['today', 'Calgary Today'],
  ['questions', 'Questions'],
  ['market', 'Market'],
  ['buildings', 'Buildings'],
  ['metrics', 'Metrics'],
] as const;
export type Section = (typeof SECTIONS)[number][0];

const PARAM = 'operator';

export const isOperatorPage = (search: string): boolean => new URLSearchParams(search).has(PARAM);

/** An unknown or missing name opens Reports. */
export function sectionFrom(search: string): Section {
  const v = new URLSearchParams(search).get(PARAM);
  return SECTIONS.find(([s]) => s === v)?.[0] ?? 'reports';
}

/** The address of a section; other parameters of the page stay. */
export function sectionUrl(section: Section, search = ''): string {
  const q = new URLSearchParams(search);
  q.set(PARAM, section);
  return `/?${q.toString()}`;
}
