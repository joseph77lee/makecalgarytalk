/** The guide's cards (requirement.md v1.57 §5.3). */
export type GuideKey = 'neighbourhood' | 'villager' | 'help' | 'checkIn' | 'resident' | 'elsewhere' | 'invite' | 'link' | 'hall' | 'news';

/** The guide's picture cards (requirement.md v1.57 §5.3): the simplest words, in play order. */
export const GUIDE_CARDS: { key: GuideKey; icon: string; title: string; text: string }[] = [
  { key: 'neighbourhood', icon: '🏘️', title: 'Pick your neighbourhood', text: 'The game opens on the community you live in.' },
  { key: 'villager', icon: '🧑', title: 'Make your villager', text: 'Tap your face at the top to change how you look.' },
  { key: 'help', icon: '⚡', title: 'Help 3 times a day', text: 'Tap a place on the bar. It is built the next morning.' },
  { key: 'checkIn', icon: '🪧', title: 'Check in at the Welcome sign', text: 'Tap it once a day to climb the monthly board.' },
  { key: 'resident', icon: '🏠', title: 'Check in from your community on 3 days', text: 'Then you are a resident: your own house and more places to build.' },
  { key: 'elsewhere', icon: '🗺️', title: 'Help another neighbourhood', text: 'Open the map and help their first places too.' },
  { key: 'invite', icon: '👋', title: 'Invite a neighbour', text: 'Share your link. More neighbours, more places to build.' },
  { key: 'link', icon: '🔗', title: 'Link your account', text: 'Keep your progress on any device and help build the Hall.' },
  { key: 'hall', icon: '🏛️', title: 'Build the Community Hall together', text: 'Residents with a linked account build it. Its builders become Founding Residents.' },
  { key: 'news', icon: '📰', title: 'Post neighbourhood news', text: 'The Hall opens local news for everyone to read.' },
];
