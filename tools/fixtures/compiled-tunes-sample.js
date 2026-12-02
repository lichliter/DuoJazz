/** Small COMPILED_TUNES fixture for the coverage CLI. Not a substitute for the real catalog. */
export const COMPILED_TUNES = [
  {
    id: "minor-vamp",
    title: "Minor Vamp",
    meter: "4/4",
    sections: [
      {
        bars: [
          [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 4 }],
          [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 4 }],
          [{ intervalFromTonic: 5, quality: "minor7", durationBeats: 4 }],
          [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 4 }],
        ],
      },
    ],
  },
  {
    id: "waltz",
    title: "Waltz",
    meter: "3/4",
    sections: [
      {
        bars: [
          [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 3 }],
          [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 3 }],
        ],
      },
    ],
  },
  {
    id: "odd-bar",
    title: "Odd Bar",
    meter: "4/4",
    bars: [
      { chords: [{ intervalFromTonic: 0, quality: "minor7", durationBeats: 3 }] },
    ],
  },
  {
    id: "altered-turnaround",
    title: "Altered Turnaround",
    timeSignature: "4/4",
    bars: [
      { chords: [{ root: 0, quality: "dominant7alt", beats: 4 }] },
      { chords: [{ root: 5, quality: "minor7", beats: 4 }] },
    ],
  },
];
