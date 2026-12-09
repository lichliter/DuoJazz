# DuoJazz

A browser app for learning jazz licks — from visual learning to notation reading to playing by ear across all 12 keys. Built with plain HTML, CSS, and JavaScript, Web Audio, and Verovio notation rendering.

## Run locally

From the repository root, with Node.js 22+ installed (and Python 3 optional):

```bash
npm start
# open http://127.0.0.1:4173/ (Node dev server with no-store caching & SSE live reload; set DEV_RELOAD=0 to disable reload)
```

There are no npm dependencies to install and no build step. The Supabase browser SDK is vendored at version 2.119.0 in `js/vendor/`, with its license. Alternatively, serve the repository with `npm run start:python` (`python3 -m http.server 4173 --bind 127.0.0.1`).

```bash
npm test              # fast single-isolate suite: node --test --experimental-test-isolation=none js/*.test.mjs
npm run test:watch    # re-run on edits
npm run test:isolated # default isolated-process Node runner
npm run test:exhaustive # full Cartesian test sweep (DUOJAZZ_EXHAUSTIVE=1)
npm run lint          # syntax check + oxlint (when installed) + precache check (`tools/check.mjs`)
npm run release       # auto-bump `?v=` queries for changed assets and update `js/version.js` + `precache.js`
npm run verify        # run browser verification suite via `tools/verify-all.mjs` (optional script names, e.g. `guest`)
npm run new-lick -- --id my-lick --name "My Lick" --key F --quality minor
```

Optional local git pre-commit hook (runs syntax/lint checks on staged JS and flags missing precache updates):

```bash
git config core.hooksPath .githooks
```

Microphone access needs localhost or HTTPS and a user gesture. Notation (Verovio 6.3.0), fonts, and instrument samples are served locally. After the first online visit finishes installing the service worker, the app can reopen and practice offline, including under a deployment subdirectory. Returning users can access their saved account’s local progress even if its access token has expired; sign-in and cloud sync require connectivity. Offline sign-out removes the local session. Progress sync retries on reconnect. Browser storage eviction or clearing site data requires another online visit.

The PWA manifest supports installation from the browser. Service-worker releases install atomically and activate after old app tabs close, avoiding mixed versions during practice. After any app/asset change, run `npm run release` (or `npm run precache` / `node tools/generate-precache.mjs` if `?v=` queries do not need bumping) and commit `precache.js`; its content hash versions each release. The worker caches only the listed static assets, never account API responses.

## Project layout

- `index.html`, `css/`, `js/` (`js/licks/` for custom lick definitions) — application, music engine, practice flow, audio, and pitch detection.
- `js/*.test.mjs` — Node.js test suite, also run by GitHub Actions on Linux.
- `fonts/`, `icons/`, `manifest.webmanifest` — bundled fonts and installable web app assets.
- `sound/` — bundled instrument samples, manifest, and [sample credits](sound/CREDITS.md).
- `gallery.html` — UI gallery; `sound.html` — developer-only backing A/B comparison.
- `DuoJazz.pen`, `images/`, `references/`, `tools/` (including `tools/lib/browser-harness.mjs`) — design, notation reference material, and zero-dep dev/verify scripts.
- `.githooks/` — optional pre-commit hook wrapping `tools/check.mjs --staged --precache`.

See [AGENTS.md](AGENTS.md) for contributor and coding-agent guidance.

In Cursor Agent chat, run `/quality-pass` for a focused robustness review, or supply a scenario such as `/quality-pass stopping a lesson while the microphone starts`. Two reviewers trace separate paths, then the coordinating agent reproduces and fixes one confirmed failure. The [command](.cursor/commands/quality-pass.md) includes the regression, review and release checks.

## Practice and review links

- `/?screen=home`
- `/?screen=home&demo=path`
- `/?screen=setup&lesson=learn-lick`
- `/?screen=session&lesson=learn-lick&card=play`
- `/?screen=session&lesson=integrate-minor-home&card=play`
- `/?screen=wrapup&lesson=learn-lick&keys=fourths&demo=grades`
- `/?screen=home&demo=medal`
- `/?screen=session&lesson=learn-lick&card=play&mic=denied`

