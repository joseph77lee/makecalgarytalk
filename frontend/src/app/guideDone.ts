import type { GuideKey } from './guideCards';

/** What the starter guide's ✓ marks are made from (requirement.md v1.57 §5.3). */
export interface GuideInput {
  /** I picked my community. */
  hasCommunity: boolean;
  /** I saved the look form at least once. */
  customized: boolean;
  /** On my own community's island (its Hall and my tutorial are known only there). */
  mine: boolean;
  /** My Welcome sign tutorial is still going (only known on my own island). */
  inTutorial: boolean;
  attendedToday: boolean;
  /** A Verified Resident of my community (whatever island I am looking at). */
  verified: boolean;
  helpedElsewhere: boolean;
  /** Accounts that joined with my invite link. */
  invited: number;
  linked: boolean;
  /** This island's Community Hall stands (counts only on my own island). */
  hallBuilt: boolean;
}

/** Guide cards already done: shown with ✓ (no reward, no pop-up). */
export function guideDone(s: GuideInput): Partial<Record<GuideKey, boolean>> {
  return {
    neighbourhood: s.hasCommunity,
    villager: s.customized,
    help: (s.mine && !s.inTutorial) || s.helpedElsewhere,
    checkIn: s.attendedToday,
    resident: s.verified,
    elsewhere: s.helpedElsewhere,
    invite: s.invited > 0,
    link: s.linked,
    hall: s.mine && s.hallBuilt,
  };
}
