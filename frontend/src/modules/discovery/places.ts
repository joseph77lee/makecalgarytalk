/**
 * The hidden places across the city map (requirement.md §16): never listed or marked anywhere, only
 * counted once found. The keys match the server's list (discovery.hidden_places).
 */
export const HIDDEN_PLACES = [
  { key: 'boulder', title: 'Scratching boulder', found: 'You found the scratching boulder!' },
  { key: 'painter', title: 'Painter on the hill', found: 'You found the painter on the hill!' },
  { key: 'treehouse', title: 'Cabin in the tree', found: 'You found the cabin in the tree!' },
  { key: 'beaver_dam', title: 'Beaver dam', found: 'You found the beaver dam!' },
  { key: 'squirrel_town', title: 'Ground squirrel town', found: 'You found the ground squirrel town!' },
  { key: 'outhouse', title: 'Rattling outhouse', found: 'You found the rattling outhouse!' },
] as const;

export type HiddenPlace = (typeof HIDDEN_PLACES)[number]['key'];

/** What the toast says when a resident finds a place: what it is and how many so far. */
export function foundLine(place: HiddenPlace, count: number, badge: boolean): string {
  if (badge) return 'You found all six hidden places! A spyglass is on its way to your yard.';
  return `${HIDDEN_PLACES.find((p) => p.key === place)?.found} Discoveries ${count} / ${HIDDEN_PLACES.length}`;
}
