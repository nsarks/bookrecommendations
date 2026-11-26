# Setup guide

Each stage adds a section here. Do them in order.

## Stage 1: Tidy the Sheet and add Nick's tab

What this does: renames your existing tab to **Sophie (original backup)** and leaves it untouched, builds a new tidied **Sophie** tab from it, adds an empty **Nick** tab, a hidden **Meta** tab (remembers when each of you last chatted with the librarian), and a **Setup report** tab listing every change.

New columns are added on the right: **Added**, **Updated** (so the librarian can spot books added since your last chat) and **Needs attention** (e.g. "Missing rating").

1. Open the Google Sheet **My Reading Library** on a computer.
2. Menu: **Extensions → Apps Script**. A new tab opens with a file called `Code.gs`.
3. Rename `Code.gs` to `Cleaning` (click the three dots next to it → Rename) and replace its contents with everything in [`apps-script/Cleaning.gs`](../apps-script/Cleaning.gs).
4. Click **+** next to *Files* → **Script**, name it `Setup`, and paste in [`apps-script/Setup.gs`](../apps-script/Setup.gs).
5. Click the 💾 save icon.
6. In the toolbar's function dropdown choose **setupLibrary**, then click **Run**.
7. Google will ask for permission the first time:
   **Review permissions → choose your account → Advanced → Go to (project name) (unsafe) → Allow.**
   "Unsafe" only means Google hasn't reviewed a script you wrote yourself. It only gets access to this one spreadsheet.
8. Go back to the Sheet. You should see a toast saying *Setup complete*, and tabs **Sophie**, **Nick**, **Sophie (original backup)** and **Setup report**.
9. Open **Setup report** and look at the *Needs attention* list at the bottom. Fill in any missing ratings directly in the **Sophie** tab, then clear that row's *Needs attention* cell.

If setup stops partway with an error, just run it again: it carries on from the untouched backup. Any half-built Sophie tab from a failed run is renamed "...(failed setup, safe to delete)" rather than deleted.

Once you're happy you can delete **Setup report** (and later, the backup).

**To fix a misspelt title the script doesn't know about**, just edit it in the Sheet. The list of known fixes is at the top of `Cleaning.gs` (`TITLE_FIXES`, `AUTHOR_FIXES`).

## Stage 2: The backend (Apps Script web app)

The backend is the only thing allowed to touch your Sheet. The app talks to it over the internet, and every request must carry your passcode.

### 2a. Add the code
1. In the Sheet: **Extensions → Apps Script**.
2. Click **+** next to *Files* → **Script**, name it `Api`, and paste in [`apps-script/Api.gs`](../apps-script/Api.gs). Save.
   (You should now have three files: `Cleaning`, `Setup`, `Api`.)

### 2b. Store the passcode (never in the code)
1. Left sidebar: ⚙️ **Project Settings**.
2. Scroll to **Script Properties → Add script property**.
3. Property: `PASSCODE` · Value: your passcode. **Save script properties.**
   Tip: a short phrase is better than a 4-digit PIN, e.g. `ginger-bookshelf-42`.

### 2c. Check it works (before going online)
1. Back in the editor (`< >` icon), open `Api`, choose **testBackend** in the function dropdown, click **Run**.
2. Open **Execution log** at the bottom. You should see:
   - *Wrong passcode (should fail)* → `"ok":false`
   - *Sophie list* → a count of about 127
   - *Add test book* → `"created":true`
   - *Same title, different spacing* → `"created":false` (proves duplicates are caught)
   - *Delete test book* → `"deleted":true`
   
   Your Nick tab is left empty afterwards.

### 2d. Put it online
1. Top right: **Deploy → New deployment**.
2. Click the ⚙️ next to *Select type* → **Web app**.
3. Description: `v1` · **Execute as: Me** · **Who has access: Anyone**.
   ("Anyone" is needed so the phones can reach it without signing in to Google. The passcode is what keeps strangers out, and the script runs as you so the Sheet itself stays private.)
