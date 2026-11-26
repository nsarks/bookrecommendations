/**
 * Recent releases: a "Recent Releases" tab of real, checked books published
 * after the language models' own knowledge ends (late 2023 to mid 2024), so
 * the librarian can suggest newer titles.
 *
 * Where the books come from (UK-focused, free keys):
 *   - The Guardian's book reviews (Open Platform), one month at a time.
 *   - New books by authors either of you scored 8 or more (Google Books).
 * Every title is checked against Google Books (UK) before it goes in the tab.
 * If Google Books can't find that title by that author, it is left out, and a
 * book that turns out to be older (e.g. a reissued classic) is left out too.
 *
 * Script Properties:
 *   GUARDIAN_API_KEY      free developer key from open-platform.theguardian.com
 *   GOOGLE_BOOKS_API_KEY  free key from the Google Cloud console (Books API)
 *   RELEASES_SINCE        optional; first month to collect, default 2024-01
 *   RELEASES_PER_MONTH    optional; most reviewed books kept per month, default 60
 *   RELEASES_SHORTLIST    optional; how many are shown to the librarian per chat, default 30
 * Kept up to date by the script itself:
 *   RELEASES_NEXT         the next month still to collect (YYYY-MM)
 *   RELEASES_EXTRAS       the month the author check and taste profiles last ran
 *   TASTE_Sophie / TASTE_Nick  each reader's favourite and least favourite genres
 *
 * Run setupRecentReleases() once from the editor. It creates the tab and two
 * timers: an hourly one that collects the backlog (it takes a few days because
 * of Google Books' free daily limit, then removes itself) and a monthly one on
 * the 2nd of each month that adds the previous month.
 */
var RELEASES_TAB = 'Recent Releases';
var RELEASE_HEADERS = ['Title', 'Author', 'Published', 'Genres', 'Blurb', 'ISBN', 'Source', 'Link', 'Reviewed', 'Added'];
var GUARDIAN_BASE = 'https://content.guardianapis.com/';
var BOOKS_BASE = 'https://www.googleapis.com/books/v1/';
var DEFAULT_SINCE = '2024-01';
// Stays well inside Apps Script's 6-minute limit and its 90 minutes of timers a day.
var RUN_BUDGET_MS = 150000;
var MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August',
  'September', 'October', 'November', 'December'];

// The genre list shared by the taste profiles and the releases, so they can be matched.
var GENRES = [
  ['Crime & thrillers', /crime|thriller|mystery|mysteries|detective|suspense|noir/],
  ['Fantasy', /fantasy/],
  ['Science fiction', /science fiction|sci-?fi|dystopi|speculative/],
  ['Horror & gothic', /horror|gothic|ghost|supernatural/],
  ['Historical fiction', /historical/],
  ['Romance', /romance|romantic|love stor/],
  ['Literary fiction', /literary/],
  ['Short stories', /short stor/],
  ['Memoir & biography', /biograph|memoir/],
  ['History', /\bhistory\b/],
  ['Science & nature', /\bscience\b(?! fiction)|nature|environment|climate|ecology/],
  ['Politics & society', /politic|society|social science|economics|current affairs/],
  ['Essays & ideas', /essay|philosoph/],
  ['Poetry', /poetry|poems/],
  ['Humour', /humou?r|comedy/],
  ['Graphic novels', /graphic novel|comics/],
  ['Young adult', /young adult/],
  ['Travel', /travel/],
  ['Psychology & wellbeing', /psycholog|self-help|wellbeing|mental health/],
  ['Food & drink', /food|cookery|cooking/],
  ['Sport', /sport|football|cricket/],
  ['Art & music', /\bart\b|music/]
];
var GENRE_NAMES = GENRES.map(function (g) { return g[0]; });
var FICTION_GENRES = ['Crime & thrillers', 'Fantasy', 'Science fiction', 'Horror & gothic', 'Historical fiction',
  'Romance', 'Literary fiction', 'Short stories', 'Graphic novels', 'Young adult', 'Humour'];

