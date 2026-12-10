import type { PairIndices, PairKey } from '../types/vault';

export const PBKDF2_ITERATIONS = 300_000;
export const RECOVERY_PBKDF2_ITERATIONS = 600_000;

export const PAIRS: ReadonlyArray<{ key: PairKey; indices: PairIndices }> = [
  { key: '01', indices: [0, 1] },
  { key: '02', indices: [0, 2] },
  { key: '12', indices: [1, 2] },
];

export const BUILTIN_CATEGORIES = [
  'Banking',
  'Email',
  'Social',
  'Shopping',
  'Work',
  'Other',
] as const;

export const QUESTION_BANK = [
  ['school-last', 'Which school did you attend for your last year of schooling?'],
  ['school-first', 'What was the name of the first school you ever attended?'],
  ['mother-town', 'In which town or village was your mother born?'],
  ['friend', 'What was the first name of your closest friend in primary school?'],
  ['first-phone', 'What was the brand and model of your first mobile phone?'],
  ['pet', 'What was the name of your first pet, or the pet you loved most as a child?'],
  ['street', 'What was the name of the street or lane where you grew up?'],
  ['film', 'What was the first film you watched in a cinema hall?'],
  ['teacher', 'What was the surname of your favourite teacher?'],
  ['nick', 'What was your nickname as a child?'],
  ['hospital', 'In which hospital or town were you born?'],
  ['first-ride', 'What was the make and model of your first bike or car?'],
  ['college', 'Which college or institute did you join first after school?'],
  ['first-job', 'What was the name of your first employer or first internship?'],
  ['grandfather', "What is your maternal grandfather's first name?"],
  ['trip', 'Where did you go on your first long trip away from home?'],
] as const;

export const QUESTION_MAP: Record<string, string> = Object.fromEntries(QUESTION_BANK);

export const USERNAME_REGEX = /^[A-Za-z0-9._-]{3,24}$/;
