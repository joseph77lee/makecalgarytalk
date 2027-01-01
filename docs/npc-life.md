# NPC life tables (M14I Living Village)

How the fort's people live, per era (requirement.md v2.48 §4a). **Status: reviewed by the operator
(2026-12-31).** In the game: the day, homes and routines (§2, §3, §6: `npcLife.ts`) and the work chains (§5:
`npcWork.ts`). Still to come: scenes and lines (§7, §8), animals and the train's day.

Every new era needs its own version of the tables in §3–§8 before it counts as finished.

## 1. What the sources say

"Read" = the page itself was read. "Search" = only a search summary was seen; read the page before a
line states it as a fact.

| Fact | Used for | Source | Checked |
|---|---|---|---|
| A typical 1875 day at Fort Calgary ran on bugle calls: up at 6:00 (4:45–6:00 by season), horses fed 6:45 and watered 7:00, breakfast 7:30, work parties 8:35, dinner at noon as the main meal, work again 1:00, horses 3:10, light meal 4:00, flag lowered 4:45, evening off, in bed by 10:00 | The shape of the whole day; evening life ending at 10 p.m. | Galt Museum, "Daily Life and Routine at the Posts" (nwmp.galtmuseum.com) | Read |
| Work parties built, repaired, gardened, cut hay, chopped firewood and **hauled water** | Water, wood | Same | Read |
| The men pooled money to hire a cook and paid local women to do their washing | Cook, laundress | Same | Read |
| The blacksmith shod horses, often looked after their health, and mended wagons; Fort Calgary had a smithy | Blacksmith, mail rider's horse | Same | Read |
| NWMP doctors also treated settlers; after sick call they read, rode or played chess | Doctor | Same | Read |
| Fort: pine-log stockade, stables for 50 horses, stone fireplaces | Horses, smoke | Galt Museum, "Fort Calgary" | Read |
| Before the railway, mail came by Fort Benton and by bullock team to Fort Macleod; Calgary's first post office opened 1 October 1883 | Mail in both eras | British North America Philatelic Society, Calgary covers (bnaps.org) | Read |
| After 1884, river water was used for washing, and households without a well could have drinking water delivered at 25¢ a barrel | Buckets → water cart | City of Calgary Archives, "Clean and Cool Running Water" | Read |
| The first school opened 6 February **1884** in a small log cabin, about 17 pupils | Lessons vs school | Calgary Heritage Initiative (calgaryheritage.org, ?p=4120) | Read |
| Passenger trains came to Calgary three times a week in 1884 | The train's day | Manitoba Historical Society, Brandon railways | Read |
| People gathered to greet the first transcontinental train (July 1886) | Meeting the train | Calgary railway history (okthepk.ca) | Search |
| The Eau Claire company came in 1886 and drove logs down the Bow in 1887 | Sawn lumber, log drives | Alberta Heritage (abheritage.ca) | Search |
| Prairie children fed chickens, picked eggs, chopped wood and did chores from a young age | Children's chores | ND Studies; description of Rollings-Magnusson, "Heavy Burdens on Small Shoulders" | Read |
| Marbles and group chasing games were common pioneer children's games | Play | Illinois DNR, pioneer games (American) | Search |

**Where we simplify**
- In 1875 the fort was mostly young policemen. Families, a teacher and several trades at once are our
  composition, standing for the whole Fort Era (1875–1882). No line may claim a real family.
- **There was no school in the Fort Era.** The teacher gives lessons outdoors; the school comes with
  the Railway Era. No Fort Era line says "school".
- Our train runs every couple of minutes, the real one a few times a week. Lines never give a timetable.
- Nobody is named after, or modelled on, a real person.

## 2. Rules of the day

Times come from the server's instants (sunrise, sunset, next midnight); the client only compares them.

| Part | Starts | Why |
|---|---|---|
| Dawn | 45 min before sunrise, never before 5:30 | Summer nights are short |
| Morning | 15 min after sunrise, never before 6:30 | |
| Midday | 11:30 | Dinner at noon |
| Afternoon | 13:00 | |
| Dusk | 30 min before sunset, never after 18:30; lasts an hour | Children are not out until 10 p.m. in June |
| Evening | after dusk | |
| Night | 22:00 until dawn | Last Post |

