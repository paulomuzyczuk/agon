# Agon design sources

Read by the `design-parity-review` skill (`~/.claude/skills/design-parity-review`).
Where the design lives and which source wins. No file keys, links with access
tokens, secrets or personal data here.

## Sources

| Layer | Where | Notes |
|---|---|---|
| Owner's decisions | the gym-companion build plan (outside the repo: `~/Documents/agon-gym-companion-build-plan.md`), section 1 | Override everything below. E.g. timer: **no sound, no vibration, no screen flash**, blinks 3× at zero then counts up; screen stays awake; weight steps ±1 kg, long-press ±2.5; physio only Mon/Wed/Fri until the marathon (2027-04-18). |
| Figma frames | file key + node ids are in the build plan (outside the repo; ask the owner). Read with the Figma MCP (`create_session`, `get_metadata`, `get_screenshot`, `get_design_context`). 390×844 mobile frames: Today, Session overview, Log a set, Rest timer, Timed set, Summary, Home physio, Exercise history. | The bottom tab bar in the frames is illustrative; the app reaches pages from the home tiles. Frame 07 still has a "Daily" section: folded into the Mon/Wed/Fri list by decision. |
| Brand design system | `design_system/v.1/` (**local, gitignored**): `readme.md` (voice, visual foundations, iconography, components), `tokens/*.css`, `guidelines/*.html`, `components/`, `ui_kits/mobile/` (has a Lifting screen), `SKILL.md` (agon-design). | "Organic + Agon". |
| Code today | `app/globals.css` (tokens), `app/lift/lift.css`, `components/lift/` | |

## Known conflict — decision needed

The **Figma frames and `app/globals.css`** use a neutral black ground
(`#0a0a0a`, surface `#14171c`) with a **blue accent `#4f9cf9`**, system sans, 12 px-ish
radii and rectangular buttons. The **brand design system** specifies a warm
near-black ground (`#14120f`), **terracotta accent `#c67139`** + sage `#7a8a5e`,
**Caprasimo** (display) / **Figtree** (UI) / **IBM Plex Mono** (terminal things only),
**pill controls (999 px) and 32 px card radii**, a 4.4 px spacing base, status
never by colour alone, and a "harshly direct, uplifting underneath" voice (no
emoji, units small beside the number, signed deltas). The lift screens follow
the Figma frames/globals, i.e. they currently do **not** follow the brand
system. Report it, with both options and costs, and let the owner decide which
governs before suggesting restyles. (Also: the system's own README says the
product has no component library yet, so its components were built from a spec,
not from the app.)

## Screen ↔ route

| Design | Route / component |
|---|---|
| 01 Today | `/lift` — `components/lift/TodayScreen.tsx` |
| 02 Session overview | `/lift/[code]` — `OverviewScreen.tsx` |
| 03 Log a set, 04 Rest timer, 05 Timed set | `/lift/session` — `WorkoutScreen.tsx`, `ExercisePanel`, `RestTimerRing`, `TimedSetTimer`, `SetLogger` |
| 06 Summary | `/lift/summary?id=` — `SummaryScreen.tsx` (query string so it can be precached offline) |
| 07 Home physio | `/lift/physio` — `PhysioScreen.tsx` |
| 08 Exercise history | not built yet (milestone 5) |

## Intentional deviations (do not re-report)

- Summary is `/lift/summary?id=` instead of `/lift/summary/[id]` (offline precache).
- No bottom tab bar (illustrative in the frames).
- Physio has no separate "Daily" section (one Mon/Wed/Fri list).
