# Holiday Trivia

A second, completely separate copy of the Christmas Trivia app (v1) with a new question set
(source of truth: the "Christmas Trivia Night v2: Question Set" doc). Players answer on a phone or
computer, scores live in a Google Sheet, and the host runs the answer reveal and awards from `host.html`.
Individuals only, no teams.

**v2 shares nothing with v1.** Different folder, git repo, package name, Google Sheet and Apps Script
project, `/exec` URL, GitHub Pages site, and browser storage keys (see "Isolation" below).

## What is different from v1

| | v1 | v2 |
|---|---|---|
| Title | Christmas Trivia | **Holiday Trivia** (page titles, headers, PDFs, README) |
| Round 2 | The Reason for the Season | **Cold Hard Facts** (winter nature and science). Six multiple-choice questions, correct answers A, D, B, C, B, C, each with a ½-point fun-fact bonus. Max 9 points. Award: "Snow-It-All" |
| Round 4 | Movies | **Reel Deal**. Q4 is the *A Christmas Prince* question (Aldovia, bonus: Rose McIver), same as v1 |
| Round 6 | Emoji strings from the old doc | The v2 doc's emoji strings |
| Closing section | One "Bonus Round" (Bethlehem, PA) | **Two bonus questions**: Bonus Question 1 (Oh Little Town of Bethlehem (PA), ½ bonus) and **Bonus Question 2: The Twelve Days of Christmas**, worth **5 points**, answer 364 |
| Tiebreakers | Not used | Not in the doc or the app: no tiebreaker questions or slides. Ties still share a place and the full prize |
| Intro and welcome text | v1 wording | Say "six rounds and two bonus questions", 1 point per question, ½ bonuses, Bonus Question 2 worth 5 points |
| Announcement text | "Sunday, December 6" | Uses the **Game date** in the sheet's v2 Config tab, or "after the deadline" if it is blank |

Everything else is v1: styling, layout, slides, scoring rules, timer and deadline lock, answer reveal,
bonus handling, Name That Tune clip playback, review queue, leaderboard, host picks, winner overrides,
PDF exports. The eight v1 clips are reused (`public/clips/`); swap them if you want different songs.

Order of play: 1 Santa Lore, 2 Cold Hard Facts, 3 Around the World, 4 Reel Deal, 5 Name That Tune,
6 Emoji Christmas Specials, then Bonus Questions 1 and 2.

The doc's "Timing" (intro, halftime, wrap-up minutes) and "teams of 3-4 / captain submits" lines describe a live
team night. This app is individual and asynchronous, so those lines are not turned into slides.

## Isolation from v1

| Thing | v1 | v2 |
|---|---|---|
| Folder | `christmas-trivia/` | `christmas-trivia-v2/` |
| Package name | `christmas-trivia` | `holiday-trivia` (2.0.0) |
| Git | `christmas-trivia` repo | its own repo (suggested name: `holiday-trivia`) |
| localStorage | `trivia.cache.*`, `trivia.token.*`, `trivia.name` | `v2.trivia.cache.*`, `v2.trivia.token.*`, `v2.trivia.name` |
| sessionStorage | `trivia.host` | `v2.trivia.host` |
| Sheet tabs | Players, Answers, Scores, Config, Host picks | `v2 Players`, `v2 Answers`, `v2 Scores`, `v2 Config`, `v2 Host picks` |
| Sheet menu | Trivia | Trivia v2 (the sheet menu keeps the v2 label) |
| Backend | v1 Apps Script project and `/exec` URL | **a new Apps Script project in a new Google Sheet** and its own `/exec` URL |
| Dev server | port 8080, `dev/data.json` | port 8081, `dev/data-v2.json` |

The v2 `public/config.js` ships with a placeholder, not v1's URL. **Do not paste the v1 `/exec` URL into v2.**

## Layout

```
public/            static site: index.html (players), host.html (host), clips/
apps-script/       Code.gs = the Google Sheets backend (generated), store.gs.js = its hand-written part
lib/               match.js, scoring.js, core.js: all rules, shared by tests, dev server and Apps Script
questions-source.md  the v2 question doc as Markdown (input)
questions.json     full key (generated); public/questions.public.json has every answer stripped
scripts/           build-questions.js, build-apps-script.js
dev/server.js      local server that stands in for the sheet
test/              unit tests, Apps Script simulation on a mock sheet, browser e2e
```

## How it fits together

