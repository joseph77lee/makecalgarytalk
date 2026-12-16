/**
 * Era progression roadmap data for the About & Era Roadmap sheet (requirement.md v2.8 §3, §5.1, §7.1).
 * Thresholds match the server era table (`eras.eras`) and requirement.md §5.1.
 */
import type { EraKey } from './status';

export interface EraMilestone {
  n: number;
  key: EraKey;
  name: string;
  years: string;
  threshold: number;
  landmarks: string;
  unlocks: string;
  implemented: boolean;
}

export type MilestoneState = 'reached' | 'current' | 'next' | 'future';

export const ERA_ROADMAP: readonly EraMilestone[] = [
  {
    n: 1,
    key: 'fort',
    name: 'Fort Era',
    years: '1875–1882',
    threshold: 0,
    landmarks: 'Log fort, tents, cabins',
    unlocks: 'My house, Fort Calgary board, notice board, daily question',
    implemented: true,
  },
  {
    n: 2,
    key: 'railway',
    name: 'Railway & Town',
    years: '1883–1893',
    threshold: 50,
    landmarks: 'CPR station, general store, post office, bridges',
    unlocks: 'Safe neighbour marketplace & location verification',
    implemented: true,
  },
  {
    n: 3,
    key: 'sandstone',
    name: 'Sandstone City',
    years: '1894–1911',
    threshold: 300,
    landmarks: 'Sandstone city hall, bank, school',
    unlocks: 'City hall central board, verified-resident crests, weekly roles',
    implemented: false,
  },
  {
    n: 4,
    key: 'stampede',
    name: 'Stampede & First Oil',
    years: '1912–1946',
    threshold: 1000,
    landmarks: 'Rodeo grounds, derricks, streetcar',
    unlocks: 'Community events calendar, summer festival',
    implemented: false,
  },
  {
    n: 5,
    key: 'oil',
    name: 'Oil Capital',
    years: '1947–1979',
    threshold: 3000,
    landmarks: 'Office towers, observation tower, suburbs',
    unlocks: 'Local business buildings',
    implemented: false,
  },
  {
    n: 6,
    key: 'olympic',
    name: 'Olympic City',
    years: '1980–1999',
    threshold: 7000,
    landmarks: 'LRT, arena, ski jump',
    unlocks: 'Monthly community league',
    implemented: false,
  },
  {
    n: 7,
    key: 'skyline',
    name: 'Modern Skyline',
    years: '2000–2025',
    threshold: 15000,
    landmarks: 'Pedestrian bridge, library, towers',
    unlocks: 'Help & share board',
    implemented: false,
  },
  {
    n: 8,
    key: 'future',
    name: 'Future City',
    years: '2026+',
    threshold: 30000,
    landmarks: 'Chosen by resident vote',
    unlocks: 'Resident-proposed features',
    implemented: false,
  },
];

/** Classifies an era milestone relative to the city's current era number. */
export function milestoneState(milestone: EraMilestone, currentEraN: number): MilestoneState {
  if (milestone.n < currentEraN) return 'reached';
  if (milestone.n === currentEraN) return 'current';
  if (milestone.n === currentEraN + 1) return 'next';
  return 'future';
}

/** Human-readable unlock threshold for a roadmap row. */
export function milestoneThresholdLabel(milestone: EraMilestone): string {
  if (milestone.threshold <= 0) return 'Start';
  return `${milestone.threshold.toLocaleString('en-CA')} residents`;
}
