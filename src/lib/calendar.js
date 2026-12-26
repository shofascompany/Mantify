// Which playlists suit today: the Christian year (Western dates, worked out from Easter), a few days
// kept around the world, and the day of the week. Used by Home and the Ready-made playlists page.

/** Easter Sunday (Western churches). */
export function easter(y) {
  const a = y % 19;
  const b = Math.floor(y / 100);
  const c = y % 100;
  const h = (19 * a + b - Math.floor(b / 4) - Math.floor((b - Math.floor((b + 8) / 25) + 1) / 3) + 15) % 30;
  const l = (32 + 2 * (b % 4) + 2 * Math.floor(c / 4) - h - (c % 4)) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const n = h + l - 7 * m + 114;
  return new Date(y, Math.floor(n / 31) - 1, (n % 31) + 1);
}

const dayOf = (d) => Math.round(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 864e5);
/** The nth Sunday of a month. */
const nthSunday = (y, m, n) => new Date(y, m, 1 + ((7 - new Date(y, m, 1).getDay()) % 7) + (n - 1) * 7);

/** Today's special day or season, or null: { title, lists: [[title, search]], quiet } (quiet: no party music). */
export function specialDay(date = new Date()) {
  const y = date.getFullYear();
  const md = (date.getMonth() + 1) * 100 + date.getDate();
  const today = dayOf(date);
  const e = today - dayOf(easter(y)); // days since Easter
  const isDay = (d) => dayOf(d) === today;
  const day = (title, lists, quiet = false) => ({ title, lists, quiet });

  // Easter's days and seasons
  if (e === -46) return day('Ash Wednesday', [['Songs for Ash Wednesday', 'ash wednesday worship'], ['Prayer & reflection', 'christian prayer worship']], true);
  if (e === -7) return day('Palm Sunday', [['Hosanna: Palm Sunday', 'palm sunday hosanna worship'], ['Sunday praise', 'praise and worship']]);
  if (e === -3) return day('Holy Thursday', [['Holy Thursday', 'communion worship songs'], ['Prayer & reflection', 'christian prayer worship']], true);
  if (e === -2) return day('Good Friday', [['Good Friday: the cross', 'good friday worship cross'], ['Quiet hymns', 'piano hymns']], true);
  if (e === -1) return day('Holy Saturday', [['Quiet hymns', 'piano hymns'], ['Prayer & reflection', 'christian prayer worship']], true);
  if (e === 0) return day('Happy Easter', [['He is risen: Easter', 'easter worship resurrection'], ['Easter gospel', 'easter gospel songs'], ['Sunday praise', 'praise and worship']]);
  if (e === 1) return day('Easter Monday', [['Easter praise', 'easter worship resurrection'], ['Family day', 'feel good family']]);
  if (e === 39) return day('Ascension Day', [['Ascension Day', 'ascension worship songs'], ['Praise & worship', 'praise and worship']]);
  if (e === 49) return day('Pentecost', [['Pentecost: Holy Spirit', 'holy spirit worship pentecost'], ['Gospel praise', 'gospel praise']]);
  if (e === 56) return day('Trinity Sunday', [['Holy, holy, holy', 'trinity hymns worship'], ['Sunday praise', 'praise and worship']]);

  // Christmas and the turn of the year
  const christmas = dayOf(new Date(y, 11, 25));
  const advent = christmas - (new Date(y, 11, 25).getDay() || 7) - 21; // the 4th Sunday before Christmas
  if (md === 1224) return day('Christmas Eve', [['Christmas Eve carols', 'christmas carols'], ['Silent night', 'peaceful christmas'], ['Christmas gospel', 'christmas gospel']], true);
  if (md === 1225) return day('Merry Christmas', [['Christmas hits', 'christmas hits'], ['Christmas carols', 'christmas carols'], ['Christmas gospel', 'christmas gospel']], true);
  if (md === 1226) return day('Boxing Day', [['Christmas hits', 'christmas hits'], ['Family & friends', 'feel good family']]);
  if (md === 1231) return day("New Year's Eve", [['Countdown party', 'new year party'], ['Crossover worship', 'thanksgiving gospel worship'], ['Hits of the year', `best songs of ${y}`]]);
  if (md === 101) return day('Happy New Year', [['New year, new start', 'new year motivation'], ['Thanksgiving & praise', 'thanksgiving gospel worship'], ['Party goes on', 'new year party']]);
  if (md === 106) return day('Epiphany', [['Epiphany', 'epiphany christmas hymns'], ['Praise & worship', 'praise and worship']]);
  if (md > 1226) return day('Christmas season', [['Still Christmas', 'christmas hits'], ['Christmas carols', 'christmas carols']]);

  // Days kept around the world
  if (md === 214) return day("Valentine's Day", [['Love songs', 'love songs'], ['R&B for two', 'romantic r&b'], ['Afro love', 'afrobeats love songs']]);
  if (md === 308) return day("Women's Day", [['Women on top', 'women of pop'], ['Women of Afrobeats', 'women of afrobeats']]);
  if (md === 501) return day("Workers' Day", [['Day off', 'feel good hits'], ['Weekend mood', 'chill hits']]);
  if (isDay(nthSunday(y, 4, 2))) return day("Mother's Day", [['For Mum', 'songs for mothers day'], ['Sunday gospel', 'gospel worship']]);
  if (isDay(nthSunday(y, 5, 3))) return day("Father's Day", [['For Dad', 'songs for fathers day'], ['Sunday gospel', 'gospel worship']]);
  if (md === 815) return day('Assumption of Mary', [['Songs of Mary', 'ave maria marian hymns'], ['Hymns', 'catholic hymns']]);
  if (md === 1101) return day("All Saints' Day", [['For all the saints', 'all saints hymns'], ['Hymns', 'hymns worship']]);
  if (md === 1102) return day("All Souls' Day", [['Remembering', 'comforting worship hymns'], ['Quiet hymns', 'piano hymns']], true);
  if (today === advent - 7) return day('Christ the King', [['King of kings', 'jesus king worship'], ['Sunday praise', 'praise and worship']]);

  // Seasons
  if (today >= advent && md >= 1101) return day('Advent', [['Advent: getting ready', 'advent worship'], ['Early Christmas', 'christmas hits']]);
  if (e > -46 && e < 0) return day(e > -7 ? 'Holy Week' : 'Lent', [['Lent: prayer & worship', 'lent worship'], ['Quiet hymns', 'piano hymns']], e > -7);
  if (e > 1 && e < 49) return day('Easter season', [['Risen: Easter praise', 'easter worship resurrection']]);
  return null;
}