Calgary example for 31 December (UTC-6 all year): sunrise about 9:39, sunset about 17:38 → dawn 8:54,
morning 9:54, dusk 17:08, evening 18:08–22:00.

- **Seeded by the Calgary day:** order of tasks, who meets whom, the evening's storyteller, one or two
  small events. Same broad day for every visitor; exact positions differ.
- **Opening the map mid-day** puts everyone where that time finds them, with the traces already there.
- **A scene within two minutes:** if none has started near the view for 90 s, the next fitting one starts.

## 3. Households and homes

Five cabins that belong to the NPCs (`CABINS`), never a resident's house: three between the fort and
the Bow, two east of the fort. Checked against every lot, lane, road, trail and rail any community can
have, and walkable from every door without wading.

| Home | Fort Era | Railway Era (about ten years on) |
|---|---|---|
| Carpenter's cabin | Carpenter, laundress, their child | Carpenter, laundress; the child is grown: **telegraph operator** |
| Farmer's cabin | Farmer, teacher, two children | Farmer, teacher; the elder child is the **porter**, the younger still a child |
| Smith's cabin | Blacksmith, his father (elder) | Same |
| Store cabin | Trader, cook | Cook, the **shopkeeper** who took over the store; the old trader, retired |
| Bunkhouse | Doctor, mail rider, fisher | Doctor, mail rider; the old fisher, retired |
| The fort | Two NWMP officers | Same |
| The station | — | **Station master** and two children |

16 people in the Fort Era, 20 in the Railway Era (cap about 30 on phones). People added as the
settlement grows join these homes as relatives and lodgers.

**Characters** (they pick the tone of a reaction): carpenter busy · laundress warm · farmer easy-going ·
teacher exact · blacksmith gruff, kind underneath · elder storyteller · trader chatty · cook cheerful and
bossy · doctor quiet · mail rider always in a hurry · fisher whispering joker · officers steady ·
station master proud of the clock · porter cheeky · telegraph operator first with the news ·
shopkeeper eager.

## 4. What happens to each job

| Job | In the Railway Era | How |
|---|---|---|
| NWMP officer | Stays | Patrols the platform as well as the gate |
| Blacksmith | Stays | More wagons and ploughs, still horses |
| Carpenter | **Changes** | Logs and cabins → sawn boards from the train, shops and frame houses |
| Trader | **Retires** | The shopkeeper takes over; met now and then, telling how goods once came by cart |
| Cook | **Changes** | One pot for the fort → a dinner table for travellers |
| Laundress | Stays | Water comes by cart instead of bucket |
| Farmer | **Changes** | Feeds the settlement → also sends sacks out by train |
| Schoolteacher | **Changes** | Lessons outdoors → rings the bell at a log school |
| Doctor | Stays | Calls on more homes |
| Mail rider | **Changes** | The long trail → meets the train, post office, then ranches |
| Fisher | **Retires** | Met now and then by the river |
| Children | Stay, new ones | Tag → racing to the train |
| Elder | Stays | Bench by the plaza → bench in sight of the station |

A retired person still counts for their old job in the journal. They come out on some days each week
(by the Calgary day), so the Fort Era list can always be finished.

## 5. Work that connects

| Chain | Fort Era | Railway Era | What stays to see |
|---|---|---|---|
| Wood | Carpenter and an officer cut at the woodlot → carry → carpenter splits → child stacks → evening fire | Porter unloads boards → carpenter builds; firewood as before | Woodpile grows by day, shrinks by the evening fire |
| Water | Cook, laundress and the older child carry buckets from the Bow → kettle, wash tub, horse trough | Water cart with barrels goes door to door | Full buckets by the doors; washing on the line by afternoon |
| Food | Farmer's basket and the fisher's catch → cook → everyone eats at noon | Sacks to the station; store goods → cook | Smoke from the cook fire, bowls on the table |
| Mail | Rider comes up the trail → smith checks the horse → letters handed out | Train → mail rider → post office → doors | Saddled horse at the smithy |
| News | The elder tells it at the fire | The telegraph operator runs out with a message | — |

