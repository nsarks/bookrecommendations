// Run with: node tests/releases.test.js
// Tests the Recent Releases tab (pretend Guardian and Google Books) and the
// librarian's fourth "New Release" pick.
const assert = require('assert');
const { makeBackend, HEADERS: H } = require('./fake-apps-script');

const old = new Date('2026-01-01T10:00:00Z');
const now = new Date('2026-11-26T12:00:00Z');
const tabs = () => ({
  Sophie: [H,
    ['Rebecca', 'Daphne du Maurier', 10, 'Loved the atmosphere', 'Read', old, old, ''],
    ['Middlemarch', 'George Eliot', '', 'Too slow', 'Stopped Reading', old, old, ''],
    ['Piranesi', 'Susanna Clarke', '', '', 'TBR', old, old, '']],
  Nick: [H,
    ['Normal People', 'Sally Rooney', 9, '', 'Read', old, old, ''],
    ['Kairos Two', 'Jenny Erpenbeck', '', '', 'TBR', old, old, '']],
  Meta: [['User', 'LastChat'], ['Sophie', old], ['Nick', old]]
});
const props = () => ({ PASSCODE: 'p', GEMINI_API_KEY: 'k', GUARDIAN_API_KEY: 'gk', GOOGLE_BOOKS_API_KEY: 'bk', RELEASES_SINCE: '2026-09' });

// ---------- pretend Guardian ----------
const review = (webTitle, slug, day, tags) => ({
  webTitle, webUrl: 'https://www.theguardian.com/books/' + slug, webPublicationDate: day + 'T06:00:00Z',
  fields: { trailText: '<p>A review.</p>' }, tags: (tags || []).map((t) => ({ id: 'books/' + t, webTitle: t }))
});
const GUARDIAN = {
  '2026-09': [
    review('The Glass Orchard by Mara Quill review – a haunting debut', 'glass-orchard', '2026-09-03', ['gothic', 'fiction']),
    review('The best recent crime and thrillers – review roundup', 'crime-roundup', '2026-09-04', ['crime']),
    review('Tiny Bear by Ann Small review – sweet dreams', 'tiny-bear', '2026-09-05', ['childrens books']),
    review('Made Up Book by Nobody Real review – hmm', 'made-up', '2026-09-06', ['fiction']),
    review('Jamaica Inn by Daphne du Maurier review – a classic returns', 'jamaica-inn', '2026-09-07', ['fiction']),
    review('Kairos Two by Jenny Erpenbeck, translated by Michael Hofmann review – love in Berlin', 'kairos-two', '2026-09-08')
  ],
  '2026-10': [
    review('Intermezzo Again by Sally Rooney review – siblings at odds', 'intermezzo-again', '2026-10-02', ['fiction']),
    review('Stand by Me by Tom Field – review', 'stand-by-me', '2026-10-06', ['sport'])
  ]
};
const guardian = (url) => {
  const month = /from-date=(\d{4}-\d{2})/.exec(url)[1];
  assert.match(url, /section=books&tag=tone\/reviews/);
  assert.match(url, /api-key=gk/);
  return { response: { status: 'ok', pages: 1, results: GUARDIAN[month] || [] } };
};

