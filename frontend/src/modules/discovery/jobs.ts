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

/**
 * Jobs the Railway Era adds (requirement.md v2.5 §4a): the same keys as the server's
 * discovery.railway_jobs(). The Fort Era's people stay; these join them when the railway arrives.
 */
export const RAILWAY_JOBS = [
  { key: 'station_master', title: 'Station master', blurb: 'Runs the station and sees the trains in and out.' },
  { key: 'porter', title: 'Porter', blurb: 'Carries trunks and bags along the platform.' },
  { key: 'telegraph_operator', title: 'Telegraph operator', blurb: 'Taps out the news along the wire.' },
  { key: 'shopkeeper', title: 'Shopkeeper', blurb: 'Keeps the general store stocked from the trains.' },
] as const;
export type RailwayJob = (typeof RAILWAY_JOBS)[number]['key'];
export const RAILWAY_JOB_KEYS: RailwayJob[] = RAILWAY_JOBS.map((j) => j.key);

/** Any job an NPC can have, in any era built so far. */
export type Job = FortJob | RailwayJob;
/** The jobs of an era (an era keeps the jobs of the eras before it). */
export const jobsOfEra = (era: string): Job[] => (era === 'fort' ? [...FORT_JOB_KEYS] : [...FORT_JOB_KEYS, ...RAILWAY_JOB_KEYS]);
export const jobTitle = (key: string): string => [...FORT_JOBS, ...RAILWAY_JOBS].find((j) => j.key === key)?.title ?? key;