Lessons use New-simple sampled piano, bass, and ride kit for backing. Every lick demo uses sampled piano, regardless of the selected instrument, with a short natural release tail and synth fallback. Source credits and conversion details are in `sound/CREDITS.md`. Demo progress links show temporary previews only; they never replace saved progress.

## Music

Source reference: [Essential Jazz Vocabulary Workbook — Bass Clef](references/workbooks/essential-jazz-vocabulary-bass-clef.pdf), supplied by the user. See the [workbook reference notes](references/workbooks/README.md) for attribution and the intended practice structure.

Recognizable **Cry Me a River** minor cell (`9–1–5–♭3–2–1`, one bar) over the **opening eight bars of Autumn Leaves** in concert G minor:

`| Cm7 | F7 | B♭maj7 | E♭maj7 | Am7♭5 | D7 | Gm6 | Gm6 |`

Chart variant: Ultimate Guitar `autumn-leaves-chords-4419731` (jbpicon, key Gm, capo none, Verse 1). Tonic bars are Gm6 as on that chart. This is not the tune’s head, and it is not DuoJazz `iivi-cry-me-enclosure`.

Two ways to use the same cell:

1. **Minor home** — minor-tonic shape on the i6 arrival (bar 7).
2. **Altered dominant** — the same cell a major third down over V7 (bar 6), then a composed resolution into i.

Application copy (shape, target chord, door) is derived from the current concert key. It is not hard-coded to G minor.

## Lesson flow

Open **My Rotation** from the banner to switch between your licks and charts. Scales and Chord Tones stay pinned at the start of every lick rotation, with Scales first. First-time players start on Scales. Returning players resume their saved selection. The last path in your rotation leads to **Explore licks**, where category tiles open lick cards with notation and **Play**. **Browse charts** offers an alphabetical list with search. Use **Add** to enroll, **Open** to start practice, and the item menu in My Rotation to remove a lick. Both lists save to the signed-in account and restore across devices. Profile contains account details and settings.

**Scales** has four sections. Major, Natural minor, Harmonic minor, and Melodic minor each offer Learn with notation and Master from memory. Play eight ascending quarter notes from the tonic to the octave in each selected key. For example, C melodic minor runs C–D–E♭–F–G–A–B–C. Master all four scales from memory in the same key to earn credit for that key.

**Chord Tones** follows Scales with four sections covering Major 7, Dominant 7, Minor 7, and Half-diminished. Each section has Learn with notation and Master from memory across the selected keys. The staff chord symbol and accompaniment use that section's chord quality. Answer by playing the root, third, fifth, and seventh on your horn. A key is mastered after passing all four qualities without revealing notes. Other lick modules group Learn and Master under **Practice**, with applications under **Integrate**.

The following thirty modules come from Essential Jazz Vocabulary. **Minor Rise and Return**, Brian’s six-eighth-note phrase (B♭–C–D♭–E♭–C–B♭), follows them with Learn, Master, and a Minor home integration application. Minor home offers matching chart passages and an eight-bar minor vamp. Each module has a winding path of record-sleeve lesson nodes. Tapping a sleeve starts its lesson using the current settings:

1. **Learn the lick** — play the isolated phrase with notation visible.
2. **Master the lick** — play the phrase from memory across the selected keys; Show notes is available when needed.
3. **Integrate** — practice the lick in a tune over looping backing. These lessons are ungraded.

**Lotus-inspired** follows as module 34: Brian’s simplified adaptation of Shaun Martin’s *Lotus* (approximately 1:28), not an exact transcription. In F minor it is E–F–G–A♭–G–F–E–G–F–C. Three eighth-note pickups start on & of 3: E on &3, F on 4, G on &4, then A♭ on beat 1 of the first full bar. The durations are three eighths, a quarter, three eighths, and three quarters, followed by 2½ beats of rest to complete the two full bars. The final C is below the opening E. Learn uses Fm(maj7) backing; Minor home and V → minor offer original practice examples and matching Autumn Leaves passages. Chart matching excludes explicit minor-seventh backing for the main phrase and requires its full sounding duration. See the [musical contract](references/lick-drafts/lotus-inspired.json) and reusable [Lick Builder skill](.agents/skills/lick-builder/SKILL.md).

