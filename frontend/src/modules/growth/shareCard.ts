/**
 * The era share card (requirement §14): a 1200×630 image "Calgary: N residents until <next era>"
 * with my invite link, drawn on a canvas in the site's colours (no photos, no faces). Pure layout
 * text is tested; drawing needs a browser canvas.
 */
export interface CardText {
  headline: string;
  sub: string;
  link: string;
}

/** The words on the card. */
export function cardText(a: { residents: number; nextName: string | null; left: number | null; communityName: string | null; link: string }): CardText {
  const headline =
    a.nextName && a.left !== null && a.left > 0
      ? `Calgary: ${a.left} resident${a.left === 1 ? '' : 's'} until ${a.nextName}`
      : `Calgary: ${a.residents} residents and growing`;
  const sub = a.communityName ? `Join me in ${a.communityName} on MakeCalgaryTalk` : 'Join your neighbours on MakeCalgaryTalk';
  return { headline, sub, link: a.link.replace(/^https?:\/\//, '') };
}

/** Wraps text to fit a width (canvas measure). */
function wrap(ctx: CanvasRenderingContext2D, text: string, width: number): string[] {
  const words = text.split(' ');
  const lines: string[] = [];
  let line = '';
  for (const w of words) {
    const next = line ? `${line} ${w}` : w;
    if (ctx.measureText(next).width > width && line) {
      lines.push(line);
      line = w;
    } else line = next;
  }
  if (line) lines.push(line);
  return lines;
}

/** Draws the card and returns it as a PNG blob. */
export async function drawCard(t: CardText): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 630;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas is not available.');
  // Prairie sky to grass, a low-poly sun and a fort silhouette.
  const sky = ctx.createLinearGradient(0, 0, 0, 630);
  sky.addColorStop(0, '#6fb3e6');
  sky.addColorStop(0.62, '#d8ecf7');
  sky.addColorStop(0.62, '#8cbf5f');
  sky.addColorStop(1, '#6a9e48');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, 1200, 630);
  ctx.fillStyle = '#7a4f2e';
  for (let i = 0; i < 26; i++) {
    const x = 760 + i * 14;
    ctx.beginPath();
    ctx.moveTo(x, 392);
    ctx.lineTo(x + 6, 352);
    ctx.lineTo(x + 12, 392);
    ctx.fill();
  }
  ctx.fillRect(760, 380, 364, 40);
  ctx.fillStyle = '#c23b2c';
  ctx.fillRect(940, 300, 4, 60);
  ctx.fillRect(944, 300, 34, 22);
  // Panel with the words.
  ctx.fillStyle = 'rgba(255,253,248,0.92)';
  ctx.beginPath();
  ctx.roundRect(60, 70, 700, 470, 28);
  ctx.fill();
  ctx.fillStyle = '#c23b2c';
  ctx.font = '700 34px "Outfit Variable", system-ui, sans-serif';
  ctx.fillText('MakeCalgaryTalk', 100, 135);
  ctx.fillStyle = '#1d1d1f';
  ctx.font = '700 58px "Outfit Variable", system-ui, sans-serif';
  wrap(ctx, t.headline, 620).slice(0, 3).forEach((l, i) => ctx.fillText(l, 100, 225 + i * 68));
  ctx.fillStyle = '#4a4a4f';
  ctx.font = '500 30px "Outfit Variable", system-ui, sans-serif';
  wrap(ctx, t.sub, 620).slice(0, 2).forEach((l, i) => ctx.fillText(l, 100, 440 + i * 38));
  ctx.fillStyle = '#c23b2c';
  ctx.font = '600 26px "Outfit Variable", system-ui, sans-serif';
  ctx.fillText(t.link, 100, 510);
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('Could not make the image.'))), 'image/png'));
}
