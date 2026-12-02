/**
 * Isolated classic studies for the matcher worker.
 * Same entry shape as CUSTOM_LICKS. Not imported by registry.js.
 * The first six are interval and chord studies. The last three are original
 * phrases on public jazz devices. None is a transcription.
 */

function n(interval, diatonicStep, beats = 0.5) {
  return { type: "note", interval, beats, diatonicStep };
}

function rest(beats) {
  return { type: "rest", beats };
}

function bar(chords) {
  return { chords };
}

function chord(intervalFromTonic, quality, durationBeats = 4) {
  return { intervalFromTonic, quality, durationBeats };
}

const COMPOSED = "Composed DuoJazz study of a public teaching concept; not a transcription of a recording or a method-book exercise.";

const MAJOR = ["major7"];
const MAJOR_WITH_SIXTH = ["major7", "major6"];
const MINOR_SEVENTH = ["minor7", "minor11"];
const DOMINANT = ["dominant7", "dominant9"];
const MINOR_CADENCE_V = ["dominant7", "dominant7b9", "dominant7b13"];

function study({
  id,
  name,
  concept,
  keyQuality,
  defaultKeyId,
  elements,
  homeQuality,
  summary,
  context,
  applications,
  learnBeats = 4,
  bars = null,
}) {
  const learnId = `${id}-learn`;
  const source = `${COMPOSED} ${concept}`;
  return {
    lick: {
      id,
      name,
      shortName: name,
      source,
      octave: -1,
      pickupBeats: 0,
      learnBeats,
      keyQuality,
      defaultKeyId,
      elements,
    },
    learnForm: {
      id: learnId,
      title: name,
      shortTitle: name,
      keyQuality,
      bars: bars ?? [bar([chord(0, homeQuality)])],
    },
    learnApplication: {
      id: learnId,
      lickId: id,
      formId: learnId,
      label: "Learn the lick",
      cellTonicInterval: 0,
      phraseStartBar: 1,
      leadIn: [],
      resolve: [],
      copyKind: "learn",
    },
    module: {
      id,
      lickId: id,
      name,
      lessons: [{
        id: learnId,
        kind: "learn",
        applicationId: learnId,
        title: "Learn the lick",
        coverTitle: "Learn the lick",
        summary,
        context,
        defaultKeyId,
      }],
    },
    practiceDefinitions(lick) {
      return applications.map((application) => ({
        lickId: id,
        id: application.id,
        label: application.label,
        description: application.description,
        source: `${source} · ${application.sourceNote}`,
        exampleTitle: application.exampleTitle,
        variants: [{
          id: "original",
          label: "Original",
          pattern: application.pattern,
          elements: lick.elements,
          pickupBeats: 0,
        }],
      }));
    },
  };
}

function majorHome(description) {
  return {
    id: "major-home",
    label: "Major from the root",
    description,
    sourceNote: "major tonic practice",
    exampleTitle: "Major tonic vamp",
    pattern: [{ root: 0, family: "major", beats: 4, qualities: MAJOR_WITH_SIXTH, quality: "major7" }],
  };
}

function majorFromFifth(description, qualities = MAJOR) {
  return {
    id: "major-from-fifth",
    label: "Major from the fifth",
    description,
    sourceNote: "major from the fifth practice",
    exampleTitle: "Major seventh vamp",
    pattern: [{ root: 5, family: "major", beats: 4, qualities, quality: "major7" }],
  };
}

// Eight eighths. Leap size is the diatonic interval inside each pair.
const thirds = [n(0, 0), n(4, 2), n(2, 1), n(5, 3), n(4, 2), n(7, 4), n(5, 3), n(9, 5)];
const fourths = [n(0, 0), n(5, 3), n(2, 1), n(7, 4), n(4, 2), n(9, 5), n(7, 4), n(12, 7)];
const fifths = [n(0, 0), n(7, 4), n(2, 1), n(9, 5), n(4, 2), n(11, 6), n(7, 4), n(14, 8)];
const sixths = [n(0, 0), n(9, 5), n(2, 1), n(11, 6), n(4, 2), n(12, 7), n(7, 4), n(16, 9)];

