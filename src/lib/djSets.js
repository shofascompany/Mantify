// Ready-made DJ sets: what kind of night it is, what to look for in the catalog, and what the DJ says.
// To add one: a line in SETS, "Name | what to search for | words it may say (optional)".

/** Shouts, recorded in public/dj-words/<key>.flac. */
export const WORDS = {
  here: 'Here we go!',
  lets: "Let's go!",
  noise: 'Make some noise!',
  hands: 'Hands up!',
  ready: 'Are you ready?',
  more: 'One more time!',
  loud: 'Turn it up!',
  count: 'Three! Two! One!',
  move: 'Everybody move!',
  dont: "Don't stop!",
  next: 'Next one!',
  love: 'You know this one!',
  jump: 'Jump!',
  sing: 'Sing it with me!',
  dance: 'To the dance floor!',
  feel: 'Can you feel it?',
  hey: 'Hey!',
  yeah: 'Yeah!',
  birthday: 'Happy birthday!',
  star: "This one's for the birthday star!",
  wedding: 'To the happy couple!',
  congrats: 'Congratulations!',
  christmas: 'Merry Christmas!',
  newyear: 'Happy new year!',
  friday: "It's the weekend!",
  piano: 'Amapiano!',
  afro: 'Afrobeats!',
  back: "Let's take it back!",
  slow: 'Slow it down.',
  praise: 'Praise Him!',
  amen: 'Can I get an amen?',
  push: 'Push it!',
};
const ANY = 'here lets noise hands ready more loud count move dont next love jump sing dance feel hey yeah'.split(' ');

const SETS = {
  Occasions: {
    colors: ['#e0336f', '#7a1fa2'],
    list: `
Birthday | birthday party hits | birthday star
Kids' birthday | kids dance party songs | birthday jump
Wedding party | wedding reception party songs | wedding dance
First dance | wedding first dance love songs | slow
Graduation | graduation party songs | congrats
Anniversary | anniversary love songs | congrats love
Baby shower | baby shower party songs | congrats
Date night | date night r&b | slow
Barbecue | bbq cookout party | friday
Family gathering | family party classics | sing love
Christmas party | christmas party hits | christmas
New Year's Eve | new year's eve party hits | newyear count
Easter joy | easter praise songs | praise
Valentine's | valentine's day love songs | slow love
Halloween | halloween party songs | ready
House warming | house warming party music | lets
Farewell party | throwback farewell party songs | more`,
  },
  Party: {
    colors: ['#ff5a1f', '#c2185b'],
    list: `
House party | house party hits | friday
Club night | club bangers | hands noise
Pool party | pool party summer hits | jump
Beach party | beach party hits | hands
Friday night | friday night party | friday
Girls' night | girls night out party | dance sing
After party | after party late night | dont
Festival | festival main stage anthems | jump hands count
Rooftop | rooftop party deep house | feel
Campus party | college party bangers | noise
Road trip | road trip sing along | sing
Sing-along | party sing along hits | sing love
Pre-game | pregame party hype | loud ready
Line dances | line dance party songs | dance move`,
  },
  Africa: {
    colors: ['#f5a300', '#c23b00'],
    list: `
Amapiano | amapiano hits | piano
Private school piano | private school amapiano | piano feel
Afrobeats | afrobeats hits | afro
Afro house | afro house mix hits | feel
Gqom | gqom hits | jump
Kwaito | kwaito classics | back
Ugandan hits | ugandan music hits | hands
Bongo Flava | bongo flava hits | hands
Kenyan party | gengetone kenyan hits | noise
Naija party | naija party hits | afro
Afro R&B | alte afro r&b | slow
Highlife | highlife hits | dance
Lingala and rumba | rumba congolaise soukous hits | dance
Kizomba | kizomba hits | slow
Coupé-décalé | coupe decale hits | move
Singeli | singeli hits | move
Ethiopian | ethiopian music hits | hands
Dancehall | dancehall hits | hands`,
  },
  'Around the world': {
    colors: ['#00a37a', '#0b4f8a'],
    list: `
Reggaeton | reggaeton hits | move
Latin party | latin party hits | dance
Salsa | salsa classics | dance
Bachata | bachata hits | slow
Cumbia | cumbia party | dance
Baile funk | baile funk brasil hits | move
Soca and carnival | soca carnival hits | jump hands
Reggae | reggae classics | feel
Bollywood | bollywood dance party | hands
Punjabi | punjabi bhangra party hits | hands
K-pop | k-pop hits | jump
J-pop | j-pop hits | lets
Arabic party | arabic pop party hits | hands
French hits | french pop hits | sing
Zouk | zouk love hits | slow`,
  },
  'Dance floor': {
    colors: ['#3d5afe', '#7b1fff'],
    list: `
House | house music hits | feel
Deep house | deep house hits | feel
Tech house | tech house bangers | move
Techno | techno hits | dont
Melodic techno | melodic techno | feel
Trance | trance anthems | hands
Big room | big room edm anthems | jump count
Drum and bass | drum and bass hits | ready
Dubstep | dubstep bangers | ready
UK garage | uk garage classics | more
Disco | disco classics | dance
Nu-disco | nu disco funky house | dance
Hardstyle | hardstyle anthems | jump
Jersey club | jersey club hits | move`,
  },
  'Hip-hop and soul': {
    colors: ['#8d6e00', '#5a1230'],
    list: `
Hip-hop | hip hop party hits | noise
Trap | trap bangers | loud
Drill | drill hits | loud
90s hip-hop | 90s hip hop classics | back
R&B | r&b hits | love
90s R&B | 90s r&b classics | back slow
Slow jams | slow jams r&b | slow
Neo soul | neo soul hits | feel
Funk | funk classics | dance
Motown | motown classics | back`,
  },
  Throwback: {
    colors: ['#b5179e', '#3a0ca3'],
    list: `
2010s | 2010s party hits | back
2000s | 2000s party hits | back
90s | 90s dance party hits | back
80s | 80s party hits | back
70s | 70s disco party hits | back
60s | 60s party classics | back
Rock classics | classic rock party anthems | sing
Pop punk | pop punk party anthems | jump
One-hit wonders | one hit wonders | love`,
  },
  'Moods and moments': {
    colors: ['#0097a7', '#1a2a6c'],
    list: `
Workout | workout motivation hits | push loud
Running | running hits 170 bpm | push
Boxing | boxing workout hype music | push
Dance class | zumba dance workout hits | move
Feel good | feel good hits | sing
Morning | happy morning songs | lets
Sunset | sunset chill house | feel
Late night | late night drive chill | slow
Chill | chill hits | slow
Dinner | dinner party soul jazz | slow
Cooking | cooking dance kitchen songs | lets
Cleaning | cleaning the house songs | lets
Focus | deep focus electronic |
Lo-fi | lo-fi beats |
Gaming | gaming music edm | ready
Heartbreak | heartbreak songs | sing
Romance | romantic love songs | slow`,
  },
  Faith: {
    colors: ['#d4a017', '#6a3d9a'],
    faith: true,
    list: `
Praise party | gospel praise party dance songs | praise amen
Worship | worship songs |
Sunday morning | sunday morning gospel | praise
African gospel | african gospel praise hits | praise amen
Naija gospel | nigerian gospel praise | praise
Ugandan gospel | ugandan gospel songs | praise
Gospel amapiano | gospel amapiano | praise
Christian hip-hop | christian hip hop | praise
Choir | gospel choir classics | amen`,
  },
};
const CALM = /slow|love songs|chill|focus|lo-fi|worship songs|dinner|sunset|date night|first dance|neo soul|ballad|sleep/i;

