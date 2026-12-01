# AGENTS.md

The app is the web client at the repository root. `README.md` is the operating guide. The retired native app is available only in Git history.

Skills in `.agents/skills/`:
- [Lick Builder](.agents/skills/lick-builder/SKILL.md) — new licks, dictated musical ideas, and lick corrections or integrations. Keep the user's confirmed adaptation distinct from any original recording.
- [Verify App](.agents/skills/verify-app/SKILL.md) — browser verification, mocked auth / guest mode, viewport checks, and screenshot/video captures.

## Multi-Agent Workflow (Gemini 4 Neon Orchestrator → Grok 4.7 Worker → Astra Reviewer)

Use this three-role workflow for non-trivial changes in this repository:

| Role | Provider / Model (`delegate_task`) | Responsibility |
| --- | --- | --- |
| **Orchestrator** | **Gemini 4 Neon via Antigravity** (`antigravity` / `gemini-4-neon`, top-level thread) | Scope the task, inspect code/state, write clear briefs, coordinate worker & reviewer passes, fix small/surgical findings directly, run final verification & browser captures, commit/merge, and report to the user. |
| **Implementation Worker** | **Grok 4.7 via Cursor** (`cursor` / `grok-4.7`, `role: "implementation"`) | Implement features, refactors, bug fixes, tests, and multi-item review remediation. |
| **Reviewer** | **GPT-6.2 Astra** (`gpt-6.2-astra` via the active Codex provider instance from `orchestrator_capabilities`, currently `codex_8c42057c-28cd-4092-8025-405afdb86088` / `ChatGPT - Personal`, `role: "review"`) | Independent, adversarial code review; verifies music/audio invariants, localStorage/auth/PWA behavior, edge cases, tests, and gives final sign-off (`Sign-off: pass` or itemized findings). |

### Execution Loop

1. **Scope & Prepare (Gemini 4 Neon via Antigravity):**
   - Read the relevant files and confirm `git status` / branch.
   - Call `orchestrator_capabilities` once per thread before the first `delegate_task` to confirm `cursor` (`grok-4.7`) and the active Codex provider instance (`gpt-6.2-astra`) are available. Do not silently substitute another provider/model if Grok or Astra is unavailable—report the issue to the user instead.

2. **Implement (Grok 4.7):**
   - For substantive code changes, delegate to Grok 4.7 via `delegate_task` with:
     - `role: "implementation"`
     - `target: { providerInstanceId: "cursor", model: "grok-4.7" }`
   - Provide a self-contained brief: goal, target files, music/UI/PWA invariants, acceptance criteria, and required checks (`npm test`, `npm run lint`, and `npm run release` when app or asset files change).
   - For trivial one-file edits or small surgical fixes, the orchestrator may edit directly without spawning a worker.

3. **Review (Astra):**
   - Once implementation passes checks, delegate a review to Astra via `delegate_task` with:
     - `role: "review"`
     - `target: { providerInstanceId: "<active-codex-instance-id>", model: "gpt-6.2-astra", options: [{ id: "reasoningEffort", value: "high" }] }` (currently `codex_8c42057c-28cd-4092-8025-405afdb86088`).
   - Give Astra the brief, changed files/diff, and test results, and ask for a strict verdict: either `Sign-off: pass` or concrete, severity-ranked findings with file/line references.

4. **Remediate & Re-verify:**
   - **Small review findings:** Orchestrator (Gemini 4 Neon) fixes directly and re-runs checks.
   - **Substantial or multi-item findings:** Delegate a fresh fix pass to Grok 4.7 (`cursor` / `grok-4.7`) with the exact itemized Astra findings.
   - **Re-check:** Always launch a **new** `delegate_task` to Astra (`gpt-6.2-astra`) with the prior findings and updated diff (never send follow-ups to a finished review thread via `t3_thread_send`). Repeat until Astra returns `Sign-off: pass`.

### Delegation Rules

- If you are running as a delegated child agent (Grok worker or Astra reviewer), perform your assigned task yourself—do not spawn nested delegates unless explicitly instructed.
- Let async `delegate_task` runs complete via reactive wakeup; do not poll with `task_status` or `sleep`.

## Development

- Plain HTML, CSS, and JavaScript ES modules; no framework, bundler, or npm dependencies.
- Product behavior lives in `js/`, styling in `css/`, and the main entry point is `index.html`.
- Keep UI copy functional. Add text only when it identifies a control, orients the player, or gives them information they need to act. Skip taglines, generic encouragement, and explanatory subtext that repeats what the controls or feedback already communicate.
- Keep surrounding controls in place when status or feedback changes. Update the initiating control’s label or reserve space for a message so showing or hiding temporary text does not shift the layout.
- Keep imports and asset URLs relative so the app can run from a static server or a deployment subdirectory.
- Preserve existing localStorage keys and schemas unless a migration is explicitly part of the task.
- Preserve concert/written-pitch handling, instrument transposition, and microphone grading behavior when changing music or audio code.
- Signed-out visits land on the login screen. Use **View as guest** or mocked Supabase transport for automated checks; never sign in to real accounts or add service-role keys/secrets to browser files.

## Run and test

- Requirements: Node.js 22+ (Python 3 optional for `npm run start:python`). No package installation or build step is needed.
- Serve the repository root at http://127.0.0.1:4173/ with `npm start` (`tools/dev-server.mjs` with `no-store` caching and SSE live reload; pass `DEV_RELOAD=0` to disable reload) or `npm run start:python`.
- Tests & checks: `npm test` (`--experimental-test-isolation=none`), `npm run test:watch`, `npm run test:isolated`, `npm run test:exhaustive`, and `npm run lint` (`tools/check.mjs`).
- Tooling & scaffolding: `npm run verify` (`tools/verify-all.mjs` using `tools/lib/browser-harness.mjs`) and `npm run new-lick` (`tools/new-lick.mjs` + `js/licks/custom-licks.js`). Optional local hook: `git config core.hooksPath .githooks`.
- Developer inspection hooks: `window.__DUOJAZZ__`, `/?screen=...` review links (see `README.md`), and `tools/verify-*.mjs`.
- Microphone access requires localhost or HTTPS and a user gesture.
- Notation and fonts are vendored locally for offline use. After app/asset changes, run `npm run release` (`tools/bump-assets.mjs` auto-bumps the relevant `?v=` query parameter(s) for changed files and regenerates `js/version.js` and `precache.js`) and commit `precache.js` (checked by `js/pwa.test.mjs`). Or run `npm run precache` (`node tools/generate-precache.mjs`) directly.
- Do not install Xcode or a Swift toolchain; this repository maintains only the web app.

## Verification and merging

- Before merging, verify the completed changes and run checks appropriate to the work. For visual or interactive changes, follow [Verify App](.agents/skills/verify-app/SKILL.md) to capture the actual updated app (screenshots for visual changes, video for interactions or motion) on phone (`390×844`) and iPad/wide (`820×1180` or `1100×950`) views. Using built-in browser/preview tools (or Playwright via `tools/verify-*.mjs` when available) is authorized for verification captures.
- Include the captures or accessible links in the completion report, with a brief explanation of what changed and how it was verified.
- For changes without a visible app effect, provide the relevant diff and verification results and explain why an app capture is not applicable. If capture is blocked, report the blocker rather than claiming visual verification.
- After verifying your own work and passing the relevant checks, merge into `main` (or commit directly to `main` for small self-contained changes when working on `main`) and push without requesting separate user approval. Respect branch protections and never force-push `main`. If verification fails or is blocked, resolve or report the issue instead of claiming the work is verified.
