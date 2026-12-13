/**
 * Fort Era jobs NPCs can have (requirement.md v2.5 §4a). The same keys as the server's
 * discovery.fort_jobs(); the journal shows one entry per job.
 */
export const FORT_JOBS = [
  { key: 'nwmp', title: 'NWMP officer', blurb: 'Keeps the peace in red serge.' },
  { key: 'blacksmith', title: 'Blacksmith', blurb: 'Shoes horses and mends tools at the anvil.' },
  { key: 'carpenter', title: 'Carpenter', blurb: 'Raises the cabins and the palisade.' },
  { key: 'trader', title: 'Trader', blurb: 'Keeps the trading store stocked.' },
  { key: 'cook', title: 'Cook', blurb: 'Feeds the fort from the cookhouse.' },
  { key: 'laundress', title: 'Laundress', blurb: 'Washes and hangs the fort’s linen.' },
  { key: 'farmer', title: 'Farmer', blurb: 'Works the fields beyond the fort.' },
  { key: 'teacher', title: 'Schoolteacher', blurb: 'Teaches the settlement’s children.' },
  { key: 'doctor', title: 'Doctor', blurb: 'Tends the sick with a black bag.' },
  { key: 'mail_rider', title: 'Mail rider', blurb: 'Carries letters along the trails.' },
  { key: 'fisher', title: 'Fisher', blurb: 'Fishes the Bow and the Elbow.' },
  { key: 'kids', title: 'Children', blurb: 'Play, run and chase each other.' },
  { key: 'elder', title: 'Elder', blurb: 'Watches the fort from a bench.' },
] as const;

export type FortJob = (typeof FORT_JOBS)[number]['key'];
export const FORT_JOB_KEYS: FortJob[] = FORT_JOBS.map((j) => j.key);
export const jobTitle = (key: string): string => FORT_JOBS.find((j) => j.key === key)?.title ?? key;