// Google Books "newest" results that aren't new books.
var NOT_A_NEW_BOOK = /summary|study guide|workbook|box(ed)? set|collection|omnibus|sampler|trilogy|books \d|\bvol(ume)?\b|edition|large print|colou?ring|journal|calendar|analysis|companion/i;

// ---------- run these from the editor ----------

/** One-off: creates the tab and timers, then starts collecting. Safe to run again. */
function setupRecentReleases() {
  if (!prop_('GUARDIAN_API_KEY')) throw new Error('Add GUARDIAN_API_KEY to Script Properties first (see docs/SETUP.md, Stage 8).');
  if (!prop_('GOOGLE_BOOKS_API_KEY')) throw new Error('Add GOOGLE_BOOKS_API_KEY to Script Properties first (see docs/SETUP.md, Stage 8).');
  releasesSheet_(true);
  removeTriggers_(['releasesBackfillTick', 'releasesMonthlyTick']);
  ScriptApp.newTrigger('releasesMonthlyTick').timeBased().onMonthDay(2).atHour(4).create();
  ScriptApp.newTrigger('releasesBackfillTick').timeBased().everyHours(1).create();
  Logger.log('Timers set: hourly until the backlog is collected, then on the 2nd of each month. Starting now.');
  releasesBackfillTick();
}

/** Run by hand to collect anything due now. */
function updateRecentReleases() { return updateRecentReleases_(); }

/** Hourly timer during the backlog. Removes itself once everything is collected. */
function releasesBackfillTick() {
  var r = updateRecentReleases_();
  if (r.complete) {
    removeTriggers_(['releasesBackfillTick']);
    Logger.log('Backlog complete: the hourly timer has been removed. The monthly one keeps the tab up to date.');
  }
}

/** Monthly timer. */
function releasesMonthlyTick() { updateRecentReleases_(); }

/** Checks both keys: previews last month's first few Guardian reviews without saving anything. */
function testRecentReleases() {
  var month = addMonths_(monthKey_(new Date()), -1);
  var items = guardianMonth_(month);
  Logger.log('The Guardian: ' + items.length + ' book reviews in ' + monthLabel_(month) + '. Checking the first 8 with Google Books:');
  items.slice(0, 8).forEach(function (it) {
    var p = parseGuardianReview_(it);
    if (!p) { Logger.log('  skipped (not a single-book review): ' + it.webTitle); return; }
    var v = verifyBook_(p.title, p.author);
    Logger.log('  ' + p.title + ' by ' + p.author + ' -> ' +
      (v ? 'found, first published ' + (v.published || '?') + ', genres: ' + v.genres.join(', ') : 'not found in Google Books, would be left out'));
  });
  var rows = readReleases_();
  Logger.log('The ' + RELEASES_TAB + ' tab has ' + rows.length + ' books. Next month to collect: ' + nextMonthToCollect_() + '.');
}

// ---------- collecting ----------

/**
 * Collects every complete month from RELEASES_NEXT up to last month, then (once
 * a month) checks for new books by loved authors and refreshes the taste profiles.
 * Stops early if time runs short or a free limit is reached, and carries on next time.
 * Returns { complete, log }.
 */
function updateRecentReleases_(now) {
  now = now || new Date();
  var deadline = Date.now() + RUN_BUDGET_MS;
  var log = [];
  var lock = LockService.getDocumentLock();
  if (!lock.tryLock(1000)) return { complete: false, log: ['Another update is already running.'] };
  try {
    if (!prop_('GUARDIAN_API_KEY')) throw new Error('No GUARDIAN_API_KEY in Script Properties.');
    var sheet = releasesSheet_(true);
    var index = releaseIndex_(sheet);
    var lastMonth = addMonths_(monthKey_(now), -1);
    var month = nextMonthToCollect_();
    var thisMonth = monthKey_(now);

    while (month <= lastMonth) {
      if (Date.now() > deadline) throw new Error('Ran out of time');
      var r = collectMonth_(month, sheet, index, deadline);
      log.push(monthLabel_(month) + ': ' + r.added + ' added');
      if (!r.done) throw new Error('Ran out of time');
      month = addMonths_(month, 1);
      setProp_('RELEASES_NEXT', month);
    }

    if (prop_('RELEASES_EXTRAS') !== thisMonth) {
      log.push('New books by loved authors: ' + watchAuthors_(sheet, index, deadline, now) + ' added');
      updateTasteProfiles_(log);
      setProp_('RELEASES_EXTRAS', thisMonth);
    }
    log.push('Up to date.');
    return { complete: true, log: log };
  } catch (e) {
    log.push('Stopped: ' + e.message + '. It will carry on next time.');
    return { complete: false, log: log };
  } finally {
    lock.releaseLock();
    Logger.log(log.join('\n'));
  }
}

