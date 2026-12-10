import { COLOUR_HEX, type HouseColour } from './houses';

interface Props {
  level: number;
  colour: HouseColour | null;
  dormant: boolean;
  size?: number;
}

const LOG = '#7f5a3a';
const ROOF = '#5a4433';
const CANVAS = '#efe6d3';
const WINDOW = '#2b2116';

/**
 * A flat 2D picture of a house level for the Home sheet (the 3D models come with the map in M4).
 * Colours follow the fort-era palette; the chosen colour paints the walls from level 3.
 */
export function HouseIcon({ level, colour, dormant, size = 96 }: Props) {
  const wall = colour ? COLOUR_HEX[colour] : LOG;
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={`House level ${level}${dormant ? ', covered in vines' : ''}`}>
      <ellipse cx="32" cy="58" rx="26" ry="4" fill="#6d5a42" opacity="0.25" />
      {level === 1 && <path d="M10 56 32 20l22 36Z" fill={CANVAS} stroke="#c9bda4" strokeWidth="1.5" />}
      {level === 1 && <path d="M28 56 32 44l4 12Z" fill="#8a7d62" />}
      {level === 2 && (
        <>
          <rect x="14" y="34" width="36" height="22" fill={LOG} />
          <path d="M10 36 32 20l22 16Z" fill={ROOF} />
          <rect x="22" y="44" width="7" height="12" fill={WINDOW} />
          <rect x="35" y="41" width="8" height="6" fill={WINDOW} />
        </>
      )}
      {level >= 3 && level <= 4 && (
        <>
          <rect x="14" y="32" width="36" height="24" fill={wall} />
          <path d="M10 34 32 16l22 18Z" fill={ROOF} />
          <rect x="22" y="43" width="7" height="13" fill={WINDOW} />
          <rect x="35" y="40" width="8" height="7" fill={WINDOW} />
          <rect x="40" y="18" width="5" height="10" fill="#86827b" />
        </>
      )}
      {level === 4 && <path d="M4 56V50M8 56V50M56 56V50M60 56V50M4 52h8M52 52h8" stroke={LOG} strokeWidth="1.5" />}
      {level >= 5 && level <= 6 && (
        <>
          <rect x={level === 6 ? 8 : 14} y="24" width={level === 6 ? 48 : 36} height="32" fill={wall} />
          <path d={level === 6 ? 'M4 26 32 8l28 18Z' : 'M10 26 32 10l22 16Z'} fill={ROOF} />
          <rect x="22" y="44" width="7" height="12" fill={WINDOW} />
          <rect x="35" y="44" width="8" height="6" fill={WINDOW} />
          <rect x="20" y="31" width="8" height="6" fill={WINDOW} />
          <rect x="35" y="31" width="8" height="6" fill={WINDOW} />
        </>
      )}
      {level >= 7 && (
        <>
          <rect x="6" y="26" width="52" height="30" fill={wall} />
          <path d="M2 28 32 10l30 18Z" fill={ROOF} />
          <rect x="28" y="42" width="8" height="14" fill={WINDOW} />
          <rect x="12" y="34" width="8" height="6" fill={WINDOW} />
          <rect x="44" y="34" width="8" height="6" fill={WINDOW} />
          <path d="M32 10V2" stroke={WINDOW} strokeWidth="1.5" />
          <path d="M32 2h9l-2 3 2 3h-9Z" fill="#c23b2c" />
        </>
      )}
      {level === 8 && <rect x="2" y="50" width="60" height="6" fill="#d9a548" />}
      {dormant && (
        <g stroke="#3f7a3a" strokeWidth="2" fill="none" strokeLinecap="round" aria-hidden="true">
          <path d="M14 56c2-6-2-10 1-15s-2-8 1-12" />
          <path d="M50 56c-2-6 2-9-1-14s2-7-1-11" />
          <circle cx="15" cy="41" r="1.6" fill="#5d8a4a" />
          <circle cx="49" cy="42" r="1.6" fill="#5d8a4a" />
        </g>
      )}
    </svg>
  );
}