// ---------- pretend Google Books ----------
const vol = (title, author, date, cats, extra) => ({ volumeInfo: Object.assign({
  title, authors: [author], publishedDate: date, categories: cats, description: 'About <b>' + title + '</b>.',
  industryIdentifiers: [{ type: 'ISBN_13', identifier: '978' + date.replace(/-/g, '') }], infoLink: 'https://books.google.co.uk/' + title.replace(/ /g, '-')
}, extra || {}) });
const VOLUMES = [
  vol('The Glass Orchard', 'Mara Quill', '2026-08-28', ['Fiction / Gothic']),
  vol('Jamaica Inn', 'Daphne du Maurier', '1936-01-01', ['Fiction']),
  vol('Jamaica Inn', 'Daphne du Maurier', '2026-09-01', ['Fiction']),
  vol('Rebecca', 'Daphne du Maurier', '1938-08-01', ['Fiction']),
  vol('Rebecca', 'Daphne du Maurier', '2026-10-15', ['Fiction']),
  vol('Kairos Two', 'Jenny Erpenbeck', '2026-09-10', ['Fiction']),
  vol('Intermezzo Again', 'Sally Rooney', '2026-10-02', ['Fiction / Literary']),
  vol('Stand by Me', 'Tom Field', '2026-10-05', ['Sports & Recreation'], { subtitle: 'A Sporting Life' }),
  vol('The Quiet Year', 'Sally Rooney', '2026-09-20', ['Fiction / Literary']),
  vol('Sally Rooney Box Set', 'Sally Rooney', '2026-11-01', ['Fiction']),
  vol('Next Year Novel', 'Sally Rooney', '2027-03-01', ['Fiction']),
  vol('Normal People', 'Sally Rooney', '2018-08-28', ['Fiction']),
  vol('Normal People', 'Sally Rooney', '2026-10-01', ['Fiction'])
];
let booksDown = null;    // set to a title to make Google Books fail with 429 when asked about it
const books = (url) => {
  const q = /q=(.*?)&country=GB/.exec(url)[1];
  if (booksDown && q.includes(booksDown)) return 429;
  const t = /intitle:"([^"]+)"/.exec(q);
  if (t) {
    const surname = /inauthor:(\S+)/.exec(q)[1].toLowerCase();
    return { items: VOLUMES.filter((v) => v.volumeInfo.title.toLowerCase().startsWith(t[1].trim().toLowerCase()) &&
      v.volumeInfo.authors[0].toLowerCase().includes(surname)) };
  }
  const a = /inauthor:"([^"]+)"/.exec(q)[1];
  assert.match(url, /orderBy=newest/);
  return { items: VOLUMES.filter((v) => v.volumeInfo.authors[0] === a)
    .sort((x, y) => y.volumeInfo.publishedDate.localeCompare(x.volumeInfo.publishedDate)) };
};

// ---------- pretend librarian ----------
const taste = { Sophie: { loves: ['Horror & gothic', 'Literary fiction', 'Made-up genre'], avoid: ['Sport'] },
  Nick: { loves: ['Literary fiction'], avoid: [] } };
let librarianReply = null;
const gemini = (body) => {
  const sys = body.systemInstruction.parts[0].text, msg = body.contents[0].parts[0].text;
  if (/getting to know/.test(sys)) return taste[/Reader: (\w+)/.exec(msg)[1]];
  return librarianReply(sys, msg, body);
};
const numberOf = (msg, title) => Number(new RegExp('\\n(\\d+)\\. ' + title + ' \\|').exec(msg)[1]);
const reply = (recs) => ({ greeting: 'Hello Sophie!', newBooksComment: '', recommendations: recs, closing: 'Because of Rebecca.', missingAuthors: [] });

// 1. Parsing Guardian headlines
let be = makeBackend(tabs(), props(), gemini, null, null, null, { guardian, books });
const parse = (t, tags) => be.fns.parseGuardianReview_({ webTitle: t, tags: tags || [] });
assert.deepStrictEqual(parse('Intermezzo by Sally Rooney review – a family affair'), { title: 'Intermezzo', author: 'Sally Rooney', tagText: '' });
assert.strictEqual(parse('Stand by Me by Tom Field review – a sporting life').title, 'Stand by Me');
assert.strictEqual(parse('Held by Anne Michaels – review').author, 'Anne Michaels');
assert.strictEqual(parse('James by Percival Everett audiobook review – thrilling').title, 'James');
assert.deepStrictEqual(parse('Kairos by Jenny Erpenbeck, translated by Michael Hofmann review – love'), { title: 'Kairos', author: 'Jenny Erpenbeck', tagText: '' });
assert.strictEqual(parse('The Review by Ann Other review – meta').title, 'The Review');
assert.strictEqual(parse('‘Quoted’ by Someone Real review – fine').title, '\'Quoted\'');
assert.strictEqual(parse('The best recent science fiction and fantasy – review roundup'), null);
assert.strictEqual(parse('Sally Rooney: ‘I wanted to write about siblings’'), null);
assert.strictEqual(parse('Tiny Bear by Ann Small review – sweet', [{ id: 'childrens-books-site/x', webTitle: 'Children\'s books' }]), null);
assert.deepStrictEqual(be.fns.genresOf_('Fiction / Thrillers / Suspense'), ['Crime & thrillers']);
assert.deepStrictEqual(be.fns.genresOf_('Fiction | books/fiction'), ['Literary fiction']);
assert.deepStrictEqual(be.fns.genresOf_('Science fiction books'), ['Science fiction']);
assert.deepStrictEqual(be.fns.genresOf_('Biography & Autobiography / Personal Memoirs'), ['Memoir & biography']);
assert.strictEqual(be.fns.monthLabel_('2025-03-14'), 'March 2025');

