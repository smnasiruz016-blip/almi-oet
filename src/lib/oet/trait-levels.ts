/**
 * THE THREE WORDS SHOWN BESIDE A CRITERION. ONE DEFINITION, for Writing and Speaking.
 *
 * Until RR-472b these words were also the marks: 1, 0.6 and 0.3, averaged. Three steps could not tell a C+ from a B. The marks now
 * live in criteria.ts, on OET's own published scale for each criterion, and the word is derived from the mark (levelOf). Results
 * stored before that keep their words and points; productive-scale.ts still knows how to read them.
 */

/** The levels, in descending order. */
export const TRAIT_LEVELS = ["strong", "adequate", "limited"] as const;

export type TraitLevel = (typeof TRAIT_LEVELS)[number];
