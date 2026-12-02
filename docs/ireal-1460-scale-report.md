# iReal 1460 scale report

Measured 2026-12-02T06:50:43.986Z on Node `v24.22.3`, linux 6.12.115, AMD EPYC 9534 64-Core Processor (2 vCPU), 7.7 GiB RAM. Branch `feat/ireal-1460-and-licks` at `95e8b91fa3818622b225459161c9184b40735a90`. Working tree has 26 uncommitted paths, so these figures include files that are not in that commit.

Figures: [ireal-1460-scale-results.json](ireal-1460-scale-results.json). Benchmark: [../tools/bench-ireal-scale.mjs](../tools/bench-ireal-scale.mjs). Corpus: [../catalog/ireal-tunes.js](../catalog/ireal-tunes.js). Matcher: [../tools/catalog-match.mjs](../tools/catalog-match.mjs).

**Baseline** is a cold import of `js/registry.js`: the live tune list, practice catalog, and chord-tone lessons. **Feature** is `COMPILED_TUNES`, imported on its own. Registry does not import it. `precache.js` on disk differs from HEAD and matches the walker. `js/version.js` on disk differs from HEAD and matches the walker.

## Reproduce

```bash
node --expose-gc tools/bench-ireal-scale.mjs
node --expose-gc tools/bench-ireal-scale.mjs --refresh-licks
```

Zero npm dependencies. Each cold import is a fresh `node --expose-gc` process. Retained heap is `process.memoryUsage().heapUsed` after `global.gc()`. Gzip is zlib level 6. Brotli is quality 5. `--refresh-licks` remeasures [../js/licks/classic-vocabulary.js](../js/licks/classic-vocabulary.js) and rewrites this report. It does not rescan the corpus.

## Measured and modeled

**Measured.** Live module sizes and the precache walker. Cold imports of the registry, of `catalog/ireal-tunes.js`, and of both in one process. Written bars, chord symbols, and meters from each bar's `timeSignature`. Opt-in `createCoverageReport({ exampleLimit: 0 })` and legacy `matchApplication` on the same normalized forms. `buildPracticeCatalog` on those forms. `buildChordToneExercises` on charts rewritten as chord arrays. `chartGrid` for every corpus chart at concert piano, and a transposition sample. Title search. Live mastery JSON and `practice_progress` rows.

**Modeled or calculated, and labeled again below.** DOM element counts, from measured grids and the `createElement` calls in `renderChartGrid` and `library-ui.js`. The all-keys transposition time, scaled from the sample. Storage if every eager lesson were passed in 12 keys, scaled from the live filled snapshot. The usual ~5 MiB `localStorage` cap. No browser was opened.

Separate processes measured the registry, the catalog import, the practice build, and the chord-tone build. Adding those heaps is not a measured joint graph. The one-process registry-plus-catalog figure is the joint import.

## Corpus

`CORPUS` is Jazz 1460, 1,460 tunes, content `1cbe90f4735dd342c622f8c15e576f0f5416ee6de2b909dc3791f4b704163276`. 42,229 written bars (median 27, mean 28.9, 7–88). 58,505 primary chords, 584 inline alternates, and 314 bar-level alternates (59,403 symbols). Repeats are not expanded.

| Meter | Written bars |
| --- | ---: |
| 4/4 | 38,238 |
| 3/4 | 3,667 |
| 6/4 | 206 |
| 5/4 | 47 |
| 6/8 | 30 |
| 2/4 | 29 |
| 12/8 | 12 |

1,328 tunes are 4/4 throughout. 132 contain another meter, 19 of them changing meter mid-chart. The opt-in normalizer keeps each bar's quarter length, so one odd bar does not drop the tune. It counted 3,991 bars that are not four quarters and scanned 1,460 tunes. Skipped 0.

2,860 primary chords have a suffix and no canonical quality (`^7#11` 526, `-9` 350, `13` 350, `^9` 145, `69` 132, `9sus` 126, `7#9#5` 111, `h` 107, `7b5` 103, `13b9` 88, `^` 84, `9#11` 72). They are not aliased. 584 inline alternates (`chord.alt`) and 314 bar-level alternates (`bar.alternates`) are stored apart from that primary list.

| Payload | Raw | Gzip | Brotli |
| --- | ---: | ---: | ---: |
| `catalog/ireal-tunes.js` | 6,952,186 | 266,069 | 229,021 |
| Search index `{id,title,composer,style,key,keyQuality}` | 193,500 | 36,943 | 35,252 |
| Id list for 1,460 charts | 27,177 | | |

Cold import of the catalog module, 3 runs: 255 ms (247 ms–260 ms), retained 21.0 MiB (21.0 MiB–21.0 MiB).

## Startup