function nextMonthToCollect_() {
  var next = prop_('RELEASES_NEXT');
  if (/^\d{4}-\d{2}$/.test(next || '')) return next;
  var since = prop_('RELEASES_SINCE');
  return /^\d{4}-\d{2}$/.test(since || '') ? since : DEFAULT_SINCE;
}

function sinceMonth_() {
  var since = prop_('RELEASES_SINCE');
  return /^\d{4}-\d{2}$/.test(since || '') ? since : DEFAULT_SINCE;
}

/** Adds one month's Guardian-reviewed books. Returns { done, added }. */
function collectMonth_(month, sheet, index, deadline) {
  var items = guardianMonth_(month);
  var cap = Number(prop_('RELEASES_PER_MONTH')) || 60;
  var have = index.perMonth[month] || 0;
  var rows = [];
  var done = true;
  try {
    for (var i = 0; i < items.length && have + rows.length < cap; i++) {
      if (Date.now() > deadline) { done = false; break; }
      var it = items[i];
      if (index.links[it.webUrl]) continue;
      var p = parseGuardianReview_(it);
      if (!p || index.titles[normKey(p.title)]) continue;
      var v = verifyBook_(p.title, p.author, p.tagText);
      if (!v || !isRecent_(v.published)) continue;
      rows.push({ title: p.title, author: p.author, published: v.published, genres: v.genres,
        blurb: v.blurb || cleanText_(it.fields && it.fields.trailText), isbn: v.isbn, source: 'Guardian review',
        link: it.webUrl, reviewed: new Date(it.webPublicationDate) });
      index.titles[normKey(p.title)] = true;
      index.links[it.webUrl] = true;
    }
  } finally {
    appendReleases_(sheet, rows);   // keep what was found even if a limit stopped us
  }
  index.perMonth[month] = have + rows.length;
  return { done: done, added: rows.length };
}

/** New books (since RELEASES_SINCE, already out) by authors either reader scored 8+. */
function watchAuthors_(sheet, index, deadline, now) {
  var authors = {};
  USERS.forEach(function (u) {
    var sh = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(u);
    if (!sh) return;
    listBooks_(sh).forEach(function (b) {
      if (b.status === 'Read' && b.rating >= 8 && b.author) authors[normKey(b.author)] = b.author;
    });
  });
  var today = isoDay_(now);
  var rows = [];
  try {
    Object.keys(authors).slice(0, 40).forEach(function (k) {
      if (Date.now() > deadline) throw new Error('Ran out of time');
      var name = authors[k];
      var found = 0;
      booksSearch_('inauthor:"' + cleanQuery_(name) + '"', '&orderBy=newest&maxResults=10').forEach(function (it) {
        var vi = it.volumeInfo || {};
        if (found >= 2 || !vi.title || !vi.publishedDate) return;
        if (!(vi.authors || []).some(function (a) { return normKey(a) === k; })) return;
        if (NOT_A_NEW_BOOK.test(vi.title + ' ' + (vi.subtitle || ''))) return;
        if (!isRecent_(vi.publishedDate, true) || vi.publishedDate.slice(0, 10) > today) return;
        if (index.titles[normKey(vi.title)]) return;
        var v = verifyBook_(vi.title, name);     // earliest edition: leaves out reissues of older books
        if (!v || !isRecent_(v.published, true)) return;
        rows.push({ title: vi.title, author: name, published: v.published, genres: v.genres, blurb: v.blurb,
          isbn: v.isbn, source: 'New from an author you loved', link: v.link, reviewed: '' });
        index.titles[normKey(vi.title)] = true;
        found++;
      });
    });
  } finally {
    appendReleases_(sheet, rows);
  }
  return rows.length;
}