const WEEK = [
  [['Sunday gospel', 'gospel worship'], ['Praise & worship', 'praise and worship'], ['Lazy Sunday', 'lazy sunday chill']],
  [['Monday motivation', 'monday motivation'], ['Focus', 'focus study']],
  [['Tuesday energy', 'workout'], ['New this week', 'new music']],
  [['Midweek worship', 'worship songs'], ['Midweek chill', 'chill hits']],
  [['Throwback Thursday', 'throwback hits'], ['Old school R&B', 'old school r&b']],
  [['Friday night party', 'friday party'], ['Amapiano weekend', 'amapiano party'], ['Afrobeats party', 'afrobeats party']],
  [['Saturday party', 'saturday party'], ['Cleaning day', 'cleaning house music'], ['Weekend chill', 'weekend chill']],
];

/** The playlist rows for a day, best first: { title, lists: [{ key, title, q }] }. */
export function playlistsFor(date = new Date()) {
  const special = specialDay(date);
  const sunday = date.getDay() === 0;
  // Quiet days have no party rows; on a Sunday the gospel stays, whatever the season.
  const week = special?.quiet && !sunday ? [] : WEEK[date.getDay()].slice(0, special ? (sunday ? 2 : 1) : 3);
  const seen = new Set();
  const lists = [...(special?.lists || []), ...week].filter(([, q]) => !seen.has(q) && seen.add(q)).map(([title, q]) => ({ key: q, title, q: `${q} playlist` }));
  return { title: special?.title || date.toLocaleDateString('en-GB', { weekday: 'long' }), special: Boolean(special), lists };
}
