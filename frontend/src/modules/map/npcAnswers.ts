/**
 * What a tapped NPC does and says (requirement.md v2.48 §4a "Tap actions", docs/npc-life.md §8):
 * chosen by what they are doing now, then by who they are, then by how often they were tapped in the
 * last half minute. The first answer is always friendly and fits what they are doing; the next ones are
 * their own lines, trivia, weather, rumours and Talk hints, with a playful one in between from the
 * third tap in a row on; and then it starts over. Reviewed lines only
 * (docs/npc-lines.md). Pure.
 */
import type { DayPart } from '../common';
import type { Job } from '../discovery';
import { FORT_TRIVIA, JOB_LINES, RUMOURS, seasonLine, TALK_HINTS, type LineContext } from './npcLines';
import type { SceneKind } from './npcScenes';
import type { NpcSpec, NpcState, Reaction } from './npcSim';

export type Doing =
  | 'greet' | 'build' | 'chop' | 'water' | 'carry' | 'mail' | 'cart' | 'cook' | 'wash' | 'sweep' | 'feed' | 'teach' | 'pupils' | 'fish'
  | 'chat' | 'rest' | 'eat' | 'fire' | 'play' | 'race' | 'home' | 'calling' | 'lantern' | 'guard' | 'log' | 'story' | 'listen' | 'chess'
  | 'station' | 'telegraph' | 'store' | 'goods'
  | 'shovel' | 'puddle' | 'hen' | 'shoe' | 'flag' | 'train' | 'news' | 'hat' | 'snowball' | 'school';

interface Answers {
  /** How they answer first, and for how long their work stops. */
  move: Reaction;
  secs: number;
  lines: readonly string[];
  /** Tapped again and again: playful, never rude. */
  again: readonly { move: Reaction; text: string }[];
}
const a = (move: Reaction, secs: number, lines: string[], ...again: [Reaction, string][]): Answers => ({ move, secs, lines, again: again.map(([m, text]) => ({ move: m, text })) });

