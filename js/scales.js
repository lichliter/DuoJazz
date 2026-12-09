/** One-octave ascending scales: tonic through the upper tonic, in quarter notes, over two 4/4 bars. */

export const SCALE_TYPES = [
  {
    id: "major",
    title: "Major",
    keyQuality: "major",
    intervals: [0, 2, 4, 5, 7, 9, 11, 12],
    backing: "major7",
  },
  {
    id: "natural-minor",
    title: "Natural minor",
    keyQuality: "minor",
    intervals: [0, 2, 3, 5, 7, 8, 10, 12],
    backing: "minor7",
  },
  {
    id: "harmonic-minor",
    title: "Harmonic minor",
    keyQuality: "minor",
    intervals: [0, 2, 3, 5, 7, 8, 11, 12],
    backing: "minormaj7",
  },
  {
    id: "melodic-minor",
    title: "Melodic minor",
    keyQuality: "minor",
    intervals: [0, 2, 3, 5, 7, 9, 11, 12],
    backing: "minor6",
  },
];

function scaleElements(scale) {
  return scale.intervals.map((interval, step) => ({
    type: "note",
    interval,
    beats: 1,
    diatonicStep: step,
  }));
}

/** Foundation module only. Charts and lick applications stay on their own builders. */
export function buildScaleExercises() {
  const licks = [];
  const forms = {};
  const applications = [];
  const module = {
    id: "scales",
    number: 1,
    name: "Scales",
    lickId: "scale-major",
    foundation: true,
    pathSections: SCALE_TYPES.map((scale) => ({
      id: scale.id,
      title: scale.title,
      lessonField: "scaleId",
    })),
    lessons: [],
  };
  for (const scale of SCALE_TYPES) {
    const id = `scale-${scale.id}`;
    const elements = scaleElements(scale);
    const chord = { intervalFromTonic: 0, quality: scale.backing, durationBeats: 4 };
    licks.push({
      id,
      name: scale.title,
      shortName: scale.title,
      keyQuality: scale.keyQuality,
      defaultKeyId: "C",
      octave: -1,
      pickupBeats: 0,
      learnBeats: 8,
      elements,
    });
    forms[id] = {
      id,
      title: scale.title,
      shortTitle: scale.title,
      keyQuality: scale.keyQuality,
      bars: [{ chords: [chord] }, { chords: [{ ...chord }] }],
    };
    applications.push({
      id,
      lickId: id,
      formId: id,
      label: scale.title,
      copyKind: "learn",
      cellTonicInterval: 0,
      phraseStartBar: 1,
      leadIn: [],
      resolve: [],
      spots: [{ bar: 1, anchorInterval: 0, elements }],
    });
    for (const kind of ["learn", "master"]) {
      const label = kind === "learn" ? "Learn" : "Master";
      module.lessons.push({
        id: `scales-${scale.id}-${kind}`,
        kind,
        applicationId: id,
        title: `${label} ${scale.title}`,
        coverTitle: `${label} ${scale.title}`,
        summary: "Play the scale in order on your instrument.",
        context: "Scales",
        defaultKeyId: "C",
        scales: true,
        scaleId: scale.id,
        keyQuality: scale.keyQuality,
        qualityTitle: scale.title,
        moduleId: module.id,
        moduleName: module.name,
        moduleNumber: module.number,
        sleeve: kind === "learn" ? "amber" : "teal",
      });
    }
  }
  return { module, licks, forms, applications };
}
