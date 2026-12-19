// Answer exact shipment questions from the selected record, even offline.
// Send only a bounded snapshot of the selected synthetic order for free-form Q&A.
import {stages,types,createOrder} from './order.js';
import {classify,advise,languages} from './advice.js';

export function snapshot(run){
  if(!run)return null;
  const {id,store,frame,left,right,type}=run.order;
  const count=kind=>run.events.filter(e=>e.kind===kind).length;
  const state=run.done||count('completed')?'completed':run.received||count('received')?'received':
    run.package||count('packed')?'packed':run.step||run.events.length?'packing':'created';
  const misses=stages.map(k=>Math.max(run.misses[k],run.events.filter(e=>e.kind==='blocked'&&e.step===k).length));
  return {id,store,frame,left,right,type,state,misses,held:count('held'),misrouted:count('misrouted')};
}
const states={
  created:['Awaiting factory scan','फैक्ट्री में स्कैन बाकी है','ಫ್ಯಾಕ್ಟರಿ ಸ್ಕ್ಯಾನ್ ಬಾಕಿ ಇದೆ'],
  packing:['Packing in progress','पैकिंग चल रही है','ಪ್ಯಾಕಿಂಗ್ ನಡೆಯುತ್ತಿದೆ'],
  packed:['Packed, awaiting store receipt','पैकिंग पूरी है, स्टोर में रिसीव करना बाकी है','ಪ್ಯಾಕಿಂಗ್ ಮುಗಿದಿದೆ, ಅಂಗಡಿಯಲ್ಲಿ ಸ್ವೀಕರಿಸಬೇಕು'],
  received:['Received at the store, awaiting pickup','स्टोर में मिल गया है, ग्राहक को देना बाकी है','ಅಂಗಡಿಯಲ್ಲಿ ಸ್ವೀಕರಿಸಲಾಗಿದೆ, ಗ್ರಾಹಕರಿಗೆ ನೀಡುವುದು ಬಾಕಿ ಇದೆ'],
  completed:['Handover complete','ग्राहक को दे दिया गया है','ಗ್ರಾಹಕರಿಗೆ ನೀಡಲಾಗಿದೆ']
};
export function evidence(data){
  if(!data)return null;
  const {id,store,frame,left,right,type}=createOrder(data);
  const {state,misses,held,misrouted}=data;
  if(!Object.hasOwn(states,state)||!Array.isArray(misses)||misses.length!==3||
      ![...misses,held,misrouted].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=999999))throw Error('Invalid shipment summary');
  const dispatched=['packed','received','completed'].includes(state);
  return {id:'J1',ref:'Shipment '+id,kind:'shipment',text:JSON.stringify({
    order:id,destination:store,frame,leftPacket:left,rightPacket:right,lensType:type,
    status:states[state][0],blockedAttempts:{frame:misses[0],left:misses[1],right:misses[2]},
    allThreeLabelsMatched:dispatched,
    correctedBeforeDispatch:dispatched?stages.filter((k,n)=>misses[n]>0):[],
    wrongStoreScans:misrouted,pickupBlocks:held
  })};
}
export function orderAnswer(run,question,lang){
  if(!run)return null;
  const info=snapshot(run),i=Math.max(0,languages.indexOf(lang));
  const {id,store,frame,left,right,type,state,misses}=info;
  const q=question.toLowerCase();
  const say=(...text)=>({answer:text[i],citations:[{ref:'Shipment '+id}],local:true});
  const explicit=question.toUpperCase().match(/\b(?:LK|ORD|LKB)-[A-Z0-9._+-]+/g)||[];
  if(explicit.some(code=>code.replace(/\.$/,'')!==id))
    return say('Select the matching shipment first.','पहले सही ऑर्डर चुनें।','ಮೊದಲು ಸರಿಯಾದ ಆರ್ಡರ್ ಆಯ್ಕೆಮಾಡಿ.');
  const intent=classify(q);
  if(intent==='unknown')return null;
  const reference=q.includes(id.toLowerCase())||/this order|my order|this package|is order|iss order|ye order|mera order|ಈ ಆರ್ಡರ್|इस ऑर्डर/.test(q);
  const status=states[state][i];
  const lens=types.indexOf(type);
  const name=[types,['सिंगल विज़न','प्रोग्रेसिव','एंटी रिफ्लेक्टिव','दर्ज नहीं है'],['ಸಿಂಗಲ್ ವಿಷನ್','ಪ್ರೋಗ್ರೆಸಿವ್','ಪ್ರತಿಫಲನ ವಿರೋಧಿ','ದಾಖಲಾಗಿಲ್ಲ']][i][lens];
  // Procedure questions still need the SOP even if they mention an item or a mistake.
  if(!reference && /what if|what should|how (can|do|should)|what to do|kya kar|madbeku|meaning of|happens if|क्या कर|ಮಾಡಬೇಕು/.test(q))return null;
  if(/wrong store|misrout|pickup block|गलत स्टोर|ತಪ್ಪು ಅಂಗಡಿ/.test(q))
    return say('Wrong store scans '+info.misrouted+'. Pickup blocks '+info.held+'.','गलत स्टोर स्कैन '+info.misrouted+'। पिकअप ब्लॉक '+info.held+'।','ತಪ್ಪು ಅಂಗಡಿ ಸ್ಕ್ಯಾನ್ '+info.misrouted+'. ಪಿಕಪ್ ತಡೆ '+info.held+'.');
  if(/mistake|correction|corrected|error|wrong|problem|issue|history|galat|galti|gadbad|tappu|thappu|गलत|गलती|दिक्कत|ತಪ್ಪು|ಸಮಸ್ಯೆ/.test(q) && (reference||!/what if|what to do|should i|how to|kya kar|madbeku|meaning|means|happens if/.test(q)) || reference&&/block|ruka|roka|रोका|ನಿಲ್ಲಿ/.test(q)){
    if(['received','completed','packed'].includes(state)){
      const result=advise({...run,misses:Object.fromEntries(stages.map((k,n)=>[k,misses[n]]))},'history',lang);
      const includeStatus=/pickup|handover|status|delivered|collected|स्थिति|ಸ್ಥಿತಿ/.test(q);
      return {answer:(includeStatus?status+'. ':'')+result.text,citations:[{ref:'Shipment '+id}],local:true};
    }
    const total=misses.reduce((a,b)=>a+b,0);
    return say(status+'. Blocked scans '+total+'.',status+'। गलत स्कैन '+total+'।',status+'. ತಪ್ಪು ಸ್ಕ್ಯಾನ್ '+total+'.');
  }
  if(/which store|destination|store (code|id|name)|kaun.*store|kis.*store|kahan|yava.*store|ಯಾವ ಅಂಗಡಿ|किस स्टोर|कौन से स्टोर/.test(q))
    return say('Destination store '+store+'.','स्टोर कोड '+store+'।','ಅಂಗಡಿ ಕೋಡ್ '+store+'.');
  if(/status|where is|where.s|delivered|handed over|collected|has .*arrived|received|stithi|स्थिति|ಸ್ಟೇಟಸ್|ಸ್ಥಿತಿ/.test(q))
    return say(id+'. '+status+'. Store '+store+'.',id+'। '+status+'। स्टोर '+store+'।',id+'. '+status+'. ಅಂಗಡಿ '+store+'.');
  if(/order (id|number|no\b)|pickup (reference|id)|ऑर्डर (आईडी|नंबर)|ಆರ್ಡರ್ ಐಡಿ/.test(q))
    return say('Order ID '+id+'.','ऑर्डर आईडी '+id+'।','ಆರ್ಡರ್ ಐಡಿ '+id+'.');
  if(/(?:\bleft\b|\bright\b|both lenses|packet (code|id)|बाय|दाय|ಎಡ|ಬಲ)/.test(q)&&!/power|prescription|meaning|why|how|should/.test(q))
    return say('Left packet '+left+'. Right packet '+right+'.','बायाँ पैकेट '+left+'। दायाँ पैकेट '+right+'।','ಎಡ ಪ್ಯಾಕೆಟ್ '+left+'. ಬಲ ಪ್ಯಾಕೆಟ್ '+right+'.');
  if(intent==='frame'&&!/how|why|meaning|what is a |scan|barcode|broken/.test(q))
    return say('Frame SKU '+frame+'.','फ्रेम कोड '+frame+'।','ಫ್ರೇಮ್ ಕೋಡ್ '+frame+'.');
  if(intent==='lens'&&(reference||/which lens|lens type|type of lens|kaun.*lens|yava.*lens|कौन.*लेंस|ಯಾವ.*ಲೆನ್ಸ್/.test(q))&&!/how|why|benefit|price|power|coating/.test(q)){
    const text=advise(run,'lens',lang).text;
    return say(name+'. '+text,name+'। '+text,name+'. '+text);
  }
  if(/order details|order summary|summari[sz]e|about this order|order mein kya|order me kya|ऑर्डर की जानकारी|ಆರ್ಡರ್ ವಿವರ/.test(q)||q.trim()===id.toLowerCase())
    return say(id+'. '+status+'. Store '+store+'. Frame '+frame+'. '+name+'. Left '+left+', right '+right+'.',
      id+'। '+status+'। स्टोर '+store+'। फ्रेम '+frame+'। '+name+'। बायाँ '+left+', दायाँ '+right+'।',
      id+'. '+status+'. ಅಂಗಡಿ '+store+'. ಫ್ರೇಮ್ '+frame+'. '+name+'. ಎಡ '+left+', ಬಲ '+right+'.');
  return null;
}

export async function askStaff(question,lang,provider,run){
  const local=orderAnswer(run,question,lang);
  if(local)return local;
  const response=await fetch('/api/ask',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({question,lang,provider,shipment:snapshot(run)}),signal:AbortSignal.timeout(30000)});
  if(!response.ok)throw Error('Help service unavailable');
  return response.json();
}