export const ANSWERS: Record<Doing, Answers> = {
  greet: a('wave', 1.8, ['Good day to you.', 'Nice to see a friendly face.'], ['laugh', 'You again! Lost your way?'], ['waveoff', 'Go on, I’ll be late!']),
  build: a('look', 1.3, ['Stand back a little, friend.', 'Nearly straight. Nearly.'], ['waveoff', 'I’ll never finish at this rate!'], ['laugh', 'Here, do you want the hammer?']),
  chop: a('look', 1.3, ['Mind the chips!', 'Stand back a little, friend.'], ['waveoff', 'I’ll never finish at this rate!'], ['laugh', 'Here, do you want the axe?']),
  water: a('look', 1.2, ['Can’t wave, hands full!', 'Every drop from the Bow.'], ['look', 'Now look, I’ve spilled some.']),
  carry: a('look', 1.2, ['Can’t wave, hands full!', 'Coming through!'], ['look', 'You could take the other end, you know.']),
  mail: a('wave', 1.3, ['Letters! Let me see who’s lucky today.'], ['waveoff', 'No, I don’t read them first. Well, postcards.']),
  cart: a('look', 1.2, ['Water’s here! Bring your buckets.'], ['look', 'If I stop on the hill, we all get wet.']),
  cook: a('wave', 1.3, ['Dinner’s at noon. Don’t be late.', 'No tasting!'], ['waveoff', 'Out of my kitchen! Well, out of my fire.'], ['laugh', 'All right, one spoonful.']),
  wash: a('wipe', 1.4, ['If the wind holds, it’ll be dry by supper.'], ['waveoff', 'Careful, or I’ll wash that shirt too.']),
  sweep: a('look', 1.3, ['Mind your boots, I’ve just done that bit.'], ['waveoff', 'The dust comes back quicker than you do!']),
  feed: a('look', 1.3, ['Hungry lot this morning, every day.'], ['laugh', 'You want some too?']),
  teach: a('shush', 1.5, ['Shh, they’re listening for once.'], ['shush', 'Shall I give you homework as well?']),
  // At the board, with nobody in front of it.
  pupils: a('look', 1.4, ['Have you seen my pupils? They were here a minute ago.'], ['waveoff', 'You could sit in. There’s plenty of room.']),
  fish: a('shush', 1.5, ['Quiet, he’s nearly on the hook.'], ['laugh', 'There he goes. That was supper.'], ['waveoff', 'The fish and I were doing fine.']),
  chat: a('wave', 1.6, ['Oh! We were just talking about the weather.'], ['laugh', 'Now I’ve lost my place in the story.']),
  rest: a('pat', 2.2, ['Sit a while, there’s room.'], ['laugh', 'At my age, sitting is the work.'], ['waveoff', 'Shh. I’m resting my eyes.']),
  eat: a('wave', 1.5, ['Pull up a log, there’s plenty.', 'Mm. Can’t talk, eating.'], ['waveoff', 'No, this bowl is mine.']),
  fire: a('beckon', 1.8, ['Come and get warm.', 'Best part of the day, this.'], ['laugh', 'Any closer and you’ll be stew.']),
  play: a('jump', 0.9, ['Can’t catch me!', 'You’re it!'], ['jump', 'Too slow!'], ['laugh', 'Ha! Tag somebody your own size!']),
  race: a('wave', 1, ['Watch me, I’m the fastest!'], ['laugh', 'No fair, you made me look!']),
  home: a('wave', 1.4, ['Supper’s ready, bye!'], ['wave', 'I can’t stop, I’ll be late!']),
  calling: a('wave', 1.3, ['Supper’s on. Have you seen the children?'], ['laugh', 'I call, they hear supper. Works every time.']),
  lantern: a('lift', 1.8, ['All’s quiet. Good night.'], ['lift', 'Still up? So am I.'], ['laugh', 'I nearly challenged you for the password.']),
  guard: a('tip', 1.6, ['Good day. All’s well at the gate.'], ['look', 'I’m meant to stand still, you know.'], ['laugh', 'Halt! Who taps there?']),
  log: a('look', 1, ['Can’t stop, mind your toes!'], ['look', 'One of us is going to sneeze.']),
  story: a('shush', 1.6, ['Hush, this is the good part.'], ['laugh', 'Now where was I? Ah yes, the moose.']),
  listen: a('shush', 1.5, ['Hush, this is the good part.'], ['laugh', 'I’ve heard it six times. It gets better.']),
  chess: a('wave', 1.5, ['Three moves ahead. Maybe two.'], ['shush', 'Don’t tell me. I saw it.']),
  station: a('glance', 1.8, ['On time. Well, nearly.'], ['glance', 'I have a watch to look at, you know.'], ['laugh', 'No, you may not blow the whistle.']),
  telegraph: a('look', 1.3, ['News from down the line!'], ['shush', 'Dot, dash… now I’ve lost count.']),
  store: a('wave', 1.6, ['Come in, have a look round.', 'Fresh goods when the train’s been.'], ['laugh', 'Just looking, are you? Again?']),
  shovel: a('look', 1.3, ['Nearly through to the gate. Nearly.'], ['waveoff', 'It fell faster than I can shovel!'], ['laugh', 'There’s another shovel, you know.']),
  puddle: a('jump', 0.9, ['Splash! That was the deep one!'], ['laugh', 'You’re standing in the best bit!']),
  hen: a('look', 1, ['Did you see where she went?'], ['laugh', 'She’s faster than she looks!']),
  shoe: a('look', 1.2, ['Mind her back end, friend.'], ['look', 'She’s patient. I’m not.']),
  flag: a('look', 1, ['Hush a moment, the flag’s coming down.'], ['look', 'In a moment, friend.']),
  train: a('wave', 1.4, ['Here she comes! Stand back!'], ['laugh', 'I’m only here to look. Honest.']),
  news: a('wave', 1.3, ['A message, for me! All that way down a wire.'], ['laugh', 'No, you can’t read it. Well, all right.']),
  hat: a('look', 1, ['Did you see where that hat went?'], ['laugh', 'That wind has a whole shop of hats by now.']),
  snowball: a('laugh', 1.1, ['Duck!', 'You’re on my side, all right?'], ['laugh', 'That one was meant for somebody else!']),
  school: a('beckon', 1.5, ['Come along, lessons are starting.'], ['shush', 'You’re a little tall for the front row.']),
  goods: a('look', 1.3, ['That one’s heavier than it looks.'], ['waveoff', 'If you’re not lifting, you’re standing on it.']),
};

const MORNING = ['Morning! You’re up early.', 'Morning! Fine day for it.'];
const EVENING = ['Good evening. Mind your step.', 'Evening! Going to the fire?'];

