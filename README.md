# Our Reading Library

A small installable web app for Nick and Sophie to log the books they read and ask a friendly "librarian" for recommendations. Data lives in a private Google Sheet; a Google Apps Script web app is the backend.

- `apps-script/` – code you paste into the Sheet's Apps Script editor
- `docs/SETUP.md` – step-by-step setup instructions
- `index.html`, `app.js`, `app.css` – the app (served by GitHub Pages); `manifest.webmanifest`, `sw.js` and `icons/` make it installable
- `tests/` – run `node tests/cleaning.test.js`, `node tests/api.test.js`, `node tests/librarian.test.js` and `node tests/releases.test.js`; `node tests/mock-server.js` runs the app locally with sample data

No secrets or reading data are stored in this repository.
