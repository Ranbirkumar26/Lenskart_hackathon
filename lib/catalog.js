// MOCK DATA ONLY. Keep in sync with /data.js (browser copy).
export const CATALOG = {
  'FRM-E14567-BLK': { kind: 'frame', name: 'Full-rim rectangle, matte black' },
  'FRM-S2210-GLD':  { kind: 'frame', name: 'Round metal, gold' },
  'FRM-K0931-BLU':  { kind: 'frame', name: 'Kids flexi, blue' },
  'LNS-BLU-125':    { kind: 'lens',  name: 'Blue Cut, SPH -1.25' },
  'LNS-PRG-200':    { kind: 'lens',  name: 'Progressive, ADD +2.00' },
  'LNS-AR-075':     { kind: 'lens',  name: 'Anti-glare, SPH -0.75' },
  'LNS-BLU-175':    { kind: 'lens',  name: 'Blue Cut, SPH -1.75' },
};
export const ORDERS = {
  'ORD-1042': { customer: 'A. Sharma', frame: 'FRM-E14567-BLK', lens: 'LNS-BLU-125' },
  'ORD-1043': { customer: 'R. Iyer',   frame: 'FRM-S2210-GLD',  lens: 'LNS-PRG-200' },
  'ORD-1044': { customer: 'K. Das',    frame: 'FRM-K0931-BLU',  lens: 'LNS-AR-075'  },
};
export const KNOWN = [...Object.keys(ORDERS), ...Object.keys(CATALOG)];
export function kindOf(code) {
  if (ORDERS[code]) return 'slip';
  return CATALOG[code] ? CATALOG[code].kind : null;
}