/** About each other: who belongs with whom (only the fort's own people, by era and home). */
const ABOUT: Record<string, readonly string[]> = {
  'kids:carpenter': ['Pa cut that whole pile. I stacked it.'],
  'kids:farmer': ['Ma’s the teacher. I can’t get away with anything.'],
  'kids:station': ['Pa’s the station master. I know when every train comes!'],
  'laundress:carpenter': ['My husband brings in more sawdust than wood.'],
  'carpenter:carpenter': ['My wife says I bring half the woodpile home in my hair.'],
  'blacksmith:blacksmith': ['That’s my father on the bench. He’s told you the story already, hasn’t he?'],
  'elder:blacksmith': ['My boy’s the blacksmith. I taught him which end is hot.'],
  'farmer:farmer': ['My wife teaches them to read. I teach them to weed.'],
  'teacher:farmer': ['My husband grows the oats. I grow the spellers.'],
  'cook:store': ['The trader says that flour is fresh. We’ll see.'],
  'mail_rider:bunkhouse': ['If the smith’s happy with her shoes, I’m off.'],
  'doctor:bunkhouse': ['I share a cabin with the fisherman. You get used to it.'],
};
const ABOUT_RAILWAY: Record<string, readonly string[]> = {
  'porter:farmer': ['I used to play tag right here.', 'Ma still checks my spelling on the trunk labels.'],
  'telegraph_operator:carpenter': ['Pa builds houses. I build sentences.'],
  'shopkeeper:store': ['The old trader taught me where everything goes.'],
  'cook:store': ['The flour comes by train now. I still sniff it first.'],
};
/** People whose life the railway changed say so, instead of their Fort Era lines. */
const RAILWAY_OWN: Partial<Record<Job, readonly string[]>> = {
  trader: ['In my day it all came up the trail by cart.', 'The young one runs the store now. I only give advice.'],
  fisher: ['I don’t work now. I only fish.', 'The trout don’t care about trains.'],
  teacher: ['The children can spell “locomotive” now. Nothing else, mind you.', 'More families every year means more pupils.'],
  kids: ['Did you hear the whistle? Come on!', 'Tag, you’re it!'],
  mail_rider: ['The mail comes by train now. I take it the rest of the way.'],
  carpenter: ['Sawn boards, straight off the train. No more felling.'],
};

type Who = Pick<NpcSpec, 'job' | 'era' | 'house' | 'look' | 'community'>;
/** This person's own lines: about their family first, then about their work. */
export function ownLines(who: Who): readonly string[] {
  if (who.community !== null) return JOB_LINES[who.job];
  const key = `${who.job}:${who.house}`;
  const about = who.look ? ((who.era === 'railway' ? ABOUT_RAILWAY[key] : undefined) ?? ABOUT[key]) : undefined;
  const work = (who.era === 'railway' ? RAILWAY_OWN[who.job] : undefined) ?? JOB_LINES[who.job];
  return [...(about ?? []), ...work];
}

/** What someone is doing, as they would say it themselves. */
export function doingOf(spec: NpcSpec, s: NpcState, now: { night: boolean; scene: SceneKind | null; chatting: boolean; pupils?: boolean }): Doing {
  const kid = spec.age === 'kid';
  switch (now.scene) {
    case 'call':
      return kid ? (s.mode === 'play' ? 'play' : 'home') : 'calling';
    case 'race':
      return 'race';
    case 'log':
      return 'log';
    case 'chess':
      return 'chess';
    case 'story':
    case 'tale':
      return s.cue?.act === 'tell' || s.cue?.act === 'beckon' ? 'story' : kid && s.mode === 'play' ? 'play' : 'listen';
    case 'talk':
      return 'chat';
    case 'hen':
    case 'flag':
    case 'snowball':
    case 'shoe':
    case 'hat':
      return now.scene;
    case 'train':
      return spec.job === 'station_master' ? 'station' : spec.job === 'porter' ? 'goods' : 'train';
    case 'wire':
      return spec.job === 'telegraph_operator' ? 'telegraph' : 'news';
    default:
  }
  if (s.load === 'water') return 'water';
  if (s.load === 'mailbag' || s.load === 'letter') return 'mail';
  if (s.load === 'cart') return 'cart';
  if (s.load) return 'carry';
  if (now.night && spec.lantern) return 'lantern';
  if (s.mode === 'play') return 'play';
  if (now.chatting) return 'chat';
  if (s.mode === 'walk') return kid && s.want?.act === 'indoors' ? 'home' : 'greet';
  const act = s.goal?.act;
  if (act === 'eat') return 'eat';
  if (act === 'sit') return s.goal?.face ? 'fire' : 'rest';
  if (act === 'fish') return 'fish';
  switch (spec.job) {
    case 'station_master':
      if (act === 'stand') return 'station';
      break;
    case 'telegraph_operator':
      if (act === 'tap') return 'telegraph';
      break;
    case 'porter':
      if (act === 'stack') return 'goods';
      break;
    case 'shopkeeper':
      if (act === 'stand' || act === 'stack') return 'store';
      break;
    case 'nwmp':
      if (act === 'stand') return 'guard';
      break;
    case 'teacher':
      if (act === 'stand' && spec.era === 'railway') return 'school';
      break;
    default:
  }
  switch (act) {
    case 'hammer':
      return 'build';
    case 'chop':
      return 'chop';
    case 'stir':
      return 'cook';
    case 'wash':
    case 'hang':
      return 'wash';
    case 'sweep':
      return 'sweep';
    case 'shovel':
      return 'shovel';
    case 'splash':
      return 'puddle';
    case 'feed':
      return 'feed';
    case 'fill':
      return 'water';
    case 'teach':
      return now.pupils === false ? 'pupils' : 'teach';
    case 'idle':
      return s.goal?.face && !kid && spec.community === null ? (spec.job === 'cook' ? 'cook' : 'fire') : 'greet';
    default:
      return 'greet';
  }
}

