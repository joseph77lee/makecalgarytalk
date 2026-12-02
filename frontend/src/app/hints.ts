/**
 * Hint bubbles (requirement.md v1.55 §7.3): a mini villager now and then says one plain sentence
 * about the player's next step, picked for their state; never a hint for something already done,
 * no emoji. Shown mostly before the Community Hall and on days without posts. The texts are data
 * (edit them here; English only).
 */
export interface HintInput {
  /** On my own community's island (no hints while visiting). */
  mine: boolean;
  /** Still in the Welcome sign tutorial (the action bar already says what to do). */
  inTutorial: boolean;
  communityName: string;
  verified: boolean;
  linked: boolean;
  hallBuilt: boolean;
  /** Today's local posts ride on the villagers (then hints rest once the Hall stands). */
  hasPosts: boolean;
  /** Places that have all their help today (ready tomorrow). */
  readyTomorrow: string[];
  /** Starter guide (v1.57 §7.3): I saved the look form at least once. */
  customized: boolean;
  /** I checked in at the Welcome sign today. */
  attendedToday: boolean;
  /** I did the Welcome sign tutorial today (the check-in starts the next day). */
  tutorialDoneToday: boolean;
  /** I have helped a community other than my own. */
  helpedElsewhere: boolean;
}

export const HINT_TEXTS = {
  verify: (community: string) => `Check in from ${community} on 3 days to become a resident!`,
  residentsBuildHall: 'Residents can build our Community Hall.',
  hallOpensNews: 'Once the Hall is built, we can post neighbourhood news!',
  linkForHall: 'Link your account to help build the Hall!',
  linkToKeep: 'Link your account so your progress is never lost.',
  buildHall: "Let's finish our Hall together!",
  readyTomorrow: (place: string) => `Our ${place} will be ready tomorrow!`,
  threeHelps: 'Every tap builds our neighbourhood, 3 helps a day!',
  neighbours: 'More neighbours, more places to build!',
  customize: 'Tap your face at the top to change how you look.',
  checkIn: 'Tap the Welcome sign once a day to climb the board.',
  helpElsewhere: 'Open the map to help other neighbourhoods too!',
} as const;

export function hintsFor(s: HintInput): string[] {
  if (!s.mine || s.inTutorial) return [];
  if (s.hallBuilt && s.hasPosts) return [];
  const hints: string[] = [];
  if (!s.verified) {
    hints.push(HINT_TEXTS.verify(s.communityName));
    if (!s.hallBuilt) hints.push(HINT_TEXTS.residentsBuildHall, HINT_TEXTS.hallOpensNews);
  } else if (!s.linked) {
    hints.push(s.hallBuilt ? HINT_TEXTS.linkToKeep : HINT_TEXTS.linkForHall);
    if (!s.hallBuilt) hints.push(HINT_TEXTS.linkToKeep);
  } else if (!s.hallBuilt) {
    hints.push(HINT_TEXTS.buildHall);
  }
  // starter hints (v1.57 §7.3), each only while not done
  if (!s.customized) hints.push(HINT_TEXTS.customize);
  if (!s.attendedToday && !s.tutorialDoneToday) hints.push(HINT_TEXTS.checkIn);
  if (!s.helpedElsewhere) hints.push(HINT_TEXTS.helpElsewhere);
  for (const place of s.readyTomorrow.slice(0, 2)) hints.push(HINT_TEXTS.readyTomorrow(place));
  hints.push(HINT_TEXTS.threeHelps, HINT_TEXTS.neighbours);
  return hints;
}
