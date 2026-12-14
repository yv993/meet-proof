// We store only the birth YEAR (data minimisation), so ages are "this year minus birth year".
export function ageFromBirthYear(birthYear: number, now: Date = new Date()): number {
  return now.getUTCFullYear() - birthYear;
}

/** The latest birth year that is still 18+ this year (the database trigger uses the same rule). */
export function maxBirthYear(now: Date = new Date()): number {
  return now.getUTCFullYear() - 18;
}

/** Birth-year range for an age filter, inclusive. */
export function birthYearRange(minAge: number, maxAge: number, now: Date = new Date()) {
  const year = now.getUTCFullYear();
  return { from: year - maxAge, to: year - minAge };
}
