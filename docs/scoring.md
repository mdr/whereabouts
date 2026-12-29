# Scoring

How a guess is scored, why, and how to change it. The code is in
`packages/shared/src/scoring/`: `average-miss.ts` (the rule), `strength.ts`
(points), `regions.ts` and `border.ts` (places painted whole).

## The rule

1. **Each bit of paint misses** by a share from 0 to 1, by its distance `d`
   from the answer: `d / (d + 500 km)`. That is 0 on the answer, a half at
   500 km and nearly 1 far away. For a place painted whole the distance is
   from its border, and 0 anywhere on it.
2. **The average miss** is taken over all the paint. For a point answer each
   spot counts by its strength squared times its area, with overlapping
   paint added up first. For a place painted whole it counts by its strength
   times its area.
3. **Nearness** is `1 - (average miss) ^ 1.5`.
4. **A point scores** `1000 x nearness`.
5. **A place painted whole** also pays for what is left unpainted:
   `1000 x nearness x (1 - 0.5 x (1 - coverage) x nearness)`. Coverage is the
   share of the place that got at least half its fair share of the paint on
   it, with partial credit below.
6. **A pass** scores 200.

Only relative strength counts: the same paint laid fainter scores the same.
Paint is merged onto a grid per question first (`scoring-grid.ts`), which
moves scores by a point or two.

| Guess at a point                                           | Score                |
| ---------------------------------------------------------- | -------------------- |
| A dot 300 / 1,000 / 8,000 km off                           | about 770 / 456 / 87 |
| An even disc on the answer, 100 / 300 / 1,000 km in radius | 956 / 853 / 593      |
| An even disc on the answer, 3,000 km in radius             | 319                  |
| The whole world evenly                                     | 93                   |

## Why it is this way

Until December 2026 points were scored by a proper scoring rule built from
Gaussian kernels, and countries by cell-by-cell overlap plus nearness. Two
playtesters then said what 24 guesses should have scored
(`docs/score-targets/`). The old rules were typically 225 points out: too kind
to vague paint on points (paint over most of the world scored about 500) and
too harsh on near misses of countries. This rule is about 100 out, counting
one of their scores, below, as 800.

- **One curve in km for everything**, so a miss costs the same whatever the
  place's size.
- **The curve (1.5)** is for hedging. With a plain average, splitting paint
  between two far-apart places breaks even only when they are equally likely.
  With the curve a 50/50 split gains 50 to 130 points on average over betting
  on one.
- **Strength squared** is because thin paint over a wide area outweighs a
  strong centre by sheer amount: a tight, strong blob round Lake Bled in a
  thin wash scored 571, where the playtester wanted 700 to 750 (now 781). It
  also makes an honest 80/20 split of strength about break even. The two
  constants go together: power = 1 / (curve - 1).
- **Places keep plain strength** because, squared, a dab in the middle of a
  country would hide any amount of faint paint around it.
- **A pass is 200** so that knowing only the right continent beats passing,
  while paint over the whole world, or a confident guess on the wrong
  continent, does not.

## Known limits

- **A dot beats an honest circle.** Someone unsure within a few hundred km
  averages up to about 40 points more by painting a dot at their best guess.
  The playtesters wanted spread-out paint to cost something, and this is the
  price.
- **Painting too big pays for small and medium countries**, since paint just
  over the border hardly misses.
- **A strong dab under a visible faint wash** over a continent still scores
  low, around 550.
- **Hedges the playtesters dislike.** They gave 450 to a guess with 86% of its
  paint on Havana and the rest 7,500 km away. It scores about 895: no rule can
  give it that little and also make honest hedging worthwhile.

## Changing it

Score new guesses in practice's dev drawer ("What should this score?"), export
them into `docs/score-targets/`, naming the file for the date and the commit
that was played, and compare:

```
cd packages/shared
pnpm score-targets ../../docs/score-targets/<file>.jsonl
```

`scripts/score-case.ts` does one guess, copied from the drawer, in more
detail. The constants are `HALF_MISS` and `CURVE` in `average-miss.ts`,
`STRENGTH_POWER` in `strength.ts`, `UNCOVERED_COST` in `regions.ts` and
`PASS_SCORE` in `scoring.ts`. The targets are a rough guide, not something to
match exactly.

## Flag rounds

A flag round shows a country's flag instead of its name; otherwise it is the
country round, with the same answer. A country is painted whole, by the rule
above, unless no outline would be fair to paint, in which case both its rounds
ask it as a point ("Where is Monaco?") and score it like any other point.
(A country with a disputed border, such as India, is painted: the disputed
land is cut out of its outline, and paint there is left out of the score.)

- under 10,000 km² (Luxembourg, Singapore, the Caribbean and Pacific island
  states): too small to paint the shape of;
- a scattered archipelago, whose kept islands hold less than 75% of its land
  (the Bahamas, Vanuatu).

