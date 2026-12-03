import { useFrame } from '@react-three/fiber';
import { useRef } from 'react';
import { hideSplash } from '../../common';

/** Removes the first-load splash once this canvas has drawn a couple of frames (M32). */
export function FirstFrame() {
  const frames = useRef(0);
  useFrame(() => {
    if (frames.current > 2) return;
    frames.current += 1;
    if (frames.current === 2) hideSplash();
  });
  return null;
}