Players load `public/questions.public.json` (no answers). Every save goes to the Apps Script web app, which
scores it with the answer key bundled *inside the script* and writes a row to the sheet. The host page signs in
with the passcode from the sheet's `v2 Config` tab and gets the key and everyone's scores back, so the key never
ships to players. Final score = host pick, else **Reviewed**, else **Auto**.

## Run it locally

```
npm run build        # questions.json, public/questions.public.json, apps-script/Code.gs
npm run dev          # http://localhost:8081 (host passcode "santa"; DEADLINE=..., GAME_DATE=..., HOST_PASSCODE=... env vars)
npm test             # rules + Apps Script simulation on a mock sheet
npm run test:e2e     # real browser flow (needs `npm i -D playwright`)
```

## Deploy v2 (its own sheet, script and site)

1. `npm run build`.
2. Make a **new** Google Sheet (not the v1 one). **Extensions > Apps Script**, paste `apps-script/Code.gs`, save.
3. Run `setup` once and authorise. It creates `v2 Players`, `v2 Answers`, `v2 Scores`, `v2 Config`, `v2 Host picks`.
4. In `v2 Config` fill in Deadline, Game date (text shown to players) and Host passcode.
5. **Deploy > New deployment > Web app**: Execute as *Me*, access *Anyone*. Copy the `/exec` URL.
6. Put that URL in `public/config.js` as `apiUrl`, commit, and publish `public/` on its own GitHub Pages site.
7. Players open `index.html`. You open `host.html`. Keys: Right/Space next, Left previous, `R` review, `W` winners,
   `L` leaderboard, `A` answers (credit and funny marks).

To change a question or accepted spelling: edit `questions-source.md` or the `ACCEPT` table in
`scripts/build-questions.js`, rebuild, paste the new `Code.gs`, and **Deploy > Manage deployments > Edit > New version**.
**Trivia v2 > Clear all players and answers** wipes the test data before game night.

## Scoring as built

* 1 point per question. Bonus parts are separate ½ items. Multi-part questions (Home Alone burglars) are ½ per part, any order.
* **Name That Tune** is scored as in v1: 1 for the title, ½ artist, ½ composer (2 per clip). The v2 doc's Round 5 intro still
  says "half a point for the title, half for the artist or composer"; that line is the old doc wording, so v1's three-field scoring
  was kept. To follow the doc literally, change the tune points in `parseTune` and `lib/scoring.js`.
* **Bonus Question 2** is one text answer worth 5 points ("364", or "three hundred sixty-four").
* Text matching ignores case, punctuation, accents, "the" and a leading "a". One or two typos are tolerated by length,
  never for numbers. Near-misses are auto-credited **and** queued for review. Anything else non-blank goes to the queue with no credit.
* Around the World Q6 (St. Lucia): Sweden = 1, Norway/Denmark/Finland = ½.
* Round winner +20 (round total > 0). Overall 1st/2nd/3rd +50/+40/+30. Ties share a place and each gets the full prize
  (ranking 1, 1, 3). Prize points never change the ranking. A player can win only one award (overall places first).
  The Bonus Questions count toward the total but have no round award.
* Players never see answers, scores or the leaderboard.

## Host tools

* **Review** (`R`): near-miss answers grouped by question, with Accept all / Reject all.
* **Winners** (`W`): override who wins any award, and export the deck as PDF (full deck or awards only).
* **Leaderboard** (`L`): host-only table of every player.
* **Answers** (`A`): give any answer custom credit, or mark it 😂 for the "Answers that made me laugh" slide.
  Saved only in the `v2 Host picks` tab; the answers tab is never edited.
* Players can save their own answers as a PDF from the sidebar or the last screen.

## Open items

1. **Placeholders:** Round 2's colour (ice blue `#A9C7D6`) and award name ("Snow-It-All") are my picks; change them in `ROUNDS` in `scripts/build-questions.js`.
2. **NORAD (Santa Lore Q4)** has no bonus question: the doc gives a bonus answer ("Colonel Harry Shoup") but no bonus question text.
3. **Clips:** the doc says the clips are in Larisa's Drive. v2 reuses the v1 clips; confirm they do not give the titles away.
4. **Deadline and game date** are set in `v2 Config`.
5. The last emoji of Round 6 Q3 had a stray duplicated keycap character in the doc; it is a single 3️⃣ here.

* **Award titles can be renamed from the host screen**: press **W** (Winners), then **Rename title** on any round or overall award. Blank restores the original. Titles are saved in the sheet with the winner overrides.

* **Clip 6** is "Last Christmas" by Wham! (composer George Michael). Replace `public/clips/clip-6.mp3` with that audio; the file name must stay `clip-6.mp3`.
