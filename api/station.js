// Keep all original station endpoints in one function so the in-memory demo
// can share one warm instance. Supabase is required across instances and cold starts.
import check from '../station/check.js';
import review from '../station/review.js';
import trace from '../station/trace.js';
import ask from '../station/ask.js';
import drift from '../station/drift.js';

export const config = { maxDuration: 30 };
const handlers = {check,review,trace,ask,drift};
export default function handler(req,res) {
  const name = req.query?.stationRoute;
  if (typeof name !== 'string' || !Object.hasOwn(handlers,name)) {
    return res.status(404).json({error:'Unknown station route'});
  }
  res.setHeader('Cache-Control','private, no-store');
  return handlers[name](req,res);
}