/** A set's picture: public/dj-sets/<its name in small letters>.webp (where they come from: see README there). */
const picOf = (name) => `${import.meta.env.BASE_URL}dj-sets/${name.toLowerCase().normalize('NFD').replace(/[^a-z0-9 -]/g, '').replace(/ +/g, '-')}.webp`;

export const SET_GROUPS = Object.entries(SETS).map(([group, { colors, list, faith }]) => ({
  group,
  colors,
  sets: list
    .trim()
    .split('\n')
    .map((line) => {
      const [name, q, words = ''] = line.split('|').map((s) => s.trim());
      return { name, q, colors, pic: picOf(name), faith: Boolean(faith), calm: CALM.test(`${name} ${q}`), words: words.split(' ').filter(Boolean) };
    }),
}));
export const ALL_SETS = SET_GROUPS.flatMap((g) => g.sets);

/** Anything you type is a set too. */
export function setFrom(text) {
  const q = text.trim();
  const known = ALL_SETS.find((s) => s.name.toLowerCase() === q.toLowerCase());
  if (known) return known;
  const words = Object.entries({ birthday: /birth/i, wedding: /wedding|marri/i, christmas: /christmas|xmas/i, newyear: /new year/i, congrats: /graduat|congrat/i, piano: /amapiano|piano/i, afro: /afro/i, praise: /gospel|praise|worship|church/i })
    .filter(([, re]) => re.test(q))
    .map(([k]) => k);
  return { name: q[0].toUpperCase() + q.slice(1), q, colors: ['#455a64', '#1f2937'], faith: /gospel|worship|church|hymn/i.test(q), calm: CALM.test(q), words };
}

/** What may be said during a set: its own words come up most. */
export function wordsFor(set) {
  if (!set) return ANY;
  if (set.faith) return set.words;
  if (set.calm) return set.words;
  return [...set.words, ...set.words, ...set.words, ...ANY];
}

/** The sets that suit today best: the day, the hour and the season. */
export function setsNow(d = new Date()) {
  const [day, hour, month, date] = [d.getDay(), d.getHours(), d.getMonth(), d.getDate()];
  const pick = [];
  if (month === 11 && date <= 26) pick.push('Christmas party');
  if ((month === 11 && date >= 26) || (month === 0 && date === 1)) pick.push("New Year's Eve");
  if (month === 1 && date >= 8 && date <= 14) pick.push("Valentine's");
  if (month === 9 && date >= 24) pick.push('Halloween');
  if (day === 0) pick.push(hour < 15 ? 'Sunday morning' : 'Family gathering', 'Praise party');
  else if (day === 5 || day === 6) pick.push(day === 5 ? 'Friday night' : 'House party', 'Amapiano', 'Club night');
  else pick.push(hour < 11 ? 'Morning' : hour < 17 ? 'Feel good' : 'Late night', 'Workout');
  pick.push('Birthday', 'Amapiano', 'Afrobeats', 'House party', 'Throwback');
  return [...new Set(pick)].map((n) => ALL_SETS.find((s) => s.name === n)).filter(Boolean).slice(0, 6);
}