Both round types say which, with a badge ("Paint the whole country" or "Paint
where it is"), since the two are painted so differently. That gives a clue
for a few look-alike pairs (Indonesia is painted, Monaco is a point), which
was accepted for the clarity.

Practice has a Flags mode. In a game the host sets how many flag rounds to
ask, alongside landmarks, place names and countries (the question mix),
and no country is asked twice, whether by name, whole or by flag. Players are
sent the flag's code, never the name, until the reveal.

The reveal shows the flag and name of the country under the pointer (on a
phone, the one tapped, until the next tap or a drag), and under each player
the country with the largest share of their paint, if it has at least a fifth
("Peru 62%", green when it is the answer), so a wrong guess shows whose flag
it was taken for. Each paint cell counts where its centre is. Within a small
or scattered country's tolerance of its answer, the point counts as that
country, even on a neighbour's land (paint on San Marino, or near Tuvalu,
which is far smaller than a cell); for the pointer, so does within 12 pixels
of it. Where Natural Earth marks an area indeterminate (part of Western
Sahara, Palestine, the Siachen Glacier), in the rest of Western Sahara (its
Morocco includes the part Morocco controls) and in Crimea, no country is
named. Elsewhere Natural Earth's lines of control stand (Kashmir, the Golan
Heights).

A point's answer is Natural Earth's label point, scored on the 150 km scale
every point has. How near it a flag round's reveal counts paint as the country
comes from the country's size: half its equivalent radius, at least 15 km, or
for scattered island states a quarter of the greatest distance from the answer
to any of their land (Kiribati 1,035 km).

## Islands, lakes, seas, US states and parts of countries

Three more kinds in the question mix, scored exactly as countries are, with the
same limits: under 10,000 km², or too scattered, a place is asked as a point.
`scripts/build-features.ts` writes the catalogue's features and states, and
`scripts/build-parts.ts` its parts of countries:

- **Islands:** 24, most of the largest, that are not already a country round
  (Madagascar, Cuba, Iceland, Sri Lanka, Great Britain and Ireland are left
  out) or a part of a country (Greenland, Tasmania), from the same 1:50m
  land as the country outlines.
- **Lakes:** the 15 of 10,000 km² or more, and 8 famous smaller ones (Lake
  Volta, a reservoir, Athabasca, Titicaca, Nicaragua, Turkana, Issyk-Kul,
  Vänern and the Great Salt Lake), painted all the same with tolerances of 5
  to 10 km. They are asked on every map detail, though Minimal draws them as
  land; there the round has no Trim land, which would show where they are.
- **Seas:** 23 mostly closed by land, from the Mediterranean and Hudson Bay to
  the Sea of Marmara, each the union of Natural Earth's 1:10m marine areas,
  since it splits off the Gulf of Bothnia and the like. Open water still
  closes some, such as the Gulf of Oman, along a line no map shows. The
  Adriatic and the Aegean are rounds of their own and part of the
  Mediterranean's. Under 1% of most falls on land, and at most about 2%
  (the Aegean, the Irish Sea). Lake and sea rounds have Trim land in place
  of Trim sea.
- **US states:** all 50 from the 1:50m admin-1 outlines with the Great Lakes
  cut out. Rhode Island and Delaware are points; Hawaii keeps its three
  largest islands. State lines never show while guessing, even on the
  Political map; the reveal draws them.
- **Parts of countries:** 39 territories, outlying islands and the UK
  nations, from the 1:10m map units, or admin-1 where Natural Earth has
  the place only as provinces (the Canaries, Sicily, Tasmania…). Twelve are
  painted, from Greenland to Northern Ireland; the rest are points. The
  reveal says whose each is, in words written for it ("a British Crown
  dependency"), with that country's flag. Mainland regions (Catalonia,
  Bavaria) are left out for now.

The Fill tool is off for these rounds, since it fills countries.

## Data

The catalogue holds 194 countries from Natural Earth's 1:50m
admin-0 outlines (public domain), built by
`packages/shared/scripts/build-regions.ts`: every sovereign country, each
with a country round and a flag round sharing one answer, 170 painted and 24
asked as a point (above). Each painted country keeps its largest landmass and
islands of at least 1,500 km² within 500 km of what is kept, chained (so
Sicily and Crete stay; the Canaries, Svalbard and Alaska go; Malaysia chains
to 800 km to keep Borneo; the United States keeps all its land, Alaska and
Hawaii too), simplified to about 1.5 km. The tolerance and
these limits are set in `scripts/outline.ts`, shared with the features. Northern
Cyprus, Somaliland, Taiwan and Kosovo are left out. `borders.json`, also
built alongside, has every flag country's land for the reveal, coarser
(simplified to about 5 km, islands under 50 km² left out) and delta-encoded:
about 65 KB gzipped, fetched when a game with flags starts or a flag round
comes up in practice.

The client fetches both files on demand (their own chunk); the server holds
outlines.json and scores multiplayer rounds, which tell clients only the
country's id until the reveal. Flag pictures are the SVGs on the flags'
Wikipedia articles, from Wikimedia Commons (the client's
scripts/build-flags.ts), one small file per flag, fetched when its round
comes up.