/** Is this publication date recent enough? A little slack for reviewed books (UK editions often come later). */
function isRecent_(published, strict) {
  if (!published) return !strict;
  var p = String(published);
  var month = p.length === 4 ? p + '-12' : p.slice(0, 7);
  return month >= (strict ? sinceMonth_() : addMonths_(sinceMonth_(), -6));
}

// ---------- the Guardian ----------

function guardianMonth_(month) {
  var key = prop_('GUARDIAN_API_KEY');
  if (!key) throw new Error('No GUARDIAN_API_KEY in Script Properties.');
  var last = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  var out = [];
  for (var page = 1, pages = 1; page <= pages && page <= 6; page++) {
    Utilities.sleep(1000);   // the free key allows about one request a second
    var res = UrlFetchApp.fetch(GUARDIAN_BASE + 'search?section=books&tag=tone/reviews' +
      '&from-date=' + month + '-01&to-date=' + month + '-' + ('0' + last).slice(-2) +
      '&order-by=oldest&page-size=50&page=' + page + '&show-fields=trailText&show-tags=keyword' +
      '&api-key=' + encodeURIComponent(key), { muteHttpExceptions: true });
    var code = res.getResponseCode();
    if (code !== 200) throw new Error('The Guardian returned ' + code + (code === 401 || code === 403 ? ' (check GUARDIAN_API_KEY)' : ''));
    var data = JSON.parse(res.getContentText()).response || {};
    pages = data.pages || 1;
    out = out.concat(data.results || []);
  }
  return out;
}

/**
 * Reads "Title by Author review – ..." headlines. Returns { title, author, tagText },
 * or null for anything else (round-ups, interviews, children's books).
 */
