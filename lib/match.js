import { createRequire } from 'module';
const require = createRequire(import.meta.url);
export const { matchCode, norm } = require('../match.cjs');
