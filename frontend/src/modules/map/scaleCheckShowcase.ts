/** Views of the showcase's Scale & Animals tab. */
export type ScaleCheckView = 'all' | 'people' | 'animals';

/** Where the animals stand: their own area to the right of the people (x). */
export const SCALE_CHECK_ANIMALS_X = 9.5;

export const SCALE_CHECK_VIEWS: Record<ScaleCheckView, { cam: [number, number, number]; target: [number, number, number] }> = {
  all: { cam: [4.6, 4.2, 13.5], target: [4.6, 0.4, 0] },
  people: { cam: [0, 1.25, 4.4], target: [0, 0.5, 0.5] },
  animals: { cam: [SCALE_CHECK_ANIMALS_X - 1.2, 2.4, 7.6], target: [SCALE_CHECK_ANIMALS_X - 1.2, 0.45, 0] },
};

/** The map's Fort Era people models (polyforkModels.json `person.*`), as they stand on the map. */
export const SCALE_CHECK_PEOPLE = [
  'person.farmer',
  'person.settler',
  'person.man',
  'person.officer',
  'person.elder',
  'person.child',
  'person.woman',
  'person.farmer.f',
  'person.settler.f',
  'person.townwoman',
  'person.youngwoman',
  'person.elder.f',
  'person.child.f',
];

/** The map's animals, wagon and canoe (polyforkModels.json). */
export const SCALE_CHECK_ANIMALS = [
  'animal.horse',
  'animal.ridinghorse',
  'animal.drafthorse',
  'animal.bison',
  'animal.deer',
  'animal.dog',
  'animal.cat',
  'animal.chicken',
  'animal.bird',
  'cart.fort',
  'boat.canoe',
];