| Path | Time | Retained heap | What it holds |
| --- | ---: | ---: | --- |
| Baseline `js/registry.js`, 5 runs | 106 ms (103 ms–114 ms) | 7.64 MiB (7.64 MiB–7.69 MiB) | 11 tunes, 4,140 lessons |
| Feature, catalog module alone | 255 ms (247 ms–260 ms) | 21.0 MiB (21.0 MiB–21.0 MiB) | 1,460 tunes, no practice build |
| Registry then catalog, one process | registry 112 ms (107 ms–118 ms), then catalog 233 ms (232 ms–234 ms) | 28.6 MiB (28.6 MiB–28.6 MiB) after both | Joint import, still no corpus practice build |
| Baseline warm `buildPracticeCatalog` | 46.7 ms | | 3,091 lessons on the live tunes |
| Baseline warm chord tones | 5.81 ms | | 854 lessons on 22 charts |

Live graph after registry init: 35 licks, 36 modules, 3,091 practice lessons, 269 practice variants, 2,822 choices. A cold `js/charts.js` import matches registry (106 ms (102 ms–108 ms)) because it pulls the same graph.

Eager `buildPracticeCatalog` on normalized corpus forms, classic studies excluded. Inside that builder, placement is `matchApplication`, not `auditVariant`. Measured on 1,460 normalized tunes: 2.73 s, 320 MiB retained, 203,505 lessons, 1,461 charts. 1 of those chart rows is an excerpt title the builder did not match to a corpus tune.

Eager chord tones on the raw corpus throw (`chords.entries is not a function or its return value is not iterable`) because bars are objects. Measured on 961 adapted charts: 236 ms, 79.6 MiB retained, 75,031 lessons, 38,000 lick objects. 499 charts (2,945 chords) stay out because `chordToneIntervals` rejects the quality.

## Matching

Opt-in numbers come from `createCoverageReport` with `exampleLimit: 0`. That counts every spot and keeps 0 placement objects and 0 rejection examples.

The opt-in set is 287 variants (workbook 205, extended 41, custom 23, classic 18), including 9 classic studies. Legacy `matchApplication` ran on the 287 variants that have a pattern and elements. Both saw the same 1,460 normalized forms.

| Matcher | Comparisons | Hits | Spots | Hit rate | Time | Per form |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Opt-in `createCoverageReport` | 419,020 | 208,275 | 1,155,943 | 49.7% | 7.87 s | 5.39 ms |
| Legacy `matchApplication` | 419,020 | 215,288 | 1,177,409 | 51.4% | 2.16 s | 1.48 ms |

A sampled open chart, 36 tunes spread through the corpus, is 4.01 ms (1.52 ms–8.29 ms) for `auditVariant` against every variant. The same kind of sample inside the legacy pass is 1.34 ms (0.58 ms–3.15 ms). The full opt-in pass averages 5.39 ms per scanned tune, normalize included.

Of 287 variants run both ways, 217 have fewer opt-in spots, 52 have more, and 18 tie. Opt-in rejection tallies (not stored examples):

| Reason | Count |
| --- | ---: |
| quality-clash | 9,707,929 |
| root-clash | 2,139,063 |
| altered-quality | 1,148,881 |
| suffix-clash | 761,435 |
| ending | 260,259 |
| navigation | 117,387 |

Both matchers saw the normalized forms. `matchApplication` does not read meter blocks, endings, or suffix spelling, and its spot bar is `floor(beat / 4) + 1`. `tuneFormBars` returned 26 bars. `matchApplication` on that form did not throw. The legacy column calls `matchApplication` on normalized forms and does not call `tuneFormBars`. 284 opt-in variants and 284 legacy variants place at least once. Opt-in errors 0, legacy errors 0.

## DOM and search

Concert-piano `chartGrid` on 1,460 tunes took 224 ms and describes 217,394 elements (148 (31–383) per chart). 584 nested alts are on the chord object. `renderChartGrid` does not make them elements. A transposition sample of 8 tunes × 7 instruments × 12 keys was 0.05 ms per grid. Scaling that rate to every corpus chart is 6.49 s for 122,640 grids. That scale is modeled. The charts screen builds one grid.

| List | Elements | Kind |
| --- | ---: | --- |
| Browse 1,460 chart rows | 8,760 | Calculated, 6 per row |
| Browse window of 40 rows | 240 | Chosen window |
| Rotation of 10 charts | 60 | Calculated |
| One open chart | 148 | Measured grid, median |

Title search, 50 iterations, same `toLocaleLowerCase().includes` test as Browse Charts:

| Query | Matches | Per query |
| --- | ---: | ---: |
| Empty | 1,460 | 0.04 ms |
| `a` | 1,278 | 0.07 ms |
| `9.20 special` | 1 | 0.07 ms |
| Pre-lowercased empty / `a` / selective | 1,460 / 1,278 / 1 | 0.03 ms / 0.02 ms / 0.02 ms |

Sorting 1,460 titles took 0.25 ms.

## Precache and offline

The walker behind `tools/generate-precache.mjs` currently lists 161 files, 14,869,608 bytes. It does not include `catalog/`. It includes `js/licks/classic-vocabulary.js`. `precache.js` on disk does not list the catalog and lists the classic-study file. `precache.js` on disk differs from HEAD and matches the walker. `sw.js` on disk imports `precache.js` and installs `PRECACHE_URLS` with `cache.addAll`.