**South of the River** follows as module 35. Learn, Master, and Integrate use a half-time version of Brian’s G-minor adaptation of Tom Misch’s *South of the River*. The `E–F–A–C` eighth-note sextuplet spans beats 1–2 in 4/4. Keep the sextuplet even. The eighths follow the Swing eighths setting, with `A–B♭–D–F` on beats 3–4 and `D–E♭–G–B♭–D–D♭–C–B` across bar 2. The half-note `B♭` lands on bar 3 beat 1 over Cm7. The backing is `| Gm7 | Gm7 | Cm7 |`. Integrate uses the same rhythmic phrasing for the full lick and both building blocks. Chart placements need enough compatible harmony for the whole phrase. See the [musical contract](references/lick-drafts/south-of-the-river.json).

The **Building blocks** links open **Sextuplet Run** (bar 1) and **Chromatic Landing** (bar 2 plus the B♭ resolution). Each has its own Learn, Master, and integrations. Sextuplet Run learns in B♭ major, hearing B♭maj7 → E♭maj7 over a B♭maj7 vamp. Its integration examples place that shape over E♭ Lydian, C Dorian, and F dominant/sus as well. Chromatic Landing learns over an A♭maj7 vamp, opening with G–A♭–C–E♭ and landing on E♭ on bar 2 beat 1. Its ii → V integration in Autumn Leaves plays the same phrase over Cm7 → F7 with the cue “Think A♭.” Both blocks use the instrument’s normal register selection and can be added individually in Explore licks.

Practice sleeves represent harmonic applications, such as **Minor home** or **Altered dominant**. Selecting one opens matching **Charts in My Rotation**, with other matching charts listed under **Suggested charts**. The rotation section offers **Choose charts** in its header, including when empty. Use **Version** for different starting degrees or forms of the cell. Choose a chart to practice that version at a matching passage. **Practice workbook example** is also available, including when no chart fits. Notation and demo playback use only the selected application and version.

**Charts** follows the same sections: **Practice** contains the three chord-tone modes, and **Integrate** contains the licks in My Rotation with a **Manage** action:

- **Learn** shows the full chord chart, highlights the current change, and shows its four notes on the staff. With Auto on, play four notes in time with the backing. A ding confirms the pass and the next chord starts on the next downbeat. Missed chords repeat at tempo. Turn Auto off to work at your own pace.
- **Practice** shows chord symbols with the notes hidden. With Auto on, a ding confirms each correct chord and the next change starts on the next downbeat. Missed chords repeat at tempo. Turn Auto off to work at your own pace. Show notes is available when needed.
- **Master** gives a count-in and plays the full chart once at the selected tempo. Play four structural chord tones per change, with quarter notes for full-bar chords and eighth notes for half-bar chords, following the swing setting. Both chord symbols and notes stay hidden. A ding confirms each fully correct bar, and the band keeps going through mistakes. The pitch-and-timing grade and per-bar results appear at the end. An overall score of 80% passes. Stopping, leaving, or interrupting a run cancels it without a grade. Previous per-chord progress remains under Practice.

Tap a lick to see only its supported applications and versions for that chart, including the matching bars. When none fit, the picker explains that there is no supported match. **Manage** beside **Integrate** opens the library picker. **View Chart** opens a bottom drawer with the chart name, a key dropdown, and the chord grid; changing the key also transposes both chord-tone exercises and lick applications. Learn and Practice completion require every chord; skips do not award progress. Sixth, diminished, suspended, and altered-fifth chords keep their defining tones; extensions use the structural four tones.

Existing favorites and items with saved progress join My Rotation. A removal keeps your progress. Signed-in enrollment uses the existing per-item settings journal and guests keep their local lick and chart lists. The shared picker lives in `js/library-ui.js`. Scale exercises are generated in `js/scales.js`, and chord-tone exercises in `js/chord-tones.js`.

