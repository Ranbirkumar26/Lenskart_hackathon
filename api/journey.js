import { body, send } from '../lib/http.js';
import { sb } from '../lib/db.js';
import { generateJson, has } from '../lib/llm.js';
import { intents } from '../journey/advice.js';
import { stages, uuid } from '../journey/order.js';

// A random shipment key scopes each synthetic demo log. No order or product data is synced.
const memory = new Map();
const kinds = ['matched','blocked','packed','misrouted','received','held','completed'];
function safeEvent(e) {
  return e && typeof e.id === 'string' && uuid.test(e.id) && typeof e.station === 'string' && kinds.includes(e.kind) && /^[A-Z0-9][A-Z0-9._+-]{0,31}$/.test(e.station)
    && (['matched','blocked'].includes(e.kind) ? stages.includes(e.step) : e.step === '')
    && Number.isSafeInteger(e.time) && e.time > 0 && e.time < 1e14;
}
export default async function handler(req,res) {
  if (req.method !== 'POST') return send(res,405,{error:'POST only'});
  try {
    const {key,events,question} = await body(req);
    if (typeof question === 'string') {
      // Optional routing only. Product facts and answers remain on the device.
      if (!has.openai() && !has.gemini()) return send(res,200,{intent:'unknown'});
      const {data} = await generateJson({
        system:'Classify an eyewear store question. Return JSON with only intent: history (packing errors), frame (model), lens (explain lens features), policy (price or warranty), service (repairs or returns), or unknown (medical advice or other).',
        prompt:question.slice(0,300),maxTokens:150
      });
      return send(res,200,{intent:intents.includes(data.intent) ? data.intent : 'unknown'});
    }
    if (typeof key !== 'string' || !uuid.test(key) || !Array.isArray(events) || events.length > 100 || !events.every(safeEvent))
      return send(res,400,{error:'Invalid shipment events'});
    const rows = events.map(({id,kind,station,step,time}) => ({shipment:key,id,kind,station,step,time}));
    if (!sb) {
      if (!memory.has(key) && memory.size >= 500) memory.delete(memory.keys().next().value);
      const log = memory.get(key) || new Map();
      for (const row of rows) if (!log.has(row.id) && log.size < 1000) log.set(row.id,row);
      memory.set(key,log);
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
