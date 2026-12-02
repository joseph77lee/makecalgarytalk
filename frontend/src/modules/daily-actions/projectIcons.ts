import { modelKey } from '../island-view';

/** Icons for building keys in the action bar (starter steps by their model, v1.55 §7.6c); unknown keys get a generic one. */
const ICONS: Record<string, string> = {
  'welcome-sign': '🪧',
  'gateway-arch': '🏛️',
  'fire-pit': '🔥',
  'warming-hut': '🛖',
  'community-hall': '🏛',
  'frozen-pond': '🧊',
  'skating-rink': '⛸️',
  'hockey-rink': '🏒',
  playground: '🛝',
  'sledding-hill': '🛷',
  'dog-park': '🐕',
  'pathway-lights': '🏮',
  'community-garden': '🥕',
  'neighbourhood-park': '🌳',
  'real.basketball-court': '🏀',
  'real.pickleball-courts': '🏓',
  'real.volleyball-court': '🏐',
  'real.splash-park': '💦',
  'real.tennis-courts': '🎾',
  'real.outdoor-rink': '⛸️',
  'real.skate-park': '🛹',
  'real.curling-club': '🥌',
  'real.library': '📚',
  'real.soccer-field': '⚽',
  'real.ball-diamond': '⚾',
  'touch.little-free-library': '📖',
  'touch.community-mailbox': '📮',
  'touch.flower-bench': '🌻',
  'touch.bird-feeder-tree': '🐦',
  'touch.bus-stop': '🚏',
  'touch.snowman-corner': '☃️',
  'touch.backyard-rink': '🏒',
};

export const projectIcon = (key: string): string => ICONS[modelKey(key)] ?? '🏗️';
