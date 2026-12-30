# Agon design sources

Read by the `design-parity-review` skill (`~/.claude/skills/design-parity-review`).
Where the design lives and which source wins. No file keys, links with access
tokens, secrets or personal data here.

## Sources

| Layer               | Where                                                                                                                                                                                                                                                                                                                                                             | Notes                                                                                                                                                                                                                                   |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Owner's decisions   | the gym-companion build plan (outside the repo: `~/Documents/agon-gym-companion-build-plan.md`), section 1                                                                                                                                                                                                                                                        | Override everything below. E.g. timer: **no sound, no vibration, no screen flash**, blinks 3× at zero then counts up; screen stays awake; weight steps ±1 kg, long-press ±2.5; physio only Mon/Wed/Fri until the marathon (2027-04-18). |
| Figma frames        | one file per app section, see "Figma structure" below; file key + node ids are in the build plan (outside the repo; ask the owner). Read with the Figma MCP (`create_session`, `get_metadata`, `get_screenshot`, `get_design_context`). 390×844 mobile frames: Today, Session overview, Log a set, Rest timer, Timed set, Summary, Home physio, Exercise history. | The bottom tab bar in the frames is illustrative; the app reaches pages from the home tiles. Frame 07 still has a "Daily" section: folded into the Mon/Wed/Fri list by decision.                                                        |
| Brand design system | `design_system/v.1/` (**local, gitignored**): `readme.md` (voice, visual foundations, iconography, components), `tokens/*.css`, `guidelines/*.html`, `components/`, `ui_kits/mobile/` (has a Lifting screen), `SKILL.md` (agon-design).                                                                                                                           | "Organic + Agon".                                                                                                                                                                                                                       |
| Code today          | `app/globals.css` (tokens), `app/lift/lift.css`, `components/lift/`                                                                                                                                                                                                                                                                                               |                                                                                                                                                                                                                                         |

## Figma structure: one file per section of the app

The bottom menu has five sections (Home, Sports, Body, Insights, Coach), and each gets **its own
Figma file** under the Agon project, named "Agon · <Section>". Inside a file:

- One page, named after the section ("Sports").
- Each sub-section (a chip of the menu: Lift, Run, Ride, Record, Gear...) is a **Figma Section**
  on that page, named after the sub-section ("Gear"). It holds that sub-section's mobile frames
  (390x844, one per state worth discussing) and a notes card beside them: what changes, what
  data the frame shows, what was left out on purpose, and the open questions.
- Frames use the brand tokens (the "Resolved conflict" palette below), real names and numbers from
  the running app, and are drawn before the code. The owner approves the frame; then it is built,
  and `design-parity-review` compares the result against it.

Where things live: the Home file is the existing "Agon · App". A section's file is created the
first time one of its sub-sections is designed, not before (no empty files). File keys and the
Figma plan key are not in the repo: they are in the owner's build plan and in Claude's memory
(see the `figma-agon-files` note). When designing a sub-section: open its section's file, add a
Figma Section named after the sub-section, never a new file per page. The Figma API cannot place a
new file in a named project: it lands in Drafts and the owner moves it under Agon (or passes the
project URL so `create_new_file` can set `projectId`).

## Resolved conflict — the app follows the brand design system

The first-draft Figma frames used a neutral black ground with a blue accent
(`#4f9cf9`). The owner decided the app follows the **brand design system** (dark
ground) instead: warm near-black `#14120f` with surface `#1c1916` and raised
`#2a251e`, text `#f3e8d6`, terracotta accent `#c67139` (`#f6a06b` for text and
strokes on the dark ground), sage for good, clay red for alert, **Caprasimo**
(display and the one hero number per card) + **Figtree** (UI), pill controls,
22 px cards (the mobile kit's value; the desktop token is 32 px), the brand ring
as the timer. Implemented in `app/globals.css` (tokens), `app/layout.tsx`
(vendored fonts), `app/lift/lift.css` and `components/BottomNav.tsx`; chart
palettes use the brand series colours. The brand-voice rules (direct, no
cheerleading, no emoji) apply to copy. Decimals stay dots (the app's language),
not the system's comma. The brand screens exist as HTML source in
`~/Documents/agon-brand-screens/` and as a (flat) capture in the Figma file; the
original draft frames are kept for reference only and are superseded for colour.

Still open: Android launcher/app icons and the status-bar colour of the native
shell (needs an APK rebuild) are not yet in the brand; there is no light theme.

## Screen ↔ route

| Design                                                                                                        | Route / component                                                                                                                   |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| 01 Today                                                                                                      | `/lift` — `components/lift/TodayScreen.tsx`                                                                                         |
| 02 Session overview                                                                                           | `/lift/[code]` — `OverviewScreen.tsx`                                                                                               |
| 03 Log a set, 04 Rest timer, 05 Timed set                                                                     | `/lift/session` — `WorkoutScreen.tsx`, `ExercisePanel`, `RestTimerRing`, `TimedSetTimer`, `SetLogger`                               |
| 06 Summary                                                                                                    | `/lift/summary?id=` — `SummaryScreen.tsx` (query string so it can be precached offline)                                             |
| 07 Home physio                                                                                                | `/lift/physio` — `PhysioScreen.tsx`                                                                                                 |
| Coach (empty state, answer with Sources, proposal card source line, remote warning, dropped-proposal reasons) | `/coach` — `components/coach/` (frames in "Agon · Coach", Section "Leonidas copy and sources", MZY-667; copy in `lib/coachCopy.ts`) |
| 08 Exercise history                                                                                           | not built yet (milestone 5)                                                                                                         |

## Intentional deviations (do not re-report)

- Summary is `/lift/summary?id=` instead of `/lift/summary/[id]` (offline precache).
- The bottom menu is Home · Sports · Body · Insights · Coach (MZY-661: five equal tabs, Coach last, no chip row: its threads open inside the page), with a chip row of sub-categories above it (Sports: Lift, Run, Ride, Record, Gear · Body: Health, Nutrition, Wellness, Body comp · Insights: Training load, Race predictions, Relative effort, Run compliance). It is hidden in the live workout, its summary, the recorder and the login. The sync status ("Synced … Sync now · Export") is a footer at the end of each page, above the menu, with a dot on Home when something is queued (accent) or failed (clay red).
- Physio has no separate "Daily" section (one Mon/Wed/Fri list).
- The route on the run and ride detail pages is a real map (MZY-629), not the flat shape the
  design system's readme specifies ("flat shapes, no map tile"): the owner decided it
  2026-12-27. Warm near-black ground, terracotta `#c67139` line, sage start, clay-red finish,
  street, water and place names in Noto Sans (self-hosted, no icons). The flat line (`components/RunRoute.tsx`) is the fallback outside the
  installed region. The Figma Home file has no frame for it.
