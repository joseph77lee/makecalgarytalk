/**
 * The Railway Era's arrival cutscene timeline (requirement v2.5 §5.3), pure: how far the town is
 * built, where the first train is and where the camera looks at each second. Drawn by railway.tsx and
 * cutsceneView.tsx from the same numbers, so the scene and the camera agree.
 */
export const CUTSCENE_SECONDS = 18;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const ease = (v: number) => {
  const k = clamp01(v);
  return k * k * (3 - 2 * k);
};

export interface CutsceneFrame {
  /** How much of the track is laid, from the station outward (0–1). */
  track: number;
  /** How far each landmark has risen (0–1): station, general store, post office. */
  station: number;
  store: number;
  office: number;
  /** The first train: distance of its front behind the station's stopping point (0 = arrived), or null before it shows. */
  trainBehind: number | null;
  /** Fireworks are going off. */
  fireworks: boolean;
  /** The title card shows. */
  title: boolean;
  /** Camera: where it looks (x, z) and how far it stands back (0 = the town, 1 = following the train). */
  focus: 'town' | 'train';
}

/** The scene at t seconds into the cutscene. */
export function cutsceneAt(t: number): CutsceneFrame {
  const trainT = clamp01((t - 8) / 6);
  return {
    track: ease((t - 2) / 3.5),
    station: ease((t - 3.5) / 2),
    store: ease((t - 5) / 1.6),
    office: ease((t - 6.2) / 1.6),
    // Rolls in from 70 units out, slowing to a stop (quadratic ease-out).
    trainBehind: t < 8 ? null : 70 * (1 - trainT) * (1 - trainT),
    fireworks: t >= 14,
    title: t >= 13,
    focus: t >= 8.5 && t < 13 ? 'train' : 'town',
  };
}