As built: the second officer pulls the water cart; the child stacks wood but does not carry water yet; the
saddled horse at the smithy and the telegraph message come in later stages.

An item is carried by one person and given to another: no item appears in a second pair of hands
without the first letting go.

## 6. The day, person by person

### Fort Era

| Who | Dawn | Morning | Midday | Afternoon | Dusk | Evening |
|---|---|---|---|---|---|---|
| Officers | Feed and water the horses | One at the gate, one chops or hauls | Dinner | Ride out or drill | Lower the flag | One on lantern rounds, one at the fire |
| Cook | Lights the fire, fetches water | Cooks | Serves | Washes up, buys from the trader | Light supper | At the fire |
| Carpenter | Sharpens the axe | Cuts at the woodlot, carries back | Dinner | Splits and builds | Calls the child, goes home | Home, or whittles at the fire |
| Laundress | Fetches water | Washes | Dinner | Hangs out, later takes in | **Calls the child from the door** | Home, some nights at the fire |
| Farmer | Feeds the hens | In the field | Dinner | Field, brings a basket to the cook | Shuts the hens in | Home |
| Teacher | Sweeps the step | Lessons outdoors | Dinner with the children | Reads, visits homes | **Calls the children** | Home |
| Children | Collect eggs | Lessons, then stack wood | Dinner | Race, tag, marbles, follow the dog | Run home when called | Indoors |
| Blacksmith | Lights the forge | Hammers | Dinner | Shoes a horse, mends a wheel | Sweeps out | At the fire |
| Elder | — | Bench, watches | Dinner | Bench, a word with passers-by | Slow walk to the fire | **Tells a story** |
| Trader | Sweeps | Sorts goods | Dinner | Loads and unloads a cart | Shuts up | Fire, talks most |
| Doctor | — | Sick call at the fort | Dinner | House calls with the bag | Reads on the step | Chess with an officer |
| Mail rider | Saddles | Away on the trail | Away | Comes in, smith, letters | Stables the horse | Bunkhouse or fire |
| Fisher | By the river | By the river | Brings the catch | Mends the line | Home | Fire |

Night: one officer with a lantern; the doctor is called out on some nights.

### Railway Era (only what changes)

| Who | What is different |
|---|---|
| Station master | Dawn: opens the station. Steps out with his watch before each train, waves it off. Evening: lights the lamp |
| Porter | Waits for the train, unloads, takes trunks to the store and boards to the carpenter |
| Telegraph operator | At the key; runs a message to someone when one comes |
| Shopkeeper | Sweeps, fills the shelves after a train, serves people doing errands |
| Mail rider | Takes the mail off the train to the post office, then rides out to the ranches |
| Teacher, children | Bell, lessons at the log school; after lessons the children race to see the train |
| Carpenter | Morning at a building site with boards, no woodlot |
| Water | The cart makes its round in the morning |
| Evening | People gather by the station and the store, in lamplight; the fire is smaller |

The staff meet every train. Of the others, at most three go to look each time, a different few, so the
platform is not mobbed every two minutes.

### Animals

| Kind | Day | Dusk and night |
|---|---|---|
| Horses | Watered at dawn, graze in the paddock | Led to the stable |
| Hens | Let out and fed, peck in the yard; now and then one gets away and a child chases it | Into the coop |
| Dogs | One follows the children, one its owner | Lie by the fire |
| Deer | Keep to the woods | Come closer when it is quiet |
| Bison | Far out on the prairie | Lie down |
| Birds | Over the river | Gone at night |

### Weather

| | Work | Children | Evening |
|---|---|---|---|
| Rain | Indoor jobs; washing taken in; buckets put out | Under the eaves, puddles | Porches, no fire |
| Snow | Shovel paths, more wood | Snowman, snowballs | Fire, close together |
| Chinook | Coats off, washing out again | Chase hats | Longer at the fire |
| Storm | Everyone indoors, animals in | Called home at once | Lit windows only |

