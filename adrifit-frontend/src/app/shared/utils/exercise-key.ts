/**
 * Key that matches an exercise name to its demonstration video: lower case, no accents, single spaces and no
 * punctuation ("Press  Banca " = "press banca"). Same rule as the backend (video/service/ExerciseKeys).
 */
export function exerciseKey(name: string | null | undefined): string {
  return (name ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .slice(0, 150);
}
