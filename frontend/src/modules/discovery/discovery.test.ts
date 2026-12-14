import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { FORT_JOB_KEYS, jobTitle, RAILWAY_JOBS } from './jobs';
import { parseJournal } from './journal';

describe('discovery', () => {
  it('has the same Fort Era jobs as the server', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261213100000_discovery_core.sql'), 'utf8');
    const list = sql.slice(sql.indexOf('select array['), sql.indexOf(']', sql.indexOf('select array[')));
    const server = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(FORT_JOB_KEYS).toEqual(server);
    expect(jobTitle('nwmp')).toBe('NWMP officer');
  });
  it('has the same Railway Era jobs as the server', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261214200000_discovery_railway.sql'), 'utf8');
    const list = sql.slice(sql.indexOf('select array['), sql.indexOf(']', sql.indexOf('select array[')));
    const server = [...list.matchAll(/'([a-z_]+)'/g)].map((m) => m[1]);
    expect(RAILWAY_JOBS.map((j) => j.key)).toEqual(server);
    expect(jobTitle('station_master')).toBe('Station master');
  });
  it('parses the journal and refuses bad data', () => {
    const j = parseJournal({ jobs: ['cook'], met: ['cook'], met_all: true, found_cat: false, new_badge: true });
    expect(j).toEqual({ jobs: ['cook'], met: ['cook'], metAll: true, metAllRailway: false, foundCat: false, newBadge: true });
    expect(parseJournal({ jobs: [], met: [], met_all_railway: true }).metAllRailway).toBe(true);
    expect(parseJournal({ jobs: [], met: [] }).newBadge).toBeUndefined();
    expect(() => parseJournal({ jobs: [1], met: [] })).toThrow();
  });
});