Built in stage E (`map/lifeSim.ts`, `map/npcLife.ts`). What differs from the tables above:

- **Horses** walk to the stable and back by themselves, one after the other; nobody leads them.
- **At night and in a storm** the birds are gone and the bison lie down. In a storm the horses, hens and
  dogs are under a roof and the deer stay close to the woods.
- **Canoes and the raft** have people in them (two paddle a canoe, one poles the raft); they call back when
  tapped. They are off the river in the evening and at night, in a storm and while it is frozen.
- **Porter** carries one trunk at a time to the store; there is no baggage cart.
- **Trains** are met from morning until evening. At night they pass without a crowd.
- **School:** in the Railway Era the lessons are inside the log school, so the outdoor board is gone.
- **Rain:** chopping, washing, cooking and teaching move indoors; the rest goes on under umbrellas. The
  children go between the eaves and a puddle.

## 7. Small scenes

Each has a start, a middle and an end, and uses two or more people. Built in stage D
(`map/npcScenes.ts`): 1, 2, 4, 5, 9, 10 and a log carried by two for 6, plus two more: a neighbour
drops by, and the elder calls the children to the bench. 3, 7, 8, 11 and 12 come with the animals and
the railway in stage E. What differs from the list:

- **1:** the parent comes to the corner of the fort and calls from there, because the cabins are behind
  the fort and the call would not be seen. Children stay out at dusk until they are called; each home's
  are called in turn. Nobody calls the newcomers' children: they go in by themselves.
- **2:** across the green and back to the start; there is no single big tree to run to.
- **5:** at noon the cook calls the officer still at the gate; the others are already eating.
- **6:** the carpenter and an officer take one log from the woodlot to the woodpile (Fort Era).
- **Scenes speak:** one or two short lines show as a speech bubble when they are well inside the
  picture. An answer to a tap always comes first.
- **How often:** 18 to 50 seconds after the last one near the view; others go on out of view. None at
  night or in a storm; in rain only the call home and a word between two people.

Built in stage E: 3, 7, 8, 11 and 12, plus two with the weather: a hat blown off in a chinook that a
child runs after (only people whose model wears a brimmed hat lose one), and a snowball fight.
What differs from the list:

- **3:** the farmer carries the hen home in both arms.
- **7:** the smith looks at the shoe and hammers; the hoof itself is not lifted (the horse model has no
  such pose).
- **8:** once an evening; the flag slides down in about six seconds and is up again in the morning.
- **11:** the staff stand on the platform with at most three others, a different few each time. The
  platform is on the plaza's side of the rails; the station house moved back, off the track.
- **In rain** the flag, the train and the telegraph message go on too.

1. Parent calls from the door; children stop, run home, one turns to wave.
2. Foot race: line up, run to the big tree and back, winner jumps.
3. Hen on the loose: a child chases it, the dog joins in, the farmer picks it up.
4. Two people with full buckets stop to talk and set them down.
5. Cook calls dinner; people put their tools down and come.
6. Someone carrying too much; a passer-by takes one end.
7. Smith lifts a hoof while the mail rider holds the horse.
8. The flag comes down; people nearby stop for a moment.
9. The elder tells a story; listeners lean in, then laugh.
10. Chess: the doctor moves, the officer scratches his head.
11. *Railway:* whistle; children run, the porter pulls up his cart.
12. *Railway:* a message arrives; the operator runs to find its owner.

## 8. Reactions and lines

Built in stage D (`map/npcAnswers.ts`), with more lines for what the table below leaves out (sweeping,
eating, guard duty, the scenes). Two changes from the draft:

- From the third tap on, playful answers take turns with trivia, weather, rumours and Talk hints.
  Playful ones alone would have pushed the hints out. A hint is still every fourth of those lines, but
  the first and the playful answers come on top, so a visitor meets hints less often than before.