// 2. Collecting the backlog: checked against Google Books, reissues and unknown books left out
be = makeBackend(tabs(), props(), gemini, null, null, null, { guardian, books });
let r = be.fns.updateRecentReleases_(now);
assert.ok(r.complete, r.log.join('\n'));
let rel = be.fns.readReleases_();
assert.deepStrictEqual(rel.map((x) => x.title), ['The Glass Orchard', 'Kairos Two', 'Intermezzo Again', 'Stand by Me', 'The Quiet Year']);
const glass = rel[0];
assert.strictEqual(glass.author, 'Mara Quill');
assert.strictEqual(glass.published, '2026-08-28');
assert.deepStrictEqual(glass.genres, ['Horror & gothic']);
assert.strictEqual(glass.blurb, 'About The Glass Orchard.');
assert.strictEqual(glass.isbn, '97820260828');
assert.strictEqual(glass.source, 'Guardian review');
assert.strictEqual(glass.link, 'https://www.theguardian.com/books/glass-orchard');
assert.strictEqual(rel[1].author, 'Jenny Erpenbeck');                 // translator left out
assert.deepStrictEqual(rel[3].genres, ['Sport']);
assert.strictEqual(rel[4].source, 'New from an author you loved');    // Nick scored Sally Rooney 9
assert.strictEqual(rel[4].link, 'https://books.google.co.uk/The-Quiet-Year');
assert.strictEqual(be.props.RELEASES_NEXT, '2026-11');
assert.strictEqual(be.props.RELEASES_EXTRAS, '2026-11');
assert.deepStrictEqual(JSON.parse(be.props.TASTE_Sophie).loves, ['Horror & gothic', 'Literary fiction']);   // unknown genre dropped
assert.deepStrictEqual(JSON.parse(be.props.TASTE_Sophie).avoid, ['Sport']);
assert.strictEqual(be.calls.filter((c) => c.provider === 'guardian').length, 2);
assert.ok(be.calls.filter((c) => c.provider === 'books').every((c) => /country=GB/.test(c.url) && /key=bk/.test(c.url)));
// Running again finds nothing new and asks nobody
const callsBefore = be.calls.length;
r = be.fns.updateRecentReleases_(now);
assert.ok(r.complete);
assert.strictEqual(be.fns.readReleases_().length, 5);
assert.strictEqual(be.calls.length, callsBefore);

// 3. A free limit stops the run part-way; it keeps what it found and carries on next time without duplicates
be = makeBackend(tabs(), props(), gemini, null, null, null, { guardian, books });
booksDown = 'Kairos Two';
r = be.fns.updateRecentReleases_(now);
assert.ok(!r.complete);
assert.match(r.log.join('\n'), /Google Books free limit reached/);
assert.deepStrictEqual(be.fns.readReleases_().map((x) => x.title), ['The Glass Orchard']);
assert.strictEqual(be.props.RELEASES_NEXT, undefined);
booksDown = null;
r = be.fns.updateRecentReleases_(now);
assert.ok(r.complete, r.log.join('\n'));
assert.strictEqual(be.fns.readReleases_().length, 5);