| Bucket | Files | Raw bytes |
| --- | ---: | ---: |
| `js/vendor` | 2 | 7,530,537 |
| `images` | 3 | 3,209,654 |
| `sound/samples` | 76 | 2,236,426 |
| `js (app)` | 54 | 883,258 |
| `fonts` | 7 | 716,712 |
| `css` | 6 | 126,960 |
| `icons` | 7 | 110,246 |
| `index.html` | 1 | 30,865 |
| `sound (other)` | 2 | 18,006 |
| `sound.html` | 1 | 4,123 |
| `gallery.html` | 1 | 2,103 |
| `manifest.webmanifest` | 1 | 718 |

Text assets in the walker (70 files, catalog not included): 8,597,948 raw, 2,672,544 gzip, 2,375,393 brotli. Adding the catalog file to that install is arithmetic on the measured sizes: raw 21,821,794, plus 266,069 gzip for the catalog alone. A host that gzips would transfer the gzip size. Cache Storage of decoded bodies was not measured.

## localStorage and Supabase

Live progress, measured on the current lesson list:

| Snapshot | localStorage JSON | Supabase rows |
| --- | ---: | ---: |
| Empty compact snapshot | 71 bytes | 0 |
| One lesson, one passed key | 129 bytes | 1 |
| Every live lesson, 12 keys, pass and learn | 0.72 MiB | 99,360 |

Empty `emptyMastery` is 0.83 ms. `normalizeMastery` is 1.62 ms at 4,140 lessons. The filled snapshot's journal is 99,360 keys and 16,765,152 characters. Mean row 138 bytes. Upserts are chunks of 500 (199 requests for the filled list). `MY_CHARTS` for the live 22 ids is 317 bytes. The corpus id list is 27,177 bytes.

If the eager practice lessons all existed and were passed in 12 keys, both kinds: 203,505 lessons, compact JSON 35.4 MiB, 4,884,120 rows, 9,769 upserts, `normalizeMastery` ~79.7 ms. The lesson count is measured. Bytes, rows, and the walk time are modeled from the live filled snapshot. The walk scale ignores the fixed module loop, so it is a ceiling. Chord-tone lessons, same scaling: 75,031 lessons, 13.0 MiB, 1,800,744 rows. These ceilings were not written to a browser or to Supabase.

The common 5 MiB origin cap was not probed. The filled live journal is already larger than that cap. Sparsity is what keeps today's storage small.

## Classic studies

9 studies, 18 practice variants, 19,614 bytes raw, 4,972 gzip, 4,765 brotli. Cold import 1.35 ms (1.09 ms–2.70 ms), retained heap 0.11 MiB (0.11 MiB–0.36 MiB).

The coverage scan and the file measurement both saw 9 classic studies.

Names from this file measurement:

- `classic-major-thirds` — Major Thirds (2 variants)
- `classic-major-fourths` — Major Fourths (2 variants)
- `classic-major-fifths` — Major Fifths (2 variants)
- `classic-major-sixths` — Major Sixths (2 variants)
- `classic-dominant-seventh` — Dominant Seventh (2 variants)
- `classic-minor-leading-tone` — Minor Leading Tone (2 variants)
- `classic-bebop-resolution` — Bebop Resolution (2 variants)
- `classic-guide-tone-cadence` — Guide-Tone Cadence (2 variants)
- `classic-blue-third` — Blue Third (2 variants)

Run `--refresh-licks` after the study list changes. Run the full benchmark to refresh coverage, eager builds, and startup.

## Recommendations

1. Import `COMPILED_TUNES` when Browse Charts opens. A cold import is 255 ms (247 ms–260 ms) and 21.0 MiB (21.0 MiB–21.0 MiB). Baseline startup is already 106 ms (103 ms–114 ms) and 7.64 MiB (7.64 MiB–7.69 MiB). Loading both in one process retains 28.6 MiB (28.6 MiB–28.6 MiB).
2. Do not pass the corpus to `buildPracticeCatalog` at startup. Measured on 1,460 normalized tunes: 2.73 s, 320 MiB retained, 203,505 lessons, 1,461 charts.
3. Do not call `buildChordToneExercises` on the raw corpus. It throws (`chords.entries is not a function or its return value is not iterable`). The adapted, filtered build is the number above, and it still covers only 961 of 1,460 charts.
4. Match the chart that was opened. One form is 4.01 ms (1.52 ms–8.29 ms) in the opt-in matcher. Do not keep the spot list: the opt-in pass saw 1,155,943 spots and stored none.
5. Window the browse list. Filtering 1,460 titles is 0.04 ms for an empty query. Mounting every row is 8,760 elements. A 40-row window is 240.
6. Leave the catalog module out of `PRECACHE_URLS`. The walker omits `catalog/`. The classic-study file is 19,614 bytes under `js/` and is in the walker list. `precache.js` on disk lists the classic-study file. `precache.js` on disk differs from HEAD.
7. Register a corpus lesson when the player earns it. Compact progress for one pass is 129 bytes and one row. `emptyMastery` walks every registered lesson.
