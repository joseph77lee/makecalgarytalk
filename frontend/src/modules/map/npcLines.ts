/**
 * What NPCs say when tapped (requirement.md v2.5 §4a): local trivia, a seasonal or weather line, or a
 * gentle hint toward Talk. A reviewed list: historical lines are checked against official sources
 * (Parks Canada / Canadian Register of Historic Places "Fort Calgary", The Canadian Encyclopedia
 * "Calgary", Alberta Online Encyclopedia trail articles); see docs/npc-lines.md for the sources and
 * the respectful-depiction review. Lines rotate so repeated taps stay fun.
 */
import type { HiddenPlace, Job } from '../discovery';
import type { MapSeason } from './scene';
import type { MapWeatherState } from './weatherLook';

/** Facts about Fort Calgary and the confluence, said by anyone. */
export const FORT_TRIVIA = [
  'The North-West Mounted Police built this fort in 1875.',
  'The fort stands where the Bow and the Elbow meet.',
  'The Blackfoot name for this place is Mohkínstsis.',
  'The fort was first called Fort Brisebois, after the officer who led the troop here.',
  'Colonel Macleod named it Fort Calgary in 1876, after a place on the Isle of Mull.',
  'The I.G. Baker Company put up the first log buildings.',
  'Trails run from here south to Fort Macleod and north to Edmonton.',
];

/** A line or two per job, about their own work. */
export const JOB_LINES: Record<Job, string[]> = {
  nwmp: ['F Troop came west to build this post.', 'All quiet at the gate today.'],
  blacksmith: ['Every horse on the trail needs shoes.', 'Mind the sparks!'],
  carpenter: ['These logs were cut upriver and floated down to the fort.', 'Another cabin by the end of the week.'],
  trader: ['Flour, tea and nails came up the trail from Fort Benton.', 'Fresh goods when the next cart train arrives.'],
  cook: ['Bannock’s nearly ready.', 'Stew for the whole fort tonight.'],
  laundress: ['The Bow is cold, but the wind dries everything fast.', 'Washing day again!'],
  farmer: ['The soil here is good, if the frost holds off.', 'The oats are coming along.'],
  teacher: ['Lessons are outdoors while the weather is kind.', 'More families every year means more pupils.'],
  doctor: ['Keep warm and drink plenty of water.', 'My bag goes everywhere with me.'],
  mail_rider: ['Letters come up the trail from Fort Macleod.', 'Mail goes out at first light.'],
  fisher: ['The trout are biting in the Bow today.', 'The Elbow runs clear after the spring melt.'],
  kids: ['Tag, you’re it!', 'Race you to the plaza!'],
  elder: ['I remember when there was nothing here but the rivers.', 'Sit a while, the view is fine.'],
  // Railway Era (to verify against official sources before launch, docs/npc-lines.md).
  station_master: ['The first train reached Calgary in August 1883.', 'All aboard — the train leaves on time.'],
  porter: ['Mind your trunk, it came all the way from Winnipeg.', 'Bags to the platform, please.'],
  telegraph_operator: ['The wire runs beside the tracks, east and west.', 'Tap, tap — news from down the line.'],
  shopkeeper: ['Fresh goods come in by train now.', 'Flour, nails and calico, all in stock.'],
};

/** Weather and season lines. */
export function seasonLine(season: MapSeason, weather: MapWeatherState): string {
  if (weather === 'chinook') return 'A chinook! The snow will be gone by supper.';
  if (weather === 'storm') return 'Best get inside before the storm hits.';
  if (weather === 'rain') return 'Good rain for the fields.';
  if (weather === 'snow') return 'Fresh snow — perfect for a snowman.';
  if (weather === 'fog') return 'Can hardly see the river in this fog.';
  return { spring: 'The ice is going out on the Bow.', summer: 'Long days on the prairie.', autumn: 'The poplars are turning gold.', winter: 'Mind the ice on the river.' }[season];
}

/** Gentle hints toward Talk (never pushy). */
export const TALK_HINTS = [
  'The town crier has a new question today.',
  'Neighbours post news on the Fort Calgary board.',
  'Have you written on the board yet? Your neighbours would like to hear from you.',
];

/** Rumours about the hidden places (§16): which way to go, never exactly where. */
export const RUMOURS: Record<HiddenPlace, string> = {
  boulder: 'A bison keeps visiting one big boulder, up on the hill far to the northwest.',
  painter: 'A painter works on the hill just south of here. Says it’s a picture of tomorrow.',
  treehouse: 'Someone built a cabin up a tree, way out in the western woods.',
  beaver_dam: 'The beavers are busy again, on the creek far to the south.',
  squirrel_town: 'They say there’s a whole town out on the eastern prairie. A very small one.',
  outhouse: 'There’s an outhouse in a lonely field up north. I wouldn’t knock.',
};

/** What the people on the water call back when their boat is tapped. */
export const BOAT_LINES: Record<'canoe' | 'raft', readonly string[]> = {
  canoe: ['Ahoy there! Mind the splash.', 'We take turns steering. He thinks.', 'Dry feet so far today.', 'The river does half the work.', 'No, there’s no room for one more.'],
  raft: ['Slow? It’s called enjoying the view.', 'She floats. That’s all I ask of her.', 'No oars, no hurry.', 'Logs, rope and a good deal of hope.'],
};

export interface LineContext {
  season: MapSeason;
  weather: MapWeatherState;
  /** Hidden places this resident has not found yet: only these are hinted at. */
  rumours?: readonly HiddenPlace[];
}

/**
 * The n-th line an NPC of `job` says (n counts that NPC's taps): its own lines and the fort's trivia
 * in turn, a weather/season line every third tap, a Talk hint every fourth and, on the second tap and
 * now and then after it, a rumour about a hidden place (another one from people of another job).
 */
export function npcLine(job: Job, n: number, ctx: LineContext): string {
  if (n % 4 === 3) return TALK_HINTS[Math.floor(n / 4) % TALK_HINTS.length];
  if (n % 3 === 2) return seasonLine(ctx.season, ctx.weather);
  const rumours = ctx.rumours ?? [];
  if (n % 6 === 1 && rumours.length > 0) {
    const who = [...job].reduce((sum, ch) => sum + ch.charCodeAt(0), 0);
    return RUMOURS[rumours[(who + Math.floor(n / 6)) % rumours.length]];
  }
  const own = JOB_LINES[job];
  const pool = [...own, ...FORT_TRIVIA];
  return pool[(n + own.length * Math.floor(n / pool.length)) % pool.length];
}
