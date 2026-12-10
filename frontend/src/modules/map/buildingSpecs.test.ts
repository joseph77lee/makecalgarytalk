import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { isBuildingKey } from './buildingSpecs';

describe('building specs', () => {
  it('has a model for every catalogue key in the construction migration', () => {
    const sql = readFileSync(resolve(__dirname, '../../../../supabase/migrations/20261210180200_construction_core.sql'), 'utf8');
    const block = sql.slice(sql.indexOf('insert into construction.catalogue'), sql.indexOf('create table construction.votes'));
    const keys = [...block.matchAll(/\(\s*'([a-z_]+)',\s*'/g)].map((m) => m[1]);
    expect(keys.length).toBeGreaterThan(25);
    for (const k of keys) expect(isBuildingKey(k), k).toBe(true);
  });
});
