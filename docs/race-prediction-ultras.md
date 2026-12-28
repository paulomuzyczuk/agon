# Race predictions beyond the marathon: what is supported, and what is not

The headline prediction is a Riegel power law whose exponent is fitted on the athlete's
own best efforts (`lib/racePrediction.ts`). Every effort in the fit is at most a half
marathon, so the 42.2K, 70K and 100K rows are extrapolations (`extrapolated = true`) with a
band that widens with the extrapolation ratio (`bandFraction`). MZY-644 asked whether the
sports-science vault can supply a better curve past the marathon. It was searched (the
`wiki/` pages on endurance physiology, nutrition, hydration, fatigue and the Agon planning
notes). Result:

## What the vault supports (mechanisms, no numbers)

- **Performance is three independent limits**, not one: VO2max, the fraction of it that can
  be sustained (lactate threshold, 80 to 90 % in highly trained athletes), and running
  economy (page *exercise-economy*, *lactate-threshold*). A fit on half-marathon efforts
  mostly measures the threshold fraction; it says little about what happens after 3 to
  10 hours.
- **Fuel runs out as a performance limit** (glycogen depletion; carbohydrate loading
  postpones fatigue by about a fifth and improves performance over a set distance by 2 to
  3 %; pages *carbohydrate-loading*, *fat-adaptation-for-endurance-performance*,
  *pericompetition-nutrition-strategy*). Fat adaptation did not change a 100 km time trial
  in the studies summarised there.
- **Events beyond about 3 hours add hydration and sodium risk** (hyponatraemia from drinking
  more than is lost; page *hydration-and-fluid-balance*) and **heat load** (page
  *muscle-fatigue-mechanisms*).
- **Repeated eccentric loading damages muscle**, with a strong repeated-bout adaptation
  (page *exercise-induced-muscle-damage*); a 3 x 15 km back-to-back test showed the
  signature (pace slowing at flat heart rate).
- **Best efforts taken from easy training runs are not race ceilings** (page
  *aerobic-capacity-field-tests*: time-trial estimates need pacing experience), so the fit
  is directional, especially beyond the half.

All of these push in one direction: they make the slow side of an extrapolated time more
likely than the fast side.

## What the vault does NOT contain

- No speed-versus-duration exponent for events longer than a marathon, no Riegel or VDOT
  model, and no ultra-specific taper or pacing figure (the vault's own audit notes say so).
  A number such as "k = 1.2 for 100 km" cannot be sourced from it, so none is used.
- The athlete's own data cannot fill the gap yet: the longest runs on record (up to about
  27 km) are all easy training paces, and there is no maximal effort beyond a half marathon.

## What the app therefore does

- Keeps the fitted exponent, flags 42.2K, 70K and 100K as extrapolations and shows a wide
  band ("rough guide, never a single number").
- Treats the band as downside-heavy in the wording: the mechanisms above are all reasons to
  be slower than the headline, not faster.

## How to get a defensible number (decision for the owner)

1. Ingest a published source on ultra-distance performance prediction or pacing into the
   vault (then the exponent and its range can cite a vault page), or
2. wait for real data: the Sahara stage days and the 70K race give maximal-ish long efforts
   that move `maxEffortM` and the fit, or
3. accept the current wide band as the product behaviour.
