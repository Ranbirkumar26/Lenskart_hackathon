import { body, send, runGraph } from '../lib/http.js';
import { sb } from '../lib/db.js';
import { stages, uuid, eventTitles } from '../journey/order.js';

// A random shipment key scopes each synthetic demo log. No order or product data is synced.
const memory = new Map();
const kinds = Object.keys(eventTitles);
function safeEvent(e) {
  return e && typeof e.id === 'string' && uuid.test(e.id) && typeof e.station === 'string' && kinds.includes(e.kind) && /^[A-Z0-9][A-Z0-9._+-]{0,31}$/.test(e.station)
    && (['matched','blocked'].includes(e.kind) ? stages.includes(e.step) : e.step === '')
    && Number.isSafeInteger(e.time) && e.time > 0 && e.time < 1e14;
}
export default async function handler(req,res) {
  if (req.method !== 'POST') return send(res,405,{error:'POST only'});
  try {
    const {key,events,question,provider} = await body(req);
    if (typeof question === 'string') {
      if (!question.trim() || question.length > 300) return send(res,400,{error:'Use 1 to 300 characters'});
      // Reconnecting devices can flush scan events without loading the model clients.
      const [{ preferredRoute }, { storeGraph }] = await Promise.all([
        import('../lib/providers.js'), import('../lib/storeGraph.js')
      ]);
      const {out,runId} = await runGraph(storeGraph, {
        question:question.trim(), preference:preferredRoute(provider)
      }, ['store-guide']);
      return send(res,200,{intent:out.intent,source:out.source,attempts:out.attempts,runId});
    }
    if (typeof key !== 'string' || !uuid.test(key) || !Array.isArray(events) || events.length > 100 || !events.every(safeEvent))
      return send(res,400,{error:'Invalid shipment events'});
    const rows = events.map(({id,kind,station,step,time}) => ({shipment:key,id,kind,station,step,time}));
    if (!sb) {
      if (rows.length && !memory.has(key) && memory.size >= 500) memory.delete(memory.keys().next().value);
      const log = memory.get(key) || new Map();
      for (const row of rows) if (!log.has(row.id) && log.size < 1000) log.set(row.id,row);
      if (rows.length) memory.set(key,log);
      return send(res,200,{mode:'session',events:[...log.values()]});
    }
    const table = () => sb.from('journey_events');
    if (rows.length) {
      const {error} = await table().upsert(rows,{onConflict:'shipment,id',ignoreDuplicates:true});
      if (error) throw error;
    }
    const {data,error} = await table().select('id,kind,station,step,time').eq('shipment',key).order('time');
    if (error) throw error;
    send(res,200,{mode:'database',events:data});
  } catch {
    send(res,503,{error:'Journey service unavailable'});
  }
}
