/**
 * The map's three zoom levels (requirement.md v2.5 §4.2), by the camera's distance from the view
 * centre: city (aerial: rivers, terrain, names), community (buildings, boards, flags) and alley
 * (house details, walking NPCs, smoke and animals). The default view is alley zoom, so people can
 * be tapped right away.
 */
export const ALLEY_DISTANCE = 95;
export const COMMUNITY_DISTANCE = 220;

export type ZoomLevel = 'alley' | 'community' | 'city';
export function zoomLevel(distance: number): ZoomLevel {
  return distance < ALLEY_DISTANCE ? 'alley' : distance < COMMUNITY_DISTANCE ? 'community' : 'city';
}
