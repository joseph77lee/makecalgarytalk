/**
 * Public neighbourhood place suggestions for Today's Question (requirement.md v2.9 §10.1).
 * Real OSM public place names derived from data/calgary/source/community_real_places.json,
 * combined with friendly local public-spot defaults so every Calgary community has 1-tap chips.
 */

const NAMED_PLACES: Record<string, string[]> = {
  ABB: ['Abbeydale Community outdoor rink'],
  ACA: ['SMS Panthers home field'],
  ALB: ['Albert Park Radisson Heights public tennis courts'],
  ARB: ['Calgary Public Library - Crowfoot'],
  BLN: ['Calgary Public Library - Memorial Park'],
  BOW: ['Bowness Park Wading Pool'],
  BRD: ['Bridgeland public tennis courts'],
  BRE: ['Brentwood Outdoor Rink', 'Calgary Public Library - Nose Hill', 'Brenner Soccer Field'],
  CAN: ['Canyon Meadows Community outdoor rink'],
  CAR: ['Carrington Skate Park'],
  CHA: ['Lake Chaparral Tennis Court'],
  CHV: ['East Arena', 'Calgary Public Library - Country Hills'],
  CIT: ['Citadel Public Rink'],
  CPF: ['Marquis de Lorne Community tennis courts', 'Marquis de Lorne Community outdoor rink'],
  CRE: ['Crescent Heights Community outdoor rink', 'North Hill Curling Club'],
  DDG: ['Quarry Park Library'],
  DNE: ['The Bounce Outdoor Basketball Court', 'Calgary Central Library'],
  DRN: ['Deer Run Skatespot', 'Little Library'],
  EAU: ["Prince's Island Lagoon"],
  EDG: ['Edgemont public tennis courts', 'Edgemont Outdoor Rink'],
  EPK: ['The Glencoe Club'],
  EVE: ['Evergreen Community Association', 'Evergreen Soccer Field'],
  FLN: ['Calgary Public Library - Forest Lawn'],
  GAW: ['Garrison Curling Club'],
  GDL: ['Glendale Community Outdoor Rink'],
  HAM: ['Hamptons public tennis courts'],
  HAR: ['Harvest Outdoor Rink'],
  HAY: ['Haysboro Community outdoor rink'],
  HIL: ['Riley Park wading pool', 'Reg Erhardt Library'],
  HIW: ['Highwood Community outdoor rink'],
  HOU: ['Calgary Public Library - Louise Riley Branch'],
  HSN: ['Bearspaw Marina'],
  HUN: ['Huntington Hills Skatepark', 'Calgary Public Library - Judith Ubach branch'],
  ING: ['Inglewood Community outdoor rink'],
  KEL: ['CKE Icerink', 'CKE Skatespot'],
  KIL: ['Killarney public tennis courts'],
  KIN: ['Kingsland Community Association outdoor rink'],
  LKV: ['Lakeview Community Rink'],
  MAL: ['Mayland/Deerfoot Park public tennis courts'],
  MID: ['Mid-Sun Skatespot'],
  MPL: ['Mapleridge Soccer Field'],
  MRT: ['Calgary Public Library - Saddletowne'],
  NEB: ['New Brighton community outdoor rink', 'New Brighton Skate Park'],
  OAK: ['Oakridge Community outdoor rink'],
  PAT: ['Patterson public tennis courts'],
  PIN: ['Calgary Public Library - Village Square'],
  PKD: ['Parkdale Outdoor Rink'],
  POI: ['Point McKay Tennis Courts'],
  RAM: ['Ramsay public tennis courts'],
  RCK: ['Nicholls Family Library'],
  REN: ['Henry Viney Arena'],
  RIC: ['Richmond Community outdoor rink'],
  ROX: ['Derek Lester Tennis Courts'],
  RUT: ['Rutland Park Community outdoor rink'],
  SDC: ['Sundance Residents tennis courts', 'Fish Creek Baseball Field'],
  SET: ['Seton Calgary Public Library'],
  SGH: ['Sage Hill Public Library'],
  SHN: ['Calgary Public Library - Shawnessy'],
  SHS: ['Shawnee Slopes public tennis courts'],
  SIG: ['Signal Hill Library'],
  SIL: ['Silver Springs Community outdoor rink'],
  SKR: ['Calgary Public Library - Skyview'],
  SOV: ['Southview Community outdoor rink'],
  SOW: ['Southwood Skatepark', 'Calgary Public Library - Southwood', 'Harold Panabaker Soccer Field'],
  SPH: ['Hauk Field'],
  SSD: ['Sunnyside Outdoor Skating Rink', 'Calgary Curling Club'],
  STA: ["St. Andrew's Heights Community tennis courts"],
  TUS: ['Tuscany Club Splash Park'],
  UMR: ['Mount Royal Community tennis courts'],
  UOC: ['Volleydome', 'Gallagher Library'],
  WGT: ['Westgate Community outdoor rink'],
  WHI: ['Whitehorn Outdoor Rink'],
  WIL: ['Trico Centre', 'Calgary Public Library - Fish Creek'],
  WLD: ['Wildwood Community tennis courts', 'Wildwood Community outdoor rink'],
  WND: ['Windsor Park Community tennis courts'],
  WOO: ['Woodcreek Community outdoor rink'],
  YKV: ['Yorkville Skatepark'],
};

const CITY_FALLBACKS = ['Fish Creek Park', 'Nose Hill Park', 'Bow River pathway', 'Fort Calgary'];

/** Up to 4 public place suggestion chips for a resident's neighbourhood. */
export function suggestPlaces(communityCode: string | null | undefined, communityName: string | null | undefined): string[] {
  const out: string[] = [];
  const add = (label: string) => {
    const clean = label.trim();
    if (!clean || out.some((x) => x.toLowerCase() === clean.toLowerCase())) return;
    out.push(clean);
  };
  if (communityCode) {
    for (const p of NAMED_PLACES[communityCode.toUpperCase()] ?? []) add(p);
  }
  if (communityName) {
    add(`${communityName} park`);
    add(`${communityName} outdoor rink`);
    add(`${communityName} pathway`);
    add(`${communityName} community hall`);
  }
  for (const fallback of CITY_FALLBACKS) {
    if (out.length >= 4) break;
    add(fallback);
  }
  return out.slice(0, 4);
}
