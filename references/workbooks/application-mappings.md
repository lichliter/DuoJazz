# Workbook application mappings

This audit covers both pages for each of the thirty licks in the [bass-clef workbook](essential-jazz-vocabulary-bass-clef.pdf): printed pages 1–60. PDF page numbers are four higher.

The workbook catalog contains 118 application contexts and 205 selectable workbook versions (`js/workbook-applications.js`), alongside additional non-workbook jazz superimpositions and cadence placements in `js/extended-applications.js`. Applications describe a harmonic use; versions capture starting degrees, quality changes, partial cells, or demonstrated timing. The continuation pages are part of the inventory, not merely the introductory diagrams.

These are interval-based, workbook-guided practice versions. They retain the vocabulary cells and their harmonic relationships; they do not reproduce every composed connecting phrase, rhythmic ornament, or arbitrary permutation on the example pages. Where a passage combines cells, the app uses the chosen cell alone.

Each version has a playable workbook application example. Chart suggestions require the stated root movement, chord families, and enough time for every sounding note. Matches are harmonic applications of vocabulary, not transcriptions of tune melodies or claims that the workbook names those tunes. Optional color tones extend the written harmony.

Long patterns are not silently played across an incompatible change. A shorter body or one-bar cell is a separately selectable version. If no chart supports the chosen version, **Practice workbook example** remains available; these generated backing exercises are labeled separately and are not added to My charts.

| Lick | Pages reviewed | Applications | Versions |
| --- | --- | --- | --- |
| 1. Cry Me a River | 1–2 | Minor home; Minor from the fifth; Major color; Lydian major; Dominant 13 / sus; Altered dominant | 6 |
| 2. Embellished Minor Resolution | 3–4 | Resolve to minor; Resolve to major | 8 |
| 3. Guide Tone Sequence | 5–6 | ii–V–I resolution; Chained ii–V cells | 4 |
| 4. Bird Opening | 7–8 | Dominant opening; Dominant first half; Dominant second half; Major second half; Major first half; Minor first half; Lydian dominant opening | 7 |
| 5. Honeysuckle Rose | 9–10 | Minor ii chord; Dominant chord; Half-diminished; Major color; Lydian major; Minor from the fifth; Altered dominant | 8 |
| 6. 1235 Cell | 11–12 | Major cell; Minor cell; Dominant cells | 22 |
| 7. Bird Resolution | 13–14 | Major resolution; Melodic minor resolution; Minor ii–V | 4 |
| 8. Donna Lee Resolution | 15–16 | Resolve to major; Resolve to minor | 8 |
| 9. Arpeggiated Chromatic Voice-Leading | 17–18 | ii–V–I resolution; Chained ii–V cells; Dominant ii–V–I; Passing diminished chord | 4 |
| 10. Tenor Madness | 19–20 | ii–V movement | 1 |
| 11. Third Inversion Seventh Chord | 21–22 | Major arpeggio; Minor arpeggios; Half-diminished arpeggio; Dominant arpeggio; Dominant flat-nine color; Major anticipation | 18 |
| 12. Embellished Triad | 23–24 | Major triad; Minor triad colors; Dominant flat-nine color; Lydian dominant triad | 5 |
| 13. Classic Bebop Cell | 25–26 | Dominant chord; Minor ii chord; Major arrival; Lydian major; Altered dominant; Half-diminished ii; Minor arrival; Dominant flat-nine color | 8 |
| 14. John Coltrane Diminished Pattern | 27–28 | Diminished dominant pattern; Diminished chord; Diminished ii–V pattern | 18 |
| 15. Turning Diminished Pattern | 29–30 | Diminished dominant turns; Diminished ii–V turns | 6 |
| 16. Sandwich Enclosure | 31–32 | ii–V enclosure; Half-diminished ii–V; Other dominant targets; Major targets; Minor targets | 11 |
| 17. Minor Passage | 33–34 | Minor passage; Major passage; Lydian major; Half-diminished color; Altered dominant; Minor ii–V passage | 7 |
| 18. Sonny Stitt Resolution | 35–36 | Major resolution | 1 |
| 19. Surprise Augmented Triad | 37–38 | Resolve to major; Resolve to minor | 3 |
| 20. Common-Tone Diminished Cell | 39–40 | Major common-tone color; Dominant to major; Major to secondary dominant | 3 |
| 21. Triad to Pentatonic Resolution | 41–42 | ii–V–I resolution | 1 |
| 22. Neighbor-Tone Passage | 43–44 | Minor neighbors; Major neighbors; Dominant neighbors; Half-diminished neighbors; Diminished neighbors; Neighbor-tone ii–V | 7 |
| 23. Decorated Chord Tones | 45–46 | Major chord tones; Minor chord tones; Dominant chord tones; Half-diminished chord tones; Diminished chord tones; ii–V–I decoration; Dominant to minor | 16 |
| 24. Altered Enclosure | 47–48 | Altered resolution; Diatonic major enclosure; Diatonic minor enclosure; Half-diminished enclosure | 5 |
| 25. Fun Enclosure | 49–50 | Major enclosure; Minor enclosure; Dominant enclosure; ii–V enclosure | 5 |
| 26. Bread and Butter | 51–52 | Major home; Minor seventh; Dominant seventh | 3 |
| 27. Lydian Grip | 53–54 | Lydian major; Dominant thirteen color; Altered dominant; Half-diminished color; Dominant flat-nine color; Minor chord color; Dominant flat-thirteen color | 7 |
| 28. Bird's Chromatic Frenzy | 55–56 | Major ii–V–I; Half-diminished sequence; Minor ii–V–i | 3 |
| 29. Diminished Stairsteps | 57–58 | Diminished chord; Minor-seven ii–V; Half-diminished ii–V; Extended dominant pattern | 4 |
| 30. Nine to Nine Resolution | 59–60 | Nine to nine; Dominant to major | 2 |

