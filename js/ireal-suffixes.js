/**
 * iReal written suffix → DuoJazz quality id.
 * Shared by the playlist importer and the catalog matcher.
 * Unlisted suffixes are left unset. This module has no Node APIs.
 */

export const IREAL_SUFFIX_QUALITY = Object.freeze({
  "": "major",
  "-": "minor",
  "7": "dominant7",
  "-7": "minor7",
  "^7": "major7",
  h7: "halfdim7",
  "-7b5": "minor7b5",
  o7: "diminished7",
  "6": "major6",
  "-6": "minor6",
  "7b9": "dominant7b9",
  "7#9": "dominant7s9",
  "7#11": "dominant7s11",
  "7b13": "dominant7b13",
  "7#5": "dominant7s5",
  "7alt": "dominant7alt",
  "9": "dominant9",
  "7sus": "dominant7sus",
  "-^7": "minormaj7",
  "-11": "minor11",
  "-b6": "minorb6",
  "^7b5": "major7b5",
  maj7b5: "major7b5",
});

/** Plain object lookup. A missing suffix is undefined, not aliased to a nearby quality. */
export function qualityForIrealSuffix(suffix) {
  return IREAL_SUFFIX_QUALITY[suffix];
}
