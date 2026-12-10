/** Shared bits of the code-built models (colours, roof prism, tap handling). */
import * as THREE from 'three';
import type { ThreeEvent } from '@react-three/fiber';

export const PALETTE = {
  log: '#7f5a3a',
  roof: '#5a4433',
  stone: '#86827b',
  canvas: '#efe6d3',
  dark: '#3b2c20',
  window: '#2b2116',
  flag: '#c23b2c',
  vine: '#3f7a3a',
  lantern: '#ffcf7a',
};

export const HOUSE_COLOURS: Record<string, string> = {
  red: '#b5322a',
  ochre: '#c9963a',
  green: '#5d8a4a',
  teal: '#2f8a8a',
  blue: '#3f6fa0',
  plum: '#7a3f6b',
  white: '#efe9dc',
  charcoal: '#3b3f45',
};

/** A roof prism: width along x, depth along z, height h; base at y = 0. */
export function prismGeometry(w: number, d: number, h: number): THREE.BufferGeometry {
  const shape = new THREE.Shape();
  shape.moveTo(-d / 2, 0);
  shape.lineTo(d / 2, 0);
  shape.lineTo(0, h);
  shape.closePath();
  const g = new THREE.ExtrudeGeometry(shape, { depth: w, bevelEnabled: false });
  g.translate(0, 0, -w / 2);
  g.rotateY(Math.PI / 2);
  return g;
}

/** Stops a click that was really a drag from opening anything. */
export function tapOnly(handler: () => void) {
  return (e: ThreeEvent<MouseEvent>) => {
    if (e.delta > 6) return;
    e.stopPropagation();
    handler();
  };
}

/** Wall width, height and depth of a house by level (a level-1 tent is about 1.9 × 1.35 × 1.7). */
export function houseSize(level: number): { w: number; h: number; d: number } {
  if (level <= 1) return { w: 1.9, h: 1.35, d: 1.7 };
  const s = 0.85 + Math.min(level, 8) * 0.1;
  return { w: (level >= 6 ? 3.4 : level >= 5 ? 2.8 : 2.4) * s, h: (level >= 5 ? 2.4 : 1.5) * s, d: (level >= 6 ? 2.6 : 1.9) * s };
}

/** A stable flag colour per community (or union village). */
const FLAG_COLOURS = ['#c23b2c', '#2f6fa0', '#3f8a4a', '#c9963a', '#7a3f6b', '#2f8a8a', '#b5602a', '#4a4f9a'];
export function flagColour(key: string): string {
  let h = 0;
  for (let i = 0; i < key.length; i++) h = (h * 31 + key.charCodeAt(i)) >>> 0;
  return FLAG_COLOURS[h % FLAG_COLOURS.length];
}