export const CLASSIC_LICKS = [
  study({
    id: "classic-major-thirds",
    name: "Major Thirds",
    concept: "Diatonic thirds stacked in pairs up the major scale (1–3, 2–4, 3–5, 4–6).",
    keyQuality: "major",
    defaultKeyId: "C",
    elements: thirds,
    homeQuality: "major7",
    summary: "Play four rising major-scale thirds in eighth notes: 1–3, 2–4, 3–5, 4–6.",
    context: "Major · diatonic thirds",
    applications: [
      majorHome("Leap 1–3, 2–4, 3–5, and 4–6 over major. Scale degree 4 is one eighth note between chord tones, not a sus pedal. The line ends on the 6th."),
      majorFromFifth("The same thirds from the fifth become 5–7, 6–1, 7–9, and 1–3. Every note is diatonic to the major chord, and the root-position fourth is now the root."),
    ],
  }),
  study({
    id: "classic-major-fourths",
    name: "Major Fourths",
    concept: "Perfect fourths stacked in pairs up the major scale (1–4, 2–5, 3–6, 5–1).",
    keyQuality: "major",
    defaultKeyId: "C",
    elements: fourths,
    homeQuality: "major7",
    summary: "Play four rising perfect fourths in eighth notes: 1–4, 2–5, 3–6, then 5 up to 1.",
    context: "Major · diatonic fourths",
    applications: [
      majorHome("Leap 1–4, 2–5, 3–6, and 5–1 over major. The perfect fourth above the root is one eighth note, then the line leaves it and ends on the octave."),
      majorFromFifth("The same fourths from the fifth become 5–1, 6–9, 7–3, and 9–5. The root-position fourth is the chord root, and the line stays inside the major scale."),
    ],
  }),
  study({
    id: "classic-major-fifths",
    name: "Major Fifths",
    concept: "Perfect fifths stacked in pairs on scale degrees 1, 2, 3, and 5.",
    keyQuality: "major",
    defaultKeyId: "C",
    elements: fifths,
    homeQuality: "major7",
    summary: "Play four rising perfect fifths in eighth notes: 1–5, 2–6, 3–7, and 5 up to 2.",
    context: "Major · diatonic fifths",
    applications: [
      {
        id: "major-home",
        label: "Major from the root",
        description: "Leap 1–5, 2–6, 3–7, and 5–2 over major seventh. The line uses the major seventh, so it is not placed on a major sixth chord.",
        sourceNote: "major tonic practice",
        exampleTitle: "Major seventh vamp",
        pattern: [{ root: 0, family: "major", beats: 4, qualities: MAJOR, quality: "major7" }],
      },
      {
        id: "minor-eleventh",
        label: "Minor 11 from the flat third",
        description: "The same fifths from the minor chord’s flat third become ♭3–♭7, 11–1, 5–9, and ♭7–11. The eleventh is a leap, so the example chord is minor 11.",
        sourceNote: "minor eleventh practice",
        exampleTitle: "Minor eleventh vamp",
        pattern: [{ root: 9, family: "minor", beats: 4, qualities: MINOR_SEVENTH, quality: "minor11" }],
      },
    ],
  }),
  study({
    id: "classic-major-sixths",
    name: "Major Sixths",
    concept: "Diatonic sixths stacked in pairs on scale degrees 1, 2, 3, and 5. 1–6, 2–7, and 5–3 are major sixths; 3–1 is a minor sixth.",
    keyQuality: "major",
    defaultKeyId: "C",
    elements: sixths,
    homeQuality: "major7",
    summary: "Play four rising diatonic sixths in eighth notes: major sixths 1–6, 2–7, and 5–3, and a minor sixth 3–1.",
    context: "Major · diatonic sixths",
    applications: [
      {
        id: "major-home",
        label: "Major from the root",
        description: "Leap 1–6, 2–7, and 5–3 as major sixths, and 3–1 as a minor sixth, over major seventh. The major seventh keeps this off a major sixth chord.",
        sourceNote: "major tonic practice",
        exampleTitle: "Major seventh vamp",
        pattern: [{ root: 0, family: "major", beats: 4, qualities: MAJOR, quality: "major7" }],
      },
      {
        id: "lydian-from-fifth",
        label: "Lydian from the fifth",
        description: "The same sixths from the fifth become 5–3, 6–♯11, and 9–7 as major sixths, and 7–5 as a minor sixth. The perfect fifth is still in the line, so the backing stays major seventh rather than a flat-five chord. The sharp eleventh is the Lydian color.",
        sourceNote: "Lydian major practice",
        exampleTitle: "Lydian major vamp",
        pattern: [{ root: 5, family: "major", beats: 4, qualities: MAJOR, quality: "major7" }],
      },
    ],
  }),
  study({
    id: "classic-dominant-seventh",
    name: "Dominant Seventh",
    concept: "Root-position dominant seventh arpeggio 1–3–5–♭7, returning to the root.",
    keyQuality: "major",
    defaultKeyId: "C",
    elements: [n(0, 0), n(4, 2), n(7, 4), n(10, 6), n(7, 4), n(4, 2), n(0, 0, 1)],
    homeQuality: "dominant7",
    summary: "Arpeggiate 1–3–5–♭7 in eighth notes, walk back down, and hold the root for a quarter.",
    context: "Dominant · seventh chord",
    applications: [
      {
        id: "dominant-home",
        label: "Dominant seventh",
        description: "Outline 1–3–5–♭7 and land on the root. The major third excludes sus, and the natural fifth and flat seventh exclude altered and sharp-five dominants.",
        sourceNote: "dominant seventh practice",
        exampleTitle: "Dominant seventh vamp",
        pattern: [{ root: 0, family: "dominant", beats: 4, qualities: DOMINANT, quality: "dominant7" }],
      },
      {
        id: "minor-into-dominant",
        label: "Minor seventh into the dominant",
        description: "The home pitches stay 1–3–5–♭7 of the dominant. The first three eighths are ♭3–5–♭7 of the minor seventh a minor third below that root. The next eighth is not the minor chord’s root: left on the minor chord it would be ♭9, which is not a minor-seventh chord tone. The dominant on the study’s root takes over there, and the line finishes ♭7–5–3–1.",
        sourceNote: "minor seventh into the study’s dominant; the minor chord stops before ♭9",
        exampleTitle: "Minor into dominant",
        pattern: [
          { root: 9, family: "minor", beats: 1.5, qualities: MINOR_SEVENTH, quality: "minor7" },
          { root: 0, family: "dominant", beats: 2.5, qualities: DOMINANT, quality: "dominant7" },
        ],
      },
    ],
  }),
  study({
    id: "classic-minor-leading-tone",
    name: "Minor Leading Tone",
    concept: "Harmonic-minor leading tone resolving up to the tonic, then the minor triad, with the tonic held.",
    keyQuality: "minor",
    defaultKeyId: "A",
    elements: [n(-1, -1), n(0, 0), n(3, 2), n(7, 4), n(0, 0, 2)],
    homeQuality: "minormaj7",
    summary: "Approach the tonic from the leading tone below, outline ♭3 and 5, and hold the tonic.",
    context: "Harmonic minor · leading tone",
    applications: [
      {
        id: "minor-home",
        label: "Minor home",
        description: "The leading tone, root, flat third, and fifth are chord tones of minor-major seventh. Minor seventh is excluded because its flat seventh fights the leading tone.",
        sourceNote: "harmonic minor tonic practice",
        exampleTitle: "Minor-major seventh vamp",
        pattern: [{ root: 0, family: "minor", beats: 4, qualities: ["minormaj7"], quality: "minormaj7" }],
      },
      {
        id: "minor-cadence",
        label: "V → minor",
        description: "The opening leading tone is the major third of V for one eighth note. The root, flat third, fifth, and held tonic then belong to the minor-major chord. A chord change during that held tonic does not fit.",
        sourceNote: "minor cadence practice",
        exampleTitle: "Minor cadence",
        pattern: [
          { root: 7, family: "dominant", beats: 0.5, qualities: MINOR_CADENCE_V, quality: "dominant7" },
          { root: 0, family: "minor", beats: 3.5, qualities: ["minormaj7"], quality: "minormaj7" },
        ],
      },
    ],
  }),
  study({
    id: "classic-bebop-resolution",
    name: "Bebop Resolution",
    concept: "Public concept: the bebop dominant scale is Mixolydian plus a chromatic passing tone between ♭7 and 1, so a chord tone on a downbeat can keep the other chord tones on downbeats when the scale runs in order (https://en.wikipedia.org/wiki/Bebop_scale, section “Bebop dominant scale”). Original adaptation: one offbeat eighth between the root and ♭7 of V, an eighth rest, the fifth on the & of 3, and ♭7 resolving down to the 3rd of the next chord. Not a scale run and not a transcription.",
    keyQuality: "major",
    defaultKeyId: "C",
    learnBeats: 8,
    bars: [bar([chord(7, "dominant7")]), bar([chord(0, "major7")])],
    elements: [
      n(7, 4, 0.5), n(6, 3, 0.5), n(5, 3, 1), rest(0.5), n(2, 1, 0.5), n(5, 3, 1),
      n(4, 2, 2), n(0, 0, 2),
    ],
    summary: "On V, play the root, an offbeat major seventh, and ♭7, then the fifth on the & of 3 and ♭7 again. Resolve ♭7 down to the 3rd and finish on the root.",
    context: "Dominant · bebop passing tone",
    applications: [
      {
        id: "five-one",
        label: "V7 to I",
        description: "The root and ♭7 of V are downbeats. The major seventh between them is one offbeat eighth. After an eighth rest, the fifth enters on the & of 3 and ♭7 returns on beat 4. On I, that ♭7 resolves down to the 3rd, then the root. The arrival bar has no major seventh, so a major sixth chord fits. Altered and sus dominants do not.",
        sourceNote: "original V–I phrase on the bebop dominant passing tone",
        exampleTitle: "V7 to I",
        pattern: [
          { root: 7, family: "dominant", beats: 4, qualities: DOMINANT, quality: "dominant7" },
          { root: 0, family: "major", beats: 4, qualities: MAJOR_WITH_SIXTH, quality: "major7" },
        ],
      },
      {
        id: "five-to-six",
        label: "V7 to vi",
        description: "The same V figure lands on the minor seventh a whole step above V. The half-note 3rd of I is the 5th of vi, and the final root is vi’s ♭3. The line does not resolve a leading tone to vi’s root.",
        sourceNote: "original second landing on vi; the bebop figure is unchanged",
        exampleTitle: "V7 to vi",
        pattern: [
          { root: 7, family: "dominant", beats: 4, qualities: DOMINANT, quality: "dominant7" },
          { root: 9, family: "minor", beats: 4, qualities: MINOR_SEVENTH, quality: "minor7" },
        ],
      },
    ],
  }),
  study({
    id: "classic-guide-tone-cadence",
    name: "Guide-Tone Cadence",
    concept: "Public concept: guide tones are the 3rd and 7th, and in a ii–V–I the 7th resolves down a half step to the next chord’s 3rd (Mark Levine, The Jazz Theory Book, 1995, p. 22, as quoted by Sean R. Smither, Music Theory Online 25.2, §1.3, https://mtosmt.org/issues/mto.19.25.2/mto.19.25.2.smither.html; Open Music Theory, “Jazz Voicings,” section “Two upper voices: the 3–7 voice leading paradigm,” Example 4, https://viva.pressbooks.pub/openmusictheory/chapter/jazz-voicings/). A tritone away, the 3rd and 7th are the same pitches (Robert Hutchinson, Music Theory for the 21st-Century Classroom, §31.7.1, https://musictheory.pugetsound.edu/mt21c/JazzChordVoicings.html). Original adaptation: one line states the 7th-to-3rd resolutions in series, entering on the & of 1. The shared ♭II7 pitch is spelled as the leading tone of I, not as C♭. Not a two-voice voicing and not a transcription.",
    keyQuality: "major",
    defaultKeyId: "C",
    learnBeats: 8,
    bars: [bar([chord(2, "minor7", 2), chord(7, "dominant7", 2)]), bar([chord(0, "major7")])],
    elements: [
      rest(0.5), n(5, 3, 0.5), n(12, 7, 1), n(11, 6, 1), n(5, 3, 1),
      n(4, 2, 2), n(0, 0, 2),
    ],
    summary: "Enter on the & of 1 with the 3rd of ii, rise to its 7th, step to the 3rd of V, then to the 7th of V. Resolve that 7th down to the 3rd of I and finish on the root.",
    context: "Major · guide-tone cadence",
    applications: [
      {
        id: "two-five-one",
        label: "ii–V–I",
        description: "Two beats of ii, two beats of V, then I. The offbeat note is the 3rd of ii. The octave is its 7th and steps down to the 3rd of V. The next 4th is the 7th of V and steps down to the 3rd of I, then the root. One melody states both resolutions. Minor sixth is excluded because the 7th of ii is in the line. The arrival has no major seventh, so major sixth fits.",
        sourceNote: "original single-line ii–V–I on the guide-tone resolution",
        exampleTitle: "ii–V–I",
        pattern: [
          { root: 2, family: "minor", beats: 2, qualities: MINOR_SEVENTH, quality: "minor7" },
          { root: 7, family: "dominant", beats: 2, qualities: DOMINANT, quality: "dominant7" },
          { root: 0, family: "major", beats: 4, qualities: MAJOR_WITH_SIXTH, quality: "major7" },
        ],
      },
      {
        id: "tritone-sub",
        label: "ii–♭II7–I",
        description: "The same pitches over ii, the dominant a half step above I, and I. That dominant shares V’s 3rd and 7th. The 7th is spelled as the leading tone of I, not as a flat seventh letter on ♭II. The 3rd of I is still the arrival.",
        sourceNote: "original ♭II7 reading; same pitches, leading-tone spelling kept",
        exampleTitle: "ii–♭II7–I",
        pattern: [
          { root: 2, family: "minor", beats: 2, qualities: MINOR_SEVENTH, quality: "minor7" },
          { root: 1, family: "dominant", beats: 2, qualities: DOMINANT, quality: "dominant7" },
          { root: 0, family: "major", beats: 4, qualities: MAJOR_WITH_SIXTH, quality: "major7" },
        ],
      },
    ],
  }),
  study({
    id: "classic-blue-third",
    name: "Blue Third",
    concept: "Public concept: over a major-third blues chord, ♭3 clashes with 3, and on a keyboard that lowered third is a semitone below the major third (Open Music Theory, “Blues Melodies and the Blues Scale,” section “The Blues Scale,” Example 4, https://viva.pressbooks.pub/openmusictheory/chapter/blues-melodies-and-the-blues-scale/; Wikipedia, “Blue note,” section “Origins and meaning,” https://en.wikipedia.org/wiki/Blue_note). Original adaptation: an offbeat 5th and ♭7, then one eighth of ♭3 resolving up to a dotted-quarter major 3rd. Not a blues-scale run and not a transcription.",
    keyQuality: "major",
    defaultKeyId: "F",
    elements: [rest(0.5), n(7, 4, 0.5), n(10, 6, 1), n(3, 2, 0.5), n(4, 2, 1.5)],
    bars: [bar([chord(7, "minor7", 2), chord(0, "dominant7", 2)])],
    summary: "Enter on the & of 1 with the 5th, then ♭7. On the dominant, play ♭3 for one eighth and hold the major 3rd.",
    context: "Dominant · blue third",
    applications: [
      {
        id: "into-dominant",
        label: "Minor into the dominant",
        description: "The 5th and ♭7 of the dominant are the root and ♭3 of the minor seventh a fifth above, so they take the first two beats. On the dominant, ♭3 lasts one eighth and resolves up to the major 3rd. Half-diminished, sus, altered, and sharp-nine chords are excluded. The blue note is melodic; it does not ask for a sharp-nine chord.",
        sourceNote: "original placement: two beats of the minor seventh a fifth above, then the dominant",
        exampleTitle: "Minor into dominant",
        pattern: [
          { root: 7, family: "minor", beats: 2, qualities: MINOR_SEVENTH, quality: "minor7" },
          { root: 0, family: "dominant", beats: 2, qualities: DOMINANT, quality: "dominant7" },
        ],
      },
      {
        id: "dominant-home",
        label: "Dominant seventh",
        description: "The same line over one unaltered dominant. The 5th and ♭7 are chord tones, ♭3 is the blue note for one eighth, and the major 3rd is the note it resolves to. Sus, altered, and sharp-nine qualities are excluded.",
        sourceNote: "original dominant vamp of the same blue-third phrase",
        exampleTitle: "Dominant seventh vamp",
        pattern: [{ root: 0, family: "dominant", beats: 4, qualities: DOMINANT, quality: "dominant7" }],
      },
    ],
  }),
];
