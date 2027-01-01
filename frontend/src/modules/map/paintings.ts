/**
 * The two pictures on the hidden painter's canvas (requirement.md §16, Scotsman's Hill), drawn once
 * with canvas 2D: the valley in front of the painter in 1875, and the same valley with the Calgary
 * skyline of today. The only place on the map where the modern city is hinted at (§5.2).
 */
import { seeded } from './scene';

export const PAINTING_W = 512;
export const PAINTING_H = 352;

type Ctx = CanvasRenderingContext2D;

function canvas(): [HTMLCanvasElement, Ctx] | null {
  const c = document.createElement('canvas');
  c.width = PAINTING_W;
  c.height = PAINTING_H;
  const ctx = c.getContext('2d');
  return ctx ? [c, ctx] : null;
}

/** Short strokes of nearly the same colour, so flat areas look painted. */
function strokes(ctx: Ctx, seed: number, n: number, y0: number, y1: number, colours: string[], length: number) {
  const rnd = seeded(seed);
  ctx.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    const x = rnd() * PAINTING_W;
    const y = y0 + rnd() * (y1 - y0);
    ctx.globalAlpha = 0.25 + rnd() * 0.3;
    ctx.strokeStyle = colours[Math.floor(rnd() * colours.length)];
    ctx.lineWidth = 3 + rnd() * 6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + length * (0.5 + rnd()), y + (rnd() - 0.5) * 5);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
}

function polygon(ctx: Ctx, colour: string, points: [number, number][]) {
  ctx.fillStyle = colour;
  ctx.beginPath();
  points.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.closePath();
  ctx.fill();
}

/** Sky, the Rockies on the horizon, the prairie and the river: the same in both pictures. */
function valley(ctx: Ctx, sky: [string, string], skyStrokes: string[]) {
  const g = ctx.createLinearGradient(0, 0, 0, 230);
  g.addColorStop(0, sky[0]);
  g.addColorStop(1, sky[1]);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, PAINTING_W, PAINTING_H);
  strokes(ctx, 5, 90, 10, 190, skyStrokes, 60);
  polygon(ctx, '#7d93b5', [[0, 212], [40, 180], [74, 200], [120, 164], [160, 196], [205, 172], [250, 202], [300, 168], [345, 198], [400, 170], [450, 200], [512, 176], [512, 240], [0, 240]]);
  for (const [x, y] of [[40, 180], [120, 164], [205, 172], [300, 168], [400, 170], [512, 176]] as const) polygon(ctx, '#f2f5fa', [[x, y], [x - 15, y + 13], [x - 3, y + 10], [x + 13, y + 14]]);
  ctx.fillStyle = '#8fae5a';
  ctx.fillRect(0, 226, PAINTING_W, PAINTING_H - 226);
  strokes(ctx, 8, 160, 232, PAINTING_H, ['#7a9c4c', '#a6c06a', '#c2b45c', '#6b8f45'], 34);
  polygon(ctx, '#4f8fc0', [[0, 300], [120, 282], [260, 292], [390, 274], [512, 282], [512, 306], [400, 298], [262, 318], [120, 306], [0, 328]]);
  strokes(ctx, 11, 26, 288, 304, ['#9cc8e4', '#d8ecf6'], 26);
}

/** The valley as the painter sees it: a log fort and a few cabins by the river. */
export function drawPast(): HTMLCanvasElement | null {
  const made = canvas();
  if (!made) return null;
  const [c, ctx] = made;
  valley(ctx, ['#7fb4dc', '#e6eef0'], ['#ffffff', '#a8cfe8', '#dfeaf0']);
  polygon(ctx, '#8a6238', [[190, 264], [190, 240], [312, 240], [312, 264]]);
  ctx.strokeStyle = '#6a4826';
  ctx.lineWidth = 2;
  for (let x = 194; x < 312; x += 7) {
    ctx.beginPath();
    ctx.moveTo(x, 239);
    ctx.lineTo(x, 264);
    ctx.stroke();
  }
  for (const x of [186, 300]) {
    ctx.fillStyle = '#75522d';
    ctx.fillRect(x, 226, 18, 38);
    polygon(ctx, '#4c351d', [[x - 4, 226], [x + 9, 214], [x + 22, 226]]);
  }
  for (const [x, y] of [[90, 250], [130, 262], [360, 252], [410, 262]] as const) {
    ctx.fillStyle = '#9a7345';
    ctx.fillRect(x, y, 24, 13);
    polygon(ctx, '#5b4022', [[x - 3, y], [x + 12, y - 11], [x + 27, y]]);
  }
  return c;
}

/** The same valley today: glass towers, the Calgary Tower, the curved Bow and the Saddledome. */
export function drawToday(): HTMLCanvasElement | null {
  const made = canvas();
  if (!made) return null;
  const [c, ctx] = made;
  valley(ctx, ['#4a6fb4', '#ffc98a'], ['#ffb27a', '#ffd9a4', '#f58f7c', '#7d93cc']);
  const rnd = seeded(21);
  const tower = (x: number, top: number, w: number, colour: string) => {
    ctx.fillStyle = colour;
    ctx.fillRect(x, top, w, 266 - top);
    ctx.fillStyle = 'rgba(255,255,255,0.16)';
    ctx.fillRect(x, top, w * 0.3, 266 - top);
    for (let y = top + 6; y < 258; y += 8)
      for (let wx = x + 4; wx < x + w - 4; wx += 7)
        if (rnd() < 0.5) {
          ctx.fillStyle = '#ffe9a8';
          ctx.fillRect(wx, y, 3, 4);
        }
  };
  tower(96, 186, 30, '#5a6e90');
  tower(130, 150, 28, '#48618a');
  tower(330, 146, 30, '#56688c');
  tower(364, 176, 34, '#6b7a98');
  tower(168, 122, 32, '#3f5a86');
  tower(296, 116, 30, '#3d5580');
  // The Bow: a tall tower with a curved front and its diagonal grid.
  ctx.fillStyle = '#6fa3c8';
  ctx.beginPath();
  ctx.moveTo(206, 266);
  ctx.lineTo(206, 92);
  ctx.quadraticCurveTo(228, 74, 250, 92);
  ctx.lineTo(250, 266);
  ctx.fill();
  ctx.strokeStyle = '#e4f1f8';
  ctx.lineWidth = 2;
  for (let y = 98; y < 250; y += 28) {
    ctx.beginPath();
    ctx.moveTo(206, y + 28);
    ctx.lineTo(228, y);
    ctx.lineTo(250, y + 28);
    ctx.stroke();
  }
  // The Calgary Tower: a slim shaft with its red crown.
  ctx.fillStyle = '#d9d3c8';
  ctx.fillRect(270, 112, 9, 154);
  polygon(ctx, '#c8382e', [[258, 112], [262, 96], [287, 96], [291, 112]]);
  polygon(ctx, '#e9e4da', [[262, 96], [268, 88], [281, 88], [287, 96]]);
  ctx.fillStyle = '#c8382e';
  ctx.fillRect(273, 66, 3, 22);
  // The Saddledome, low by the river.
  ctx.fillStyle = '#b9b3aa';
  ctx.fillRect(412, 246, 78, 20);
  ctx.fillStyle = '#efece4';
  ctx.beginPath();
  ctx.moveTo(406, 232);
  ctx.quadraticCurveTo(451, 258, 496, 232);
  ctx.lineTo(490, 252);
  ctx.lineTo(412, 252);
  ctx.fill();
  strokes(ctx, 31, 24, 268, 282, ['#4f7d3c', '#5f9148'], 20);
  return c;
}
