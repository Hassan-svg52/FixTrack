/** Mirrors the server's password rule (validators/common.ts) for instant inline feedback. */
export const passwordProblem = (p: string) => (!p ? 'Choose a password' : p.length < 8 ? 'At least 8 characters' : !/[A-Za-z]/.test(p) || !/\d/.test(p) ? 'Use letters and numbers' : '');
