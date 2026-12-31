import { describe, expect, it } from 'vitest';
import { isOperatorPage, sectionFrom, SECTIONS, sectionUrl } from './sections';

describe('operator dashboard addresses', () => {
  it('is the dashboard only with the parameter', () => {
    expect(isOperatorPage('?operator=reports')).toBe(true);
    expect(isOperatorPage('?operator')).toBe(true);
    expect(isOperatorPage('')).toBe(false);
    expect(isOperatorPage('?post=operator')).toBe(false);
  });
  it('every section survives a reload', () => {
    for (const [s] of SECTIONS) expect(sectionFrom(sectionUrl(s).slice(1))).toBe(s);
  });
  it('opens Reports for an unknown or empty name', () => {
    expect(sectionFrom('?operator')).toBe('reports');
    expect(sectionFrom('?operator=toString')).toBe('reports');
  });
  it('keeps the other parameters', () => {
    expect(sectionUrl('metrics', '?operator=today&devuser=1')).toBe('/?operator=metrics&devuser=1');
  });
});