4. **Deploy**, approve permissions if asked, then **copy the Web app URL** (ends in `/exec`).
5. Paste that URL into a browser tab. You should see `{"ok":true,"app":"Our Reading Library","message":"Backend is running."}`.

Keep the URL somewhere handy (e.g. a note on your phone). It isn't secret like the passcode, but don't post it publicly.

**Whenever the backend code changes later:** **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy.** This keeps the same URL.

### 2e. Make the repository public (for GitHub Pages)
On GitHub: the repo → **Settings → General →** scroll to **Danger Zone → Change visibility → Make public.** Nothing personal is stored in the repo: your books live in the Sheet and the passcode lives in Script Properties.

## Stage 3: Put the app online (GitHub Pages) and try the Library

Do Stage 2 first. You need the backend's `/exec` address and your passcode.

### 3a. Turn on GitHub Pages
1. On GitHub, open the repository → **Settings → Pages** (left sidebar).
2. Under **Build and deployment → Source**, choose **Deploy from a branch**.
3. Branch: **`main`**, folder **`/ (root)`** → **Save**.
4. Wait a minute or two and refresh. The page shows **"Your site is live at https://nsarks.github.io/bookrecommendations/"**.


### 3b. Try it on your phone
1. Open **https://nsarks.github.io/bookrecommendations/** in Chrome.
2. **Backend address:** paste the Web app URL from Stage 2 (ends in `/exec`). **Passcode:** yours. Tap **Connect**.
3. Choose **Sophie** or **Nick**. You should see the shelf, with search and the Read / TBR / Stopped Reading chips. Tap a book to see its details. A ⚑ marks books that need attention, such as a missing rating.

The phone remembers the address, passcode and chosen person. Use **switch user** to change person, and ⚙︎ to change the connection.

### Trying it locally (optional, for developing)
`node tests/mock-server.js`, then open http://localhost:8080 and use backend address `http://localhost:8080/exec` with passcode `test`. This uses made-up sample books, not your Sheet.

## Stage 4–5: Adding, updating and managing books

Nothing to set up for the app itself: GitHub Pages updates on its own a minute or two after each push. If your phone shows an old version, pull down to refresh.

**Backend update (Author is now optional):** paste the latest [`apps-script/Api.gs`](../apps-script/Api.gs) over your `Api` file, save, then **Deploy → Manage deployments → ✏️ Edit → Version: New version → Deploy**. The `/exec` address stays the same.

## Stage 6: The librarian (Recommend tab)

You should already have `GEMINI_API_KEY` in Script Properties (free tier, no billing).

### 6a. Update the backend code
1. In Apps Script, paste the latest [`apps-script/Api.gs`](../apps-script/Api.gs) over your `Api` file.
2. **+ → Script**, name it `Librarian`, paste in [`apps-script/Librarian.gs`](../apps-script/Librarian.gs). Save.
   You should now have four files: `Cleaning`, `Setup`, `Api`, `Librarian`.

