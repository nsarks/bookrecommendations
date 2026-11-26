// Loads the real Apps Script code (Cleaning, Api, Librarian, Releases) with pretend
// Google services, so it can be tested on a laptop. Used by the tests and mock-server.js.
const fs = require('fs');
const path = require('path');

function fakeSheet(name, rows) {
  const data = rows.map((r) => r.slice());
  return {
    getName: () => name,
    getLastRow: () => data.length,
    getLastColumn: () => data[0].length,
    getDataRange: () => ({ getValues: () => data.map((row) => row.slice()) }),
    appendRow: (row) => data.push(row.slice()),
    getRange: (r, c, nr = 1, nc = 1) => ({
      getValue: () => (data[r - 1] || [])[c - 1],
      setValue: (v) => { data[r - 1][c - 1] = v; },
      getValues: () => data.slice(r - 1, r - 1 + nr).map((row) => row.slice(c - 1, c - 1 + nc)),
      setValues: (vals) => vals.forEach((v, i) => {
        while (data.length < r + i) data.push(new Array(data[0].length).fill(''));
        v.forEach((x, j) => { data[r - 1 + i][c - 1 + j] = x; });
      })
    }),
    deleteRow: (r) => data.splice(r - 1, 1),
    data
  };
}

// gemini/groq/mistral(requestBody, model) return the object the
// librarian would reply with, or a number to simulate an HTTP error.
// web.guardian(url) / web.books(url) do the same for the Guardian and Google Books.
function makeBackend(tabs, props, gemini, groq, mistral, openrouter, web) {
  web = web || {};
  const sheets = {};
  Object.keys(tabs).forEach((n) => { sheets[n] = fakeSheet(n, tabs[n]); });
  const cache = {};
  const env = {
    PropertiesService: { getScriptProperties: () => ({ getProperty: (k) => props[k], setProperty: (k, v) => { props[k] = String(v); } }) },
    CacheService: { getScriptCache: () => ({ get: (k) => cache[k], put: (k, v) => { cache[k] = v; }, remove: (k) => delete cache[k] }) },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock() {} }),
      getDocumentLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    SpreadsheetApp: { getActiveSpreadsheet: () => ({
      getSheetByName: (n) => sheets[n],
      insertSheet: (n) => { sheets[n] = fakeSheet(n, [[]]); return sheets[n]; }
    }) },
    ScriptApp: {
      getProjectTriggers: () => triggers.slice(),
      deleteTrigger: (t) => triggers.splice(triggers.indexOf(t), 1),
      newTrigger: (fn) => {
        const t = { getHandlerFunction: () => fn, schedule: [] };
        const b = { timeBased: () => b, onMonthDay: (d) => { t.schedule.push('day ' + d); return b; },
          atHour: () => b, everyHours: (h) => { t.schedule.push('every ' + h + 'h'); return b; },
          create: () => { triggers.push(t); return t; } };
        return b;
      }
    },
    ContentService: {}, Logger: { log() {} }, console: { log() {} },
    Utilities: { formatDate: (d) => d.toDateString(), sleep() {} },
    UrlFetchApp: {
      fetch: (url, opts) => {
        const site = url.startsWith('https://content.guardianapis.com/') ? 'guardian'
          : url.startsWith('https://www.googleapis.com/books/') ? 'books' : null;
        if (site) {
          calls.push({ provider: site, url });
          const out = web[site] ? web[site](decodeURIComponent(url)) : 500;
          if (typeof out === 'number') return { getResponseCode: () => out, getContentText: () => '' };
          return { getResponseCode: () => 200, getContentText: () => JSON.stringify(out) };
        }
        const chat = url.includes('api.groq.com') ? ['groq', groq] : url.includes('api.mistral.ai') ? ['mistral', mistral]
          : url.includes('openrouter.ai') ? ['openrouter', openrouter] : null;
        if (chat) {
          const gbody = JSON.parse(opts.payload);
          calls.push({ provider: chat[0], model: gbody.model, body: gbody });
          const out = chat[1] ? chat[1](gbody, gbody.model) : 500;
          if (typeof out === 'number') return { getResponseCode: () => out, getContentText: () => '' };
          const content = typeof out === 'string' ? out : JSON.stringify(out);   // a string simulates messy output
          const t = JSON.stringify({ choices: [{ message: { content } }] });
          return { getResponseCode: () => 200, getContentText: () => t };
        }
        const model = (url.match(/models\/([^:]+):/) || [])[1];
        const body = JSON.parse(opts.payload);
        calls.push({ provider: 'gemini', model, body });
        if (!gemini) return { getResponseCode: () => 500, getContentText: () => '' };
        const reply = gemini(body, model);
        if (typeof reply === 'number') return { getResponseCode: () => reply, getContentText: () => '' };
        const text = JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(reply) }] } }] });
        return { getResponseCode: () => 200, getContentText: () => text };
      }
    }
  };
  const calls = [];
  const triggers = [];
  const dir = path.join(__dirname, '../apps-script');
  const src = ['Cleaning.gs', 'Api.gs', 'Librarian.gs', 'Releases.gs'].map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
  const exposed = ['handle_', 'parseGuardianReview_', 'genresOf_', 'updateRecentReleases_', 'releaseShortlist_',
    'readReleases_', 'setupRecentReleases', 'releasesBackfillTick', 'monthLabel_'];
  const api = new Function(...Object.keys(env), 'module',
    src + '\nreturn {' + exposed.map((n) => n + ': ' + n).join(', ') + '};')(...Object.values(env), undefined);
  return { handle: api.handle_, fns: api, sheets, calls, props, triggers };
}

const HEADERS = ['Title', 'Author', 'Rating', 'Commentary', 'Status', 'Added', 'Updated', 'Needs attention'];
module.exports = { makeBackend, HEADERS };