Both pages of all thirty workbook licks are mapped in `js/workbook-applications.js`: 117 application contexts and 204 selectable versions, with the [page-by-page audit](references/workbooks/application-mappings.md) recording the source and interpretation. Versions keep different starting degrees and required note changes within an application. Chart matching checks root movement, chord quality, and the whole sounding phrase, including held notes and half-bar entrances. Every version also has a workbook application example; missing chart matches are never replaced with a guessed tune. The matcher lives in `js/practice-catalog.js`, registration in `js/registry.js`, and the sheets in `js/practice-ui.js`.

Open Profile from the avatar to see your account details and practice settings. Settings are global and apply to the next lesson started: instrument, default tempo, key selection and cycle, swing, and metronome. On the practice screen, tapping the BPM button in the notation toolbar opens a Tempo sheet where you can type a BPM, step with `−` / `+`, tap a tempo, or reset a custom per-lick (or per-chart) tempo override back to the global default. “Cycle through selected keys” defaults off (all keys); turn it on to choose a subset. Learn uses one key, Master cycles through the selected keys, and integration uses the tune's key. Each key has a single Play card, rather than a Learn → Play → Listen → Quiz sequence. Hear it plays a model demonstration; Record starts a graded attempt or the integration backing loop. Auto advances graded practice after a pass and retries after a miss.

Melody octave (−1 / Original / +1) moves only the model line and displayed phrase. The **Instrument** setting (default Piano) sets clef, written transposition, and register; demo playback always uses piano. Skipping a key is not a pass. Pitch observations reset at the start of every card and every take.

Lick Learn/Master and chart Learn/Practice use an ordered microphone note follower (YIN in an AudioWorklet): each target pitch must stay within ±50 cents for about 80 ms. Timing is not graded in these modes. A stable wrong pitch held for 120 ms fails the attempt; short transients are ignored. Learn, and Master or Practice after Show notes, require the displayed octave. Hidden-note exercises accept one consistent octave shift throughout the phrase. The initial eight-second no-sound timeout starts only when microphone capture is ready. Timed chart Master uses the same microphone pitch capture with a separate end-of-run pitch-and-timing grade; silence scores zero.

A key contributes to its module's medal only when Master is passed without revealing notes. Showing notes earns Learn credit instead. Bronze / Silver / Gold require 1 / 6 / 12 mastered keys. Progress and settings sync through Supabase, with the existing localStorage schemas providing an offline cache. If browser storage is blocked or full, practice continues in memory and a warning explains that changes may not survive leaving the page.

## Accounts, settings, and cloud progress