### 6b. Check the key and pick a model
1. Open `Librarian`, choose **testGemini** in the function dropdown, **Run**. Approve the new permission ("connect to an external service": that's the call to Gemini).
2. The **Execution log** shows the Flash models your key can use, the order the librarian will try them in, and a one-line test reply saying which model answered.
3. To prefer a particular model, add a Script Property `GEMINI_MODEL` with its exact name from that list (e.g. `gemini-3.8-flash`). If it's busy or unavailable, the librarian tries `gemini-3.7-flash`, then `gemini-3.5-flash` (at most 3 requests per tap). After free-limit errors it pauses for a minute. Not sure which model to use? Run **diagnoseGemini** in the `Librarian` file: it tests each model and suggests one.

### 6c. Redeploy
**Deploy → Manage deployments → ✏️ → Version: New version → Deploy.** Same address as before.

### 6d. Try it
On your phone, pull down to refresh, open **Recommend**, optionally type a steer, and tap **Recommend**. It usually takes 5–20 seconds.
- Each recommended book has **Add to TBR**.
- The last answer is remembered on the phone until you ask again.
- After each chat the librarian remembers the time, so next time it can comment on books added since.
- If any of your books have no author, the librarian fills it in and marks the row "Author filled in by the librarian, please check".

**Free-tier limits:** if you see "The librarian is a little busy", you've hit the free per-minute or daily limit. Wait a minute (or until tomorrow) and try again. Nothing is ever charged.

**Optional:** `testRecommend` in the `Librarian` file runs a full recommendation for Sophie and logs it. Note that it counts as a chat (it updates the last-chat time).

### 6e. OpenRouter as the main librarian (free models, no card)
Gemini's free Flash models were overloaded and at times refused access, and Mistral's API now needs a paid plan. So the librarian asks **OpenRouter's free models** first (a free Mistral model, then a free Llama 70B), then **Groq** if you've added a key, and uses Gemini as the last backup.
1. Go to **openrouter.ai** and sign in (e.g. with Google). Don't add credits or a card.
2. Optional but recommended: **Settings → Privacy**. Free models may only be available if you allow providers that can log or train on prompts; leave the defaults unless testOpenRouter says no free models are allowed.
3. **Keys → Create Key**, name it `reading-library`, leave the credit limit empty, copy the key (shown once).
4. Apps Script → ⚙️ **Project Settings → Script Properties**: add `OPENROUTER_API_KEY` = your key. Save.
5. Paste the latest [`apps-script/Librarian.gs`](../apps-script/Librarian.gs) over your `Librarian` file and save.
6. Run **testOpenRouter**. The log lists the free models, the order they'll be tried, and a test hello.
7. Redeploy: **Deploy → Manage deployments → select it → ✏️ → New version → Deploy.**

Optional settings (Script Properties):
- `OPENROUTER_MODEL`: a free model from the testOpenRouter list (ends in `:free`) to try first.
- `LLM_ORDER`: default `mistral,openrouter,groq,gemini`; services without a key are skipped.
- `GROQ_API_KEY`: Groq's free tier works from Apps Script. With a key it's tried after OpenRouter (default model `openai/gpt-oss-120b`; set `GROQ_MODEL` to change it). Run **testGroq** to check it.
- `MISTRAL_API_KEY` still works if you ever get one.

Free OpenRouter models have a small daily allowance (plenty for two people) and the list of free models changes from time to time. If the preferred ones disappear, run testOpenRouter and set `OPENROUTER_MODEL` to one from the list.

## Stage 7: Install it on both phones

The app now has its own icon, opens full screen like a normal app, and opens instantly with your last saved list even without signal. (Adding books and asking the librarian still need a connection.)

### On each Android phone (Chrome)
1. Open **https://nsarks.github.io/bookrecommendations/** in **Chrome** (VPN off is simplest).
2. If you haven't already on this phone: paste the backend `/exec` address and the passcode, tap **Connect**, and choose your name.
3. Tap Chrome's **⋮** menu (top right) → **Add to home screen** → **Install** (it may say **Install app**). Chrome sometimes offers an "Install" banner at the bottom instead; that does the same thing.
4. You'll get an **Our Library** icon on your home screen (a little bookshelf). Drag it wherever you like.
5. Open it from the icon. It opens full screen, no address bar.

The phone remembers the connection and who's reading. Sophie does this on her phone and picks **Sophie**; Nick on his and picks **Nick**.

### Updates
When I change the app, it updates itself the next time it's opened with a connection. If something looks out of date, close the app fully (swipe it away from recent apps) and open it again.

### If something goes wrong
- **"So sorry…trouble reaching your library"**: no connection, or the backend isn't reachable. Try again with signal.
- **Wrong passcode**: tap ⚙︎ at the top and re-enter it.
- **To remove the app**: long-press the icon → **Uninstall** (your books are safe in the Sheet).

## Stage 8: Newer books (Recent Releases)

The language models only know books up to about the end of 2023 (Groq's gpt-oss-120b goes to mid-2024). This stage adds a **Recent Releases** tab to the Sheet, filled with real, checked books published since January 2024, and a fourth **New Release** pick to every recommendation.

Where the books come from:
- **The Guardian's book reviews**, month by month (a UK source, so mostly books published here). Round-ups and children's books are skipped, and at most 60 books are kept per month.
- **New books by authors either of you scored 8 or more**, checked once a month.

Every book is looked up in **Google Books (UK)** before it goes in the tab. If Google Books can't find that title by that author it's left out, and so is anything first published before 2024 (such as a reissued classic). The librarian picks its New Release only from the tab, and the app shows the tab's own title and author, so it can't invent one.

Once a month the librarian also works out each of your **taste profiles** (the genres you love and the ones to avoid). These are used to choose which 30 recent books it sees each time you ask.

### 8a. Get a Guardian key (free)
1. Go to **https://open-platform.theguardian.com/access/** and choose the free **developer key**.
2. Fill in the form (e.g. "Personal, non-commercial reading app for two people"). The key arrives by email.

### 8b. Get a Google Books key (free, no billing)
1. Go to **https://console.cloud.google.com/** and pick a project. The one Google AI Studio made for your Gemini key is fine.
2. **APIs & Services → Library**, search for **Books API** → **Enable**.
3. **APIs & Services → Credentials → Create credentials → API key**. Copy it.
4. Recommended: click the new key → **API restrictions → Restrict key → Books API** → Save.

### 8c. Add the keys and the code
1. Apps Script → ⚙️ **Project Settings → Script Properties**: add `GUARDIAN_API_KEY` and `GOOGLE_BOOKS_API_KEY`. Save.
2. **+ → Script**, name it `Releases`, paste in [`apps-script/Releases.gs`](../apps-script/Releases.gs).
3. Paste the latest [`apps-script/Librarian.gs`](../apps-script/Librarian.gs) over your `Librarian` file. Save.

### 8d. Check the keys
Open `Releases`, choose **testRecentReleases**, **Run**. The log shows how many Guardian book reviews there were last month and checks the first 8 against Google Books (found, or "would be left out"). Nothing is saved.

### 8e. Start collecting
1. Choose **setupRecentReleases**, **Run**. Approve the new permission: it asks to run while you're away, which is what the timers need.
2. It creates the **Recent Releases** tab and two timers: one **hourly**, which collects the backlog since January 2024, and one on the **2nd of each month**, which adds the month just gone.
3. The backlog takes **2–4 days**, because Google Books allows about 1,000 free lookups a day. You can watch the tab fill up. Once it's done, the hourly timer removes itself.
4. To see progress or errors: **Executions** (left sidebar) shows each run's log.

### 8f. Redeploy
**Deploy → Manage deployments → ✏️ → Version: New version → Deploy.** Then pull down to refresh the app.

You'll now get a fourth card, **New Release**, with when it was published and a link to the Guardian review. Recent books can also turn up as Safe Bets or Wildcards. Until the tab has books in it, the librarian works exactly as before, with three picks.

Optional settings (Script Properties):
- `RELEASES_SINCE`: the first month to collect, default `2024-01`.
- `RELEASES_PER_MONTH`: the most reviewed books kept per month, default `60`.
- `RELEASES_SHORTLIST`: how many recent books the librarian sees each time, default `30`.

Good to know:
- **Deleting a row** from the tab is fine. Reviewed books won't come back, though a book by a loved author might be added again next month.
- **Taste profiles** are kept in Script Properties as `TASTE_Sophie` and `TASTE_Nick`. To rebuild them now, delete `RELEASES_EXTRAS` and run **updateRecentReleases**.
- **To start again from scratch:** delete the tab and the `RELEASES_NEXT` and `RELEASES_EXTRAS` properties, then run **setupRecentReleases**.