// 4. At most RELEASES_PER_MONTH reviewed books a month
be = makeBackend(tabs(), Object.assign(props(), { RELEASES_PER_MONTH: '1' }), gemini, null, null, null, { guardian, books });
be.fns.updateRecentReleases_(now);
assert.deepStrictEqual(be.fns.readReleases_().map((x) => x.title), ['The Glass Orchard', 'Intermezzo Again', 'The Quiet Year']);

// 5. Setup: needs both keys; hourly timer removes itself once the backlog is done, monthly one stays
be = makeBackend(tabs(), Object.assign(props(), { GOOGLE_BOOKS_API_KEY: '' }), gemini, null, null, null, { guardian, books });
assert.throws(() => be.fns.setupRecentReleases(), /GOOGLE_BOOKS_API_KEY/);
be = makeBackend(tabs(), Object.assign(props(), { RELEASES_SINCE: '2026-10' }), gemini, null, null, null, { guardian, books });
be.fns.setupRecentReleases();
assert.deepStrictEqual(be.triggers.map((t) => t.getHandlerFunction() + ' ' + t.schedule.join()), ['releasesMonthlyTick day 2']);
be.fns.setupRecentReleases();          // running it again doesn't double up
assert.strictEqual(be.triggers.length, 1);

// 6. The shortlist: not owned, loved authors first, a disliked author left out
be = makeBackend(tabs(), props(), gemini, null, null, null, { guardian, books });
be.fns.updateRecentReleases_(now);
be.sheets['Recent Releases'].data.push(['Daniel Deronda Redux', 'George Eliot', '2026-10-01', 'Literary fiction', '', '', 'Guardian review', 'https://x', now, now]);
const listBooks = (user) => be.handle({ passcode: 'p', action: 'list', user }).books;
const nickList = be.fns.releaseShortlist_('Nick', listBooks('Nick'), '', 30).map((x) => x.title);
assert.deepStrictEqual(nickList.slice(0, 2), ['Intermezzo Again', 'The Quiet Year']);
assert.ok(!nickList.includes('Kairos Two'));                       // already on Nick's TBR
const sophieList = be.fns.releaseShortlist_('Sophie', listBooks('Sophie'), 'something gothic', 30).map((x) => x.title);
assert.strictEqual(sophieList[0], 'The Glass Orchard');
assert.strictEqual(sophieList[sophieList.length - 1], 'Stand by Me');   // Sophie avoids sport
assert.ok(!sophieList.includes('Daniel Deronda Redux'));           // she stopped reading George Eliot
assert.strictEqual(be.fns.releaseShortlist_('Sophie', listBooks('Sophie'), '', 2).length, 2);

// 7. Recommending: a fourth New Release pick, always a real book from the list
librarianReply = (sys, msg) => reply([
  { title: 'My Cousin Rachel', author: 'Daphne du Maurier', type: 'Safe Bet', releaseId: 0, pitch: 'Gothic.' },
  { title: 'the glass orchard', author: 'M. Quill', type: 'Safe Bet', releaseId: numberOf(msg, 'The Glass Orchard'), pitch: 'New gothic.' },
  { title: 'Klara and the Sun', author: 'Kazuo Ishiguro', type: 'Wildcard', releaseId: 0, pitch: 'Different.' },
  { title: 'An Invented Book', author: 'Nobody', type: 'New Release', releaseId: 99, pitch: 'Made up.' },
  { title: 'Intermezzo Again', author: 'S. Rooney', type: 'New Release', releaseId: numberOf(msg, 'Intermezzo Again'), pitch: 'Fresh.' }
]);
r = be.handle({ passcode: 'p', action: 'recommend', user: 'Sophie', steer: 'something gothic' });
assert.ok(r.ok, r.error);
assert.deepStrictEqual(r.reply.recommendations.map((x) => x.title + ' | ' + x.author + ' | ' + x.type), [
  'My Cousin Rachel | Daphne du Maurier | Safe Bet',
  'The Glass Orchard | Mara Quill | Safe Bet',           // corrected from the list
  'Klara and the Sun | Kazuo Ishiguro | Wildcard',
  'Intermezzo Again | Sally Rooney | New Release'        // the invented one was dropped
]);
assert.deepStrictEqual(r.reply.recommendations[3].release,
  { published: 'October 2026', link: 'https://www.theguardian.com/books/intermezzo-again', source: 'Guardian review' });