Supabase project: [DuoJazz](https://supabase.com/dashboard/project/ogttqddpizpnocrtvixi), in Brian's Org, US West.

Signed-out visitors see a dedicated email/password login screen with account creation and **View as guest**. Guest mode opens the app for the current visit without an account, including offline. Guest progress is saved on this device; Profile shows Guest and a **Log in** button that returns to the login screen. Account creation has its own screen for email and password, followed by a confirmation-email screen with resend and change-email controls. Sign-in uses the email address, which also provides the avatar initials. Password visibility and password reset are available. After sign-in, an initials-only avatar at the top right opens Profile, with account details, practice settings, and Sign out in one drawer. Signed-in accounts sync Learn and Master passes and recompute medals. Progress merges by earned key instead of replacing another device's progress. Settings and My charts sync to the signed-in account through `user_preferences`. Each changed preference is saved separately; cached defaults never overwrite values fetched from another device. Offline edits are retained in an account-specific queue and retried on reconnect, focus, and temporary failures. Existing local settings and favorites are imported into the first account on that browser only where the account has no saved value. Signing out or switching accounts clears the displayed preferences and selects the new account’s cache. Existing guest progress automatically migrates to the first signed-in account on that browser. An ownership marker prevents importing it into a second account; the original guest record remains intact for recovery. Signing out returns to the login screen and preserves the guest record; each account has a separate local cache. Local caches remain on the device after sign-out, so use a private browser session on shared devices.

Settings use an append-only local edit queue and the `save_user_preferences` RPC. Each edit has a monotonic clock (advanced beyond observed edits and the device clock) and a unique ID; the database atomically rejects older edits. Concurrent offline edits of the same preference resolve by that ordering. Rotation membership uses one boolean row per lick or chart, retaining removals so retries cannot resurrect them. Lesson settings are saved per lesson and field. Account key choices always use the current major-key schema; only legacy browser imports run the old conversion.

Earned progress also has an append-only local journal, so simultaneous tabs cannot erase passes by replacing the snapshot. Canonical key ordering and change checks keep tab synchronization quiet. Settings and progress uploads run independently, and offline sign-out clears the account in every tab on that origin.

The persistence regression checks are `js/cloud-settings.test.mjs` and `js/cloud-progress.test.mjs`. For browser coverage, serve the app and run `tools/verify-guest.mjs`, `tools/verify-account-saving.mjs`, and `tools/verify-offline-signout.mjs` with `APP_URL` and `PLAYWRIGHT_MODULE` pointing to the local app and an installed Playwright module. These use isolated browser profiles and mocked account transport or synthetic sessions; they never sign in to real accounts.

`tools/verify-review.mjs` also checks audio-context recovery, playback with damaged sample metadata, notation reuse during background sync, octave changes, and keyboard focus after removing rotation items. It uses an isolated account fixture and saves screenshots and a video in `artifacts/`.

`js/supabase-config.js` contains only the public URL and publishable key. Never add service-role keys, OAuth secrets, or database credentials to browser files. `supabase/migrations/` records the deployed schema. `practice_progress` uses insert-only records, row-level security, and owner-only SELECT/INSERT grants. `user_preferences` uses owner-only SELECT/INSERT/UPDATE policies and a `(user_id, name)` primary key. Anonymous database access is denied. Sync runs automatically after changes, on reconnect and focus, and retries failures with a capped backoff. Successful sync is silent; persistent failures appear in Profile.

### Finish production authentication

The database is provisioned. The repository’s production homepage is https://duojazz-browser-prototype.vercel.app/. `vercel.json` configures static hosting with no build step.

In [Supabase URL Configuration](https://supabase.com/dashboard/project/ogttqddpizpnocrtvixi/auth/url-configuration), set **Site URL** to `https://duojazz-browser-prototype.vercel.app/` and allow that exact URL plus `http://127.0.0.1:4173/` for local testing. Avoid wildcard production redirects. These settings cannot be changed through the connected Supabase tools used here.

Signup, resend, and password-reset requests explicitly redirect to the current app URL without query parameters or fragments. That URL must be allowed in Supabase; otherwise the service can fall back to its Site URL. Keep email confirmation enabled. Verify an actual signup, email confirmation, and sign-in after configuring redirects. Supabase's default email service restricts recipients and is intended for testing; configure [custom SMTP](https://supabase.com/docs/guides/auth/auth-smtp) for public signups. Real email delivery and production sign-in have not been tested in this environment.

Google sign-in is deferred and hidden (`GOOGLE_SIGN_IN_ENABLED = false`). To enable later, create a Google OAuth web client with callback `https://ogttqddpizpnocrtvixi.supabase.co/auth/v1/callback`, enter its ID and secret only in [Supabase providers](https://supabase.com/dashboard/project/ogttqddpizpnocrtvixi/auth/providers), configure the exact app redirect above, then enable the flag. The code requests only `openid email profile`, with no extra Google API scopes or offline-access request. See [Supabase's Google guide](https://supabase.com/docs/guides/auth/social-sign-in/auth-google).

## Scope and history

- Supabase accounts and practice-progress sync; the web app opens with a login screen when signed out.
- Real microphone accuracy needs a check on an iPad with a horn. Node tests cover grading and mocked audio lifecycles; `window.__DUOJAZZ__` exposes developer inspection and pitch-track helpers.
- The web app previously lived in `browser-prototype/`; it now runs directly from the repository root. Keep the same origin (including port) to retain browser-local progress and settings. Existing localStorage keys remain unchanged.
- The retired SwiftUI app, widget, native tests, and native-only tooling are preserved in Git history, not maintained alongside the web app. Use `git log --all --oneline -- DuoJazz/` to find the native project and inspect a commit before its removal with `git show <commit>:DuoJazz/DuoJazz/DuoJazzApp.swift`.
