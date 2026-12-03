import { useFrame } from '@react-three/fiber';
import { useEffect, useRef } from 'react';
import { hideSplash, splashProgress } from '../../common';

/** Removes the first-load splash once this canvas has drawn a couple of frames (M32). */
export function FirstFrame() {
  const frames = useRef(0);
  // the scene's data is here and its first frame is being prepared (first-load bar)
  useEffect(() => splashProgress('data'), []);
  useFrame(() => {
    if (frames.current > 2) return;
    frames.current += 1;
    if (frames.current === 2) hideSplash();
  });
  return null;
}