- The teacher's Railway line names no roof or bell: we have no source for the bell.


Choice: what they are doing → character → how many taps in the last 30 s.
**The first answer is always friendly.** Work is interrupted for about a second. Each tap past the
second within 30 s brings a playful answer; then it starts over. Trivia, rumours, weather and Talk
hints keep their present share. All lines below are everyday flavour unless marked †, which needs its
source in `docs/npc-lines.md` before it ships.

| Doing | Movement | Lines |
|---|---|---|
| Morning greeting | Wave or tip the hat | "Morning! You're up early." · "Good day to you." |
| Chopping, hammering | Looks up, back to work | "Mind the chips!" · "Stand back a little, friend." |
| — tapped again | Waves a hand, turns back | "I'll never finish at this rate!" · "Here, do you want the axe?" |
| Carrying water | Nods, hands full | "Can't wave, hands full!" · "Every drop from the Bow." |
| — tapped again | Looks at the bucket | "Now look, I've spilled some." |
| Cooking | Waves the spoon | "Dinner's at noon. Don't be late." · "No tasting!" |
| Washing | Wipes hands | "If the wind holds, it'll be dry by supper." |
| Teaching | Finger to the lips | "Shh, they're listening for once." |
| Fishing | Finger to the lips | "Quiet, he's nearly on the hook." |
| — tapped again | Shakes head, laughs | "There he goes. That was supper." |
| Two talking | Both turn | "Oh! We were just talking about the weather." |
| Resting | Stays seated, pats the bench | "Sit a while, there's room." |
| Playing | Jumps, runs off | "Can't catch me!" · "You're it!" |
| Running home | Waves on the run | "Ma's calling, bye!" |
| Calling the children | Hand to the mouth | "Supper! Have you seen my two?" |
| At the fire | Beckons | "Come and get warm." · "Hush, this is the good part." |
| Lantern round | Lifts the lantern | "All's quiet. Good night." |

**About each other** (shows who belongs with whom)
- Carpenter's child: "Pa cut that whole pile. I stacked it."
- Laundress: "My husband brings in more sawdust than wood."
- Blacksmith: "That's my father on the bench. He's told you the story already, hasn't he?"
- Farmer's child: "Ma's the teacher. I can't get away with anything."
- Cook: "The trader says that flour is fresh. We'll see."
- Mail rider: "If the smith's happy with her shoes, I'm off."

**Railway Era**
- Station master: "On time. Well, nearly." · tapped again: "I have a watch to look at, you know."
- Porter: "That one's heavier than it looks." · "I used to play tag right here."
- Telegraph operator: "News from down the line!" · "Pa builds houses. I build sentences."
- Shopkeeper: "The old trader taught me where everything goes."
- Retired trader: "In my day it all came up the trail by cart." †
- Retired fisher: "I don't work now. I only fish."
- Teacher: "A real roof at last. And a bell!" †
- Child: "Did you hear the whistle? Come on!"

**Animals** (built in stage E; the deer says "Snort!", the bison "Grunt."): hen flaps off, "Bawk!" · deer looks up, bolts · dog wags and follows for a few steps,
"Woof!" · horse tosses its head, "Neigh!" · bison looks, unmoved, "…" · cat as now.

## 9. To build it

- **Fixed people:** the lines say Pa, Ma, father and husband, so these people need a fixed model and
  age; today man or woman is drawn from the seed.
- **New poses:** bucket in one or both hands, sack on the shoulder, two carrying a log, calling with a
  hand to the mouth, beckoning, waving off, finger to the lips, eating seated, lifting a hoof,
  storytelling, chess, checking a watch.
- **New things:** woodpile (three sizes), trough, wash tub, table and benches, evening fire, hen coop,
  water cart, small log school. Code-built or from the free Polyfork plan; checked up close in the bench.
- **Existing spots to move:** the cook's fire (7, −6) and the hen yard (9, −8) now fall among the cabins.
- **Placed and tested like the cabins:** the school, the stable, the coop and the table.
- **Windows light up** in the NPC cabins while someone is home in the evening.