function parseGuardianReview_(item) {
  var tagText = (item.tags || []).map(function (t) { return t.id + ' ' + t.webTitle; }).join(' | ').toLowerCase();
  if (/children/.test(tagText)) return null;
  var head = String(item.webTitle || '').replace(/[‘’]/g, '\'').replace(/[“”"]/g, '');
  var cut = head.search(/\s(?:[–—-]\s*)?(?:audiobook\s+)?review\b/);    // lower-case "review" only, not a title word
  if (cut === -1) return null;
  head = head.slice(0, cut).replace(/,?\s+(?:translated|illustrated|edited|introduced|selected)\b.*$/i, '');
  var by = head.lastIndexOf(' by ');
  if (by === -1) return null;
  var title = head.slice(0, by).trim().replace(/[.,;]$/, '');
  var author = head.slice(by + 4).trim().replace(/[.,;]$/, '');
  if (!title || title.length > 150 || author.length < 3 || author.length > 80 || /\d/.test(author)) return null;
  return { title: title, author: author, tagText: tagText };
}

// ---------- Google Books ----------

function booksSearch_(q, extra) {
  var key = prop_('GOOGLE_BOOKS_API_KEY');
  Utilities.sleep(600);   // keeps under the per-minute limit
  var res = UrlFetchApp.fetch(BOOKS_BASE + 'volumes?q=' + encodeURIComponent(q) +
    '&country=GB&printType=books&langRestrict=en' + (extra || '') + (key ? '&key=' + encodeURIComponent(key) : ''),
    { muteHttpExceptions: true });
  var code = res.getResponseCode();
  if (code === 400) return [];
  if (code === 429 || code === 403) throw new Error('Google Books free limit reached (' + code + ')');
  if (code !== 200) throw new Error('Google Books returned ' + code);
  return JSON.parse(res.getContentText()).items || [];
}

/**
 * Looks the book up. Returns null if Google Books has no book with this title by
 * this author, otherwise { published (earliest edition), genres, blurb, isbn, link }.
 */
function verifyBook_(title, author, extraGenreText) {
  var surname = String(author).split(/\s+and\s+|,|&/)[0].trim().split(/\s+/).pop();
  var items = booksSearch_('intitle:"' + cleanQuery_(title.split(':')[0]) + '" inauthor:' + cleanQuery_(surname), '&maxResults=20');
  var matches = items.map(function (it) { return it.volumeInfo || {}; }).filter(function (vi) {
    return titleMatches_(title, vi) && (vi.authors || []).some(function (a) { return normKey(a).indexOf(normKey(surname)) !== -1; });
  });
  if (!matches.length) return null;
  var cats = matches.map(function (vi) { return (vi.categories || []).join(' '); }).join(' ');
  if (/juvenile/i.test(cats)) return null;
  var best = matches.filter(function (vi) { return vi.description; })[0] || matches[0];
  var dates = matches.map(function (vi) { return vi.publishedDate; }).filter(Boolean).sort();
  var isbn = (best.industryIdentifiers || []).filter(function (x) { return x.type === 'ISBN_13'; })[0];
  return {
    published: dates[0] || '',
    genres: genresOf_(cats + ' ' + (extraGenreText || '')),
    blurb: cleanText_(best.description, 220),
    isbn: isbn ? isbn.identifier : '',
    link: best.infoLink || best.canonicalVolumeLink || ''
  };
}

function titleMatches_(want, vi) {
  var key = function (s) { return normKey(String(s || '').replace(/^(the|a|an)\s+/i, '')); };
  var wants = [key(want), key(want.split(':')[0])];
  var have = [key(vi.title), key((vi.title || '') + ' ' + (vi.subtitle || '')), key(String(vi.title || '').split(/[:(]/)[0])];
  return have.some(function (h) { return h && wants.indexOf(h) !== -1; });
}

function cleanQuery_(s) { return String(s || '').replace(/["“”:]/g, ' ').replace(/\s+/g, ' ').trim(); }

function cleanText_(s, max) {
  var t = String(s || '').replace(/<[^>]*>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ')
    .replace(/\s+([.,;:!?])/g, '$1').trim();
  max = max || 220;
  if (t.length <= max) return t;
  return t.slice(0, t.lastIndexOf(' ', max)) + '…';
}

/** Genres from free text such as Guardian tags and Google Books categories. */
function genresOf_(text) {
  var t = String(text || '').toLowerCase();
  var out = GENRES.filter(function (g) { return g[1].test(t); }).map(function (g) { return g[0]; });
  if (/fiction|novel/.test(t) && !out.some(function (g) { return FICTION_GENRES.indexOf(g) !== -1; })) out.push('Literary fiction');
  return out;
}

// ---------- the tab ----------

function releasesSheet_(create) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sh = ss.getSheetByName(RELEASES_TAB);
  if (!sh && create) {
    sh = ss.insertSheet(RELEASES_TAB);
    sh.getRange(1, 1, 1, RELEASE_HEADERS.length).setValues([RELEASE_HEADERS]);
    try { sh.setFrozenRows(1); sh.getRange(1, 1, 1, RELEASE_HEADERS.length).setFontWeight('bold'); } catch (e) { /* cosmetic */ }
  }
  return sh || null;
}

function releaseCols_(sheet) {
  var head = sheet.getRange(1, 1, 1, sheet.getLastColumn()).getValues()[0];
  var c = {};
  RELEASE_HEADERS.forEach(function (h) { c[h] = head.indexOf(h); });
  return c;
}

/** All rows of the tab, oldest first. Rows you delete by hand stay deleted unless reviewed again. */
function readReleases_() {
  var sheet = releasesSheet_(false);
  if (!sheet || sheet.getLastRow() < 2) return [];
  var c = releaseCols_(sheet);
  if (c.Title === -1) return [];
  var get = function (r, h) { return c[h] === -1 ? '' : r[c[h]]; };
  return sheet.getRange(2, 1, sheet.getLastRow() - 1, sheet.getLastColumn()).getValues()
    .filter(function (r) { return String(get(r, 'Title')).trim(); })
    .map(function (r) {
      var reviewed = get(r, 'Reviewed');
      return {
        title: String(get(r, 'Title')).trim(),
        author: String(get(r, 'Author')).trim(),
        published: dateText_(get(r, 'Published')),
        genres: String(get(r, 'Genres') || '').split(/\s*;\s*/).filter(Boolean),
        blurb: String(get(r, 'Blurb') || ''),
        isbn: String(get(r, 'ISBN') || '').replace(/^'/, ''),
        source: String(get(r, 'Source') || ''),
        link: String(get(r, 'Link') || ''),
        reviewed: reviewed instanceof Date ? reviewed : (reviewed ? new Date(reviewed) : null)
      };
    });
}

function releaseIndex_(sheet) {
  var index = { links: {}, titles: {}, perMonth: {} };
  readReleases_().forEach(function (r) {
    index.titles[normKey(r.title)] = true;
    if (r.link) index.links[r.link] = true;
    if (r.source === 'Guardian review' && r.reviewed && !isNaN(r.reviewed)) {
      var m = monthKey_(r.reviewed);
      index.perMonth[m] = (index.perMonth[m] || 0) + 1;
    }
  });
  return index;
}

function appendReleases_(sheet, rows) {
  if (!rows.length) return;
  var c = releaseCols_(sheet);
  var width = sheet.getLastColumn();
  var now = new Date();
  var out = rows.map(function (b) {
    var r = new Array(width).fill('');
    var put = function (h, v) { if (c[h] !== -1) r[c[h]] = v; };
    put('Title', b.title); put('Author', b.author);
    put('Published', "'" + (b.published || ''));   // keep as text so Sheets doesn't turn it into a date
    put('Genres', (b.genres || []).join('; ')); put('Blurb', b.blurb || ''); put('ISBN', b.isbn ? "'" + b.isbn : '');
    put('Source', b.source); put('Link', b.link || ''); put('Reviewed', b.reviewed || ''); put('Added', now);
    return r;
  });
  sheet.getRange(sheet.getLastRow() + 1, 1, out.length, width).setValues(out);
}

function dateText_(v) {
  if (v instanceof Date) return v.getFullYear() + '-' + ('0' + (v.getMonth() + 1)).slice(-2) + '-' + ('0' + v.getDate()).slice(-2);
  return String(v || '').replace(/^'/, '');
}

// ---------- taste profiles ----------

/** One request per reader: which genres they love and which to avoid. Kept in Script Properties. */
function updateTasteProfiles_(log) {
  USERS.forEach(function (u) {
    try {
      var books = listBooks_(userSheet_(u));
      if (!books.length) return;
      var out = callLLM_(tasteSystem_(u), 'Reader: ' + u + '\nLIBRARY (' + books.length + ' books) - Title | Author | Status | Score | Commentary\n' +
        books.map(bookLine_).join('\n'), tasteSchema_());
      var only = function (list, n) {
        return (list || []).filter(function (g, i, a) { return GENRE_NAMES.indexOf(g) !== -1 && a.indexOf(g) === i; }).slice(0, n);
      };
      var taste = { loves: only(out.loves, 6), avoid: only(out.avoid, 4), updated: new Date().toISOString() };
      setProp_('TASTE_' + u, JSON.stringify(taste));
      log.push(u + '\'s taste: loves ' + (taste.loves.join(', ') || 'nothing yet') + '; avoids ' + (taste.avoid.join(', ') || 'nothing'));
    } catch (e) {
      log.push(u + '\'s taste profile not updated (' + e.message + '); the previous one is kept.');
    }
  });
}

function tasteSystem_(name) {
  return [
    'You are a librarian getting to know ' + name + '\'s taste from their library. ' + name + ' does not record genres, so infer each book\'s genre from its title and author.',
    'Choose genres ONLY from this list: ' + GENRE_NAMES.join('; ') + '.',
    '- loves: up to 6 genres ' + name + ' scores highly or is excited about (TBR), most loved first.',
    '- avoid: up to 4 genres ' + name + ' scores low, criticises or stopped reading. Leave it empty if nothing stands out.'
  ].join('\n');
}

function tasteSchema_() {
  var list = { type: 'ARRAY', items: { type: 'STRING', enum: GENRE_NAMES } };
  return { type: 'OBJECT', properties: { loves: list, avoid: list }, required: ['loves', 'avoid'] };
}

function tasteOf_(user) {
  try { return JSON.parse(prop_('TASTE_' + user) || '{}'); } catch (e) { return {}; }
}

// ---------- the shortlist shown to the librarian ----------

/**
 * Up to `max` releases for this reader: not already in their library, by an
 * author they didn't get on with, best match first (authors they loved, then
 * genres they love or asked for, then the newest).
 */
function releaseShortlist_(user, books, steer, max) {
  var releases = readReleases_();
  if (!releases.length) return [];
  var taste = tasteOf_(user);
  var loves = taste.loves || [], avoid = taste.avoid || [];
  var asked = genresOf_(steer);
  var owned = {}, loved = {}, disliked = {};
  books.forEach(function (b) {
    owned[normKey(b.title)] = true;
    var a = normKey(b.author);
    if (!a) return;
    if (b.status === 'Read' && b.rating >= 8) loved[a] = true;
    if (b.status === 'Stopped Reading' || (b.rating && b.rating <= 4)) disliked[a] = true;
  });
  var now = Date.now();
  var scored = [];
  releases.forEach(function (r) {
    if (owned[normKey(r.title)]) return;
    var authors = r.author.split(/,|&|\sand\s/).map(normKey).filter(Boolean);
    var isLoved = authors.some(function (a) { return loved[a]; });
    if (!isLoved && authors.some(function (a) { return disliked[a]; })) return;
    var s = isLoved ? 100 : 0;
    r.genres.forEach(function (g) {
      if (loves.indexOf(g) !== -1) s += 20;
      if (avoid.indexOf(g) !== -1) s -= 40;
      if (asked.indexOf(g) !== -1) s += 30;
    });
    var when = releaseTime_(r);
    var monthsAgo = when ? (now - when) / (30.4 * 864e5) : 24;
    s += Math.max(0, 24 - monthsAgo) / 2;
    scored.push({ r: r, s: s, a: authors[0] || '' });
  });
  scored.sort(function (x, y) { return y.s - x.s; });
  var perAuthor = {};
  return scored.filter(function (x) {
    perAuthor[x.a] = (perAuthor[x.a] || 0) + 1;
    return perAuthor[x.a] <= 2;
  }).slice(0, max || 30).map(function (x) { return x.r; });
}

function releaseTime_(r) {
  var m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?/.exec(r.published || '');
  if (m) return Date.UTC(Number(m[1]), m[2] ? Number(m[2]) - 1 : 6, m[3] ? Number(m[3]) : 1);
  return r.reviewed && !isNaN(r.reviewed) ? r.reviewed.getTime() : null;
}

// ---------- small helpers ----------

function monthKey_(d) { return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2); }

function addMonths_(month, n) {
  return monthKey_(new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + n, 1)));
}

function isoDay_(d) { return d.toISOString().slice(0, 10); }

/** "2025-03-14" -> "March 2025"; "2025" -> "2025". */
function monthLabel_(s) {
  var m = /^(\d{4})(?:-(\d{2}))?/.exec(String(s || ''));
  if (!m) return '';
  return m[2] ? MONTH_NAMES[Number(m[2]) - 1] + ' ' + m[1] : m[1];
}

function setProp_(k, v) { PropertiesService.getScriptProperties().setProperty(k, v); }

function removeTriggers_(names) {
  ScriptApp.getProjectTriggers().forEach(function (t) {
    if (names.indexOf(t.getHandlerFunction()) !== -1) ScriptApp.deleteTrigger(t);
  });
}