assert.strictEqual(r.reply.recommendations[0].release, undefined);
let last = be.calls[be.calls.length - 1].body;
const sys = last.systemInstruction.parts[0].text, msg = last.contents[0].parts[0].text;
assert.match(sys, /will be shown 4 books/);
assert.match(sys, /7 candidates/);
assert.match(sys, /RECENT RELEASES: you are also given a numbered list of real books published since September 2026/);
assert.match(sys, /New Release picks MUST come from this list/);
assert.match(msg, /RECENT RELEASES \(published since September 2026, checked\)/);
assert.match(msg, /\n1\. The Glass Orchard \| Mara Quill \| August 2026 \| Horror & gothic \| About The Glass Orchard\./);
assert.ok(msg.indexOf('LIBRARY (') < msg.indexOf('RECENT RELEASES'));
assert.deepStrictEqual(last.generationConfig.responseSchema.properties.recommendations.items.properties.type.enum,
  ['Safe Bet', 'Wildcard', 'New Release']);

// No valid New Release: just the usual three
librarianReply = () => reply([
  { title: 'My Cousin Rachel', author: 'Daphne du Maurier', type: 'Safe Bet', releaseId: 0, pitch: 'x' },
  { title: 'Jamaica Inn', author: 'Daphne du Maurier', type: 'Safe Bet', releaseId: 0, pitch: 'x' },
  { title: 'Klara and the Sun', author: 'Kazuo Ishiguro', type: 'Wildcard', releaseId: 0, pitch: 'x' },
  { title: 'Rebecca', author: 'Daphne du Maurier', type: 'New Release', releaseId: 1, pitch: 'Owned and not on the list.' }
]);
r = be.handle({ passcode: 'p', action: 'recommend', user: 'Sophie' });
assert.deepStrictEqual(r.reply.recommendations.map((x) => x.type), ['Safe Bet', 'Safe Bet', 'Wildcard']);

// Chat-style services get the new shape too (releaseId shown as a number)
be = makeBackend(tabs(), Object.assign(props(), { GROQ_API_KEY: 'g' }), gemini, (body) => {
  assert.match(body.messages[0].content, /"type":"Safe Bet \| Wildcard \| New Release","releaseId":0/);
  return reply([{ title: 'Kairos Two', author: 'Jenny Erpenbeck', type: 'New Release', releaseId: numberOf(body.messages[1].content, 'Kairos Two'), pitch: 'x' }]);
}, null, null, { guardian, books });
be.fns.updateRecentReleases_(now);
r = be.handle({ passcode: 'p', action: 'recommend', user: 'Sophie' });
assert.ok(r.ok, r.error);
assert.deepStrictEqual(r.reply.recommendations.map((x) => x.title), ['Kairos Two']);

// No tab or an unreadable one: the librarian carries on as before
be = makeBackend(tabs(), props(), gemini, null, null, null, { guardian, books });
librarianReply = (s) => { assert.doesNotMatch(s, /RECENT RELEASES|New Release/); return reply([{ title: 'A', author: 'B', type: 'Safe Bet', pitch: 'x' }]); };
assert.ok(be.handle({ passcode: 'p', action: 'recommend', user: 'Sophie' }).ok);
be.sheets['Recent Releases'] = { getLastRow: () => { throw new Error('Sheet broken'); } };
assert.ok(be.handle({ passcode: 'p', action: 'recommend', user: 'Sophie' }).ok);

console.log('All releases tests passed');