## Source interpretation

- Bread and Butter (pp. 51–52): rehomed in Learn/Master onto its opening 1235 cell (e.g., G in Cmaj7, playing `G–A–B–D | B–C–E–G`). Major home starts from the fifth (`5 maj / maj7`), and the minor-seventh use retains the same shape from the minor chord's fourth (`4 maj / m7`). The dominant use changes the second half to a third-inversion half-diminished arpeggio; it is not a transposition of the major form.
- Continuation-page examples introduce additional contexts, including EMR resolving to major (p. 4), Donna Lee Resolution into minor (p. 16), dominant-II arpeggiated voice-leading (p. 18), upper-structure arpeggios (p. 22), and minor-key CBC (p. 26). Their examples and versions cite the continuation page.
- Lydian Grip (p. 53): the “13th” prose conflicts with the engraved F grip over G13. The implementation follows the engraved flat-seventh grip. The final paragraph refers to a dominant flat fifth while its engraving shows an A-flat grip over D half-diminished, continuing over G7 flat nine. Those two chord contexts are mapped separately. Page 54 supplies the additional grip placements.
- Bird’s Chromatic Frenzy: the unusual half-diminished / half-diminished / minor setting on p. 55 is preserved as engraved. Its ordinary half-diminished / dominant / minor continuation on p. 56 is a separate context.
- Decorated Chord Tones explicitly generalizes diatonic decoration to other qualities. Versions cover major, minor, dominant, half-diminished, and diminished, plus the dominant color forms and cadence contexts. The two-bar body is separate from the full pattern with its sustained final note.
- Sandwich Enclosure generalizes to diatonic targets. Root, third, and fifth presets follow each quality’s scale, rather than uniformly shifting a dominant-third enclosure onto every target.
- The entries describe harmonic use rather than insisting every lick has multiple applications. Some, such as Sonny Stitt Resolution and Triad to Pentatonic Resolution, remain focused on the contexts actually shown.

## Implementation and checks

- `js/workbook-applications.js` holds the workbook musical definitions, source pages, exact interval variants, and harmony patterns.
- `js/extended-applications.js` holds non-workbook jazz superimpositions and cadence placements (half-diminished, altered-dominant, melodic-minor, tritone-sub `♭II7`, and backdoor `♭VII7` contexts), cleanly separated from workbook page counts.
- `js/practice-catalog.js` matches complete sounding windows with explicit chord-quality allowlists (`qualities`) where needed and generates application/variant lessons plus reference exercise forms.
- Corrections applied: fixed `gts` note 5 (`N(1)` so VI7 outlines 3–♭9–1–♭7), aligned `jcdp:ii-v` and `tdp:ii-v` to root 2/7 (`ii–V` of the home key, adding `halfdim-ii` to `tdp:ii-v`), labeled `cmar:lydian-dominant` accurately as `Dominant 13 / sus` (admitting `dominant7sus`), and separated `lg:dominant-flat-thirteen` from `lg:dominant-flat-nine`.
- Explicit spot elements and beat offsets are shared by notation and playback. Pickup notes keep their negative onsets. Existing Learn/Master content, settings keys, and grading behavior stay intact.
- `js/workbook-applications.test.mjs` checks all thirty inventories, independent note fixtures, continuation contexts, negative harmony cases, every example version, notation/audio agreement, and half-bar/pickup timing.
- The engraving suite round-trips every lesson through all keys, instruments, and notation modes. Browser review checks every module’s application inventory and representative chart, version, and no-match flows.
