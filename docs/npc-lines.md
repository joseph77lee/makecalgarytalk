# NPC lines and depiction review (M9)

The lines NPCs say live in `frontend/src/modules/map/npcLines.ts`. Every historical line is checked
here before it ships (requirement.md v2.5 §4a). Lines about a job's own work are everyday flavour,
not historical claims, and avoid specific numbers or names.

## Historical lines and sources

| Line | Source |
|---|---|
| The North-West Mounted Police built this fort in 1875. | Parks Canada / Canadian Register of Historic Places, "Fort Calgary"; The Canadian Encyclopedia, "Calgary" |
| The fort stands where the Bow and the Elbow meet. | Same |
| The Blackfoot name for this place is Mohkínstsis. | City of Calgary, "Calgary's history"; The Canadian Encyclopedia, "Calgary" (Mohkínstsis, "elbow") |
| The fort was first called Fort Brisebois, after the officer who led the troop here. | The Canadian Encyclopedia, "Calgary" (Inspector Éphrem-A. Brisebois, F Troop) |
| Colonel Macleod named it Fort Calgary in 1876, after a place on the Isle of Mull. | The Canadian Encyclopedia, "Calgary"; Parks Canada, "Fort Calgary" |
| The I.G. Baker Company put up the first log buildings. | Parks Canada, "Fort Calgary" (built under contract by I.G. Baker & Co.) |
| Trails run from here south to Fort Macleod and north to Edmonton. | Alberta Online Encyclopedia, "No. 211: MacLeod to Calgary Trail" and the Calgary–Edmonton Trail |
| F Troop came west to build this post. | The Canadian Encyclopedia, "Calgary" |
| Flour, tea and nails came up the trail from Fort Benton. | I.G. Baker & Co. supplied the posts from Fort Benton, Montana (The Canadian Encyclopedia, "I.G. Baker and Company") |
| These logs were cut upriver and floated down to the fort. | Parks Canada, "Fort Calgary" (logs floated down the river) |
| Letters come up the trail from Fort Macleod. | Mail reached Calgary by way of Fort Macleod before the railway (Alberta Online Encyclopedia trail articles) |

### Railway Era (M10)

These lines ship with the Railway Era's people (station master, porter, telegraph operator,
shopkeeper). Only the first is a historical claim (checked 2026-12-28, M15).

| Line | Status |
|---|---|
| The first train reached Calgary in August 1883. | Whyte Museum archives, photograph "First Train into Calgary - August, 1883" (archives.whyte.org, descriptions52023); Calgary Heritage Initiative gives the same month. Sources differ on the day (15, 16 or 28 August), so the line names only the month |
| All aboard — the train leaves on time. | Everyday flavour |
| Mind your trunk, it came all the way from Winnipeg. | Everyday flavour (Winnipeg was the line's eastern hub; no date or number) |
| Bags to the platform, please. | Everyday flavour |
| The wire runs beside the tracks, east and west. | Everyday flavour (the CPR telegraph followed the line) |
| Tap, tap — news from down the line. | Everyday flavour |
| Fresh goods come in by train now. | Everyday flavour |
| Flour, nails and calico, all in stock. | Everyday flavour |

### Answers and scenes (M14I stage D)

`frontend/src/modules/map/npcAnswers.ts` (answers to a tap, lines about each other) and `npcScenes.ts`
(what people say in the small scenes) are everyday flavour: family, work, food, weather, jokes. They
give no dates, numbers or names. Checked one by one:

| Line | Status |
|---|---|
| In my day it all came up the trail by cart. | Before the railway, the store's goods came up the trail from Fort Benton (source of the I.G. Baker line above), and the mail the same way by bullock team (British North America Philatelic Society, Calgary covers, bnaps.org) |
| The mail comes by train now. I take it the rest of the way. | Everyday flavour; it follows from the railway's arrival in 1883 |
| Sawn boards, straight off the train. No more felling. | Everyday flavour: it describes the map's own carpenter |
| Lessons are outdoors while the weather is kind. | Replaces "Lessons start when the bell rings.": the first school opened in 1884 (calgaryheritage.org), so no Fort Era line may mention a school or a bell (a test checks this) |
| Best stew west of Winnipeg. | A joke, not a claim |
| The ferry, the moose and the canoe in the elder's stories | Tall tales, told as such |

### Animals, weather and the railway's day (M14I stage E)

Also everyday flavour, in the same two files. Checked one by one:

| Line | Status |
|---|---|
| Come along, lessons are starting. / You’re a little tall for the front row. | Railway Era only: the first school opened on 6 February 1884 (calgaryheritage.org). The map's log school is our own drawing, not that building |
| Hush a moment, the flag’s coming down. / Flag’s coming down! | Everyday flavour (a fort's evening routine; no claim about time or ceremony) |
| Stand back, please. Here she comes! / All clear. Away she goes! | Everyday flavour |
| A message, for me! All that way down a wire. | Everyday flavour (the CPR telegraph followed the line) |
| They’ve found my hat. In Regina! | A joke; Regina was on the same line |
| Here! It nearly got to the river! | Everyday flavour |
| The canoe and raft people's nine lines (`BOAT_LINES` in `npcLines.ts`) | Everyday flavour and jokes about their own boat; no date, name or figure. Added 2026-12-31, for the operator to read |
| There. Good for another hundred miles. | A way of speaking, not a figure |

Nobody is mocked: playful answers tease the one who taps about tapping, never about who they are.

### Hidden places (M14H)

Rumours (`RUMOURS`) and the lines at the places are playful, not historical claims. They only point
the way. What they rest on:

| Place | Fact used | Source |
|---|---|---|
| Nose Hill boulder | Glaciers left big boulders on Nose Hill; ours is an unnamed one | Nose Hill Communities Association (nhca.ca, ?p=11547); Wikipedia, "Nose Hill Park". No City page found, and the real stone's meaning to Indigenous peoples was not confirmed, so it is not named or shown as that stone |
| Scotsman's Hill painter | The hill is a viewpoint over today's downtown | mycalgary.com (?p=66786) |
| Fish Creek beaver dam | Beavers build dams there and slap their tails | Alberta Parks, Fish Creek "Beaver management"; Friends of Fish Creek, "Beavers" |
| Ground squirrel town | Richardson's ground squirrels live on the prairie here; they hibernate, so in winter only one sleepy one gets up | City of Calgary, wildlife "Animals" |

## Respectful depiction (§4a)

- People of every background and skin tone live at the fort; skin and hair are chosen at random,
  never by job.
- Clothing is plain period work dress by job (the NWMP's red serge and campaign hat is their
  uniform); no costume clichés, no headdresses or "Indian" costumes, no caricatured accents.
- Indigenous people, if shown, appear as everyday community members (any job), never as props,
  enemies or decoration. The Blackfoot place name is said by any NPC, as a fact about the place.
- Children play, elders sit and watch; no one is mocked. NPCs never represent a real resident.
- Lines never push: Talk hints are gentle and rare (one tap in four at most).

Reviewed: 2026-12-12 (Claude Code). To be re-read by the operator before the public launch.