/** The turn of lines after the first answer: a Talk hint every fourth, the rest shared out. */
export const TURN = ['own', 'rumour', 'hint', 'trivia', 'season', 'own', 'hint', 'trivia'] as const;
function lineInTurn(who: Who, n: number, ctx: LineContext): string {
  const round = Math.floor(n / TURN.length);
  const of = <T,>(list: readonly T[], k: number): T => list[k % list.length];
  const second = n % TURN.length > 4 ? 1 : 0;
  const own = ownLines(who);
  switch (TURN[n % TURN.length]) {
    case 'own':
      return of(own, round * 2 + second);
    case 'rumour': {
      const rumours = ctx.rumours ?? [];
      // Another one from people of another job.
      return rumours.length ? RUMOURS[of(rumours, [...who.job].reduce((sum, ch) => sum + ch.charCodeAt(0), 0) + round)] : seasonLine(ctx.season, ctx.weather);
    }
    case 'hint':
      return of(TALK_HINTS, round * 2 + second);
    case 'season':
      return seasonLine(ctx.season, ctx.weather);
    case 'trivia':
      return of(FORT_TRIVIA, who.job.length + round * 2 + second);
  }
}

/** How often someone was tapped lately, and how far they are through their lines. */
export interface Taps {
  /** Place in the turn of own lines, trivia, weather, rumours and hints. */
  n: number;
  /** Taps in a row, each within AGAIN seconds of the last. */
  row: number;
  /** First answers given so far (so they differ). */
  firsts: number;
  last: number;
}
/** People begin at different places (`id`), so a walk from one to the next brings a mix. */
export const newTaps = (id = 0): Taps => ({ n: id % TURN.length, row: 0, firsts: 0, last: -Infinity });
/** Seconds after which a tap counts as a new visit. */
export const AGAIN = 30;

export interface Answer {
  text: string;
  move: Reaction;
  secs: number;
  emote: string;
  kind: 'first' | 'line' | 'playful';
}
const EMOTE: Partial<Record<Reaction, string>> = { laugh: '♪', jump: '♪', wave: '♥', beckon: '♥', pat: '♥', tip: '♥' };

/** The answer to a tap at `now` seconds (mutates `taps`). */
export function answer(who: Who, doing: Doing, taps: Taps, now: number, ctx: LineContext & { part: DayPart }): Answer {
  taps.row = now - taps.last > AGAIN ? 1 : taps.row + 1;
  taps.last = now;
  const set = ANSWERS[doing];
  // First, line, playful, line, playful... and after the last playful one it starts over.
  if (taps.row > 1 + set.again.length * 2) taps.row = 1;
  const say = (text: string, move: Reaction, secs: number, kind: Answer['kind']): Answer => ({ text, move, secs, emote: EMOTE[move] ?? '!', kind });
  if (taps.row === 1) {
    const lines = doing !== 'greet' ? set.lines : ctx.part === 'dawn' || ctx.part === 'morning' ? MORNING : ctx.part === 'dusk' || ctx.part === 'evening' || ctx.part === 'night' ? EVENING : set.lines;
    return say(lines[taps.firsts++ % lines.length], set.move, set.secs, 'first');
  }
  if (taps.row % 2 === 0) return say(lineInTurn(who, taps.n++, ctx), set.move, set.secs, 'line');
  const k = set.again[(taps.row - 3) / 2];
  return say(k.text, k.move, Math.max(1.4, set.secs), 'playful');
}
