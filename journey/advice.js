import { stages, types } from './order.js';

export const languages = ['en','hi','kn'];
const topics = {
  policy: /price|cost|expensive|discount|money|warrant|guarantee|cover|keemat|kimat|meh[ae]ng|mah[ae]ng|daam|paisa|kitna|kitne|bele|eshtu|dubari|riyayiti|rate\b|कीमत|वारंटी|महंगा|दाम|ಬೆಲೆ|ವಾರಂಟಿ/i,
  service: /repair|return|exchange|broke|refund|replace|damage|scratch|loose|fit\b|after.sale|kharab|toot|tut gaya|[wv]a{1,2}pas|badal|marammat|murid|durasti|hintirug|riperi|टूट|खराब|मरम्मत|वापस|ದುರಸ್ತಿ|ಹಿಂತಿರುಗಿ/i,
  history: /factory|pack|mistake|wrong|issue|problem|history|block|corrected|happened|galat|galti|galathi|gadbad|sahi hua|roka|ruka|tappu|thappu|tappag|thappag|samasy|sari maad|enaytu|enayithu|दिक्कत|गलत|फैक्ट्री|पैक|ಸಮಸ್ಯೆ|ತಪ್ಪು/i,
  frame: /frame|chashm|chasm|kannadak|model|फ्रेम|ಫ್ರೇಮ್/i,
  lens: /lens|shees|kaanch|gajina|coating|glare|progressive|vision|लेंस|ಲೆನ್ಸ್/i
};
export const intents = Object.keys(topics);
export function classify(q) {
  if (/diagnos|headache|pain|dizz|prescri|dard|chakkar|jalan|novu|noovu|talenov|tale sut|दर्द|चक्कर|ನೋವು/i.test(q)) return 'unknown';
  return intents.find(k => topics[k].test(q));
}
const lens = [
  ['Single vision lenses have one viewing power per lens.', 'सिंगल विज़न में हर लेंस की एक पावर होती है।', 'ಸಿಂಗಲ್ ವಿಷನ್ ಲೆನ್ಸ್‌ಗೆ ಒಂದೇ ಪವರ್ ಇರುತ್ತದೆ.'],
  ['Progressive lenses have zones for distance, intermediate and near vision. Ask the optician to demonstrate them.', 'प्रोग्रेसिव लेंस में दूर, बीच और पास के लिए अलग हिस्से हैं। ऑप्टिशियन से इन्हें दिखाने को कहें।', 'ಪ್ರೋಗ್ರೆಸಿವ್ ಲೆನ್ಸ್‌ನಲ್ಲಿ ದೂರ, ಮಧ್ಯ ಮತ್ತು ಹತ್ತಿರ ನೋಡಲು ಬೇರೆ ಭಾಗಗಳಿವೆ. ಆಪ್ಟಿಷಿಯನ್ ಸಹಾಯ ಪಡೆಯಿರಿ.'],
  ['Anti-reflective coating reduces reflections from the lens surface. It does not eliminate all glare.', 'एंटी-रिफ्लेक्टिव कोटिंग लेंस की सतह पर प्रतिबिंब कम करती है। यह सारी चमक नहीं हटाती।', 'ಪ್ರತಿಫಲನ ವಿರೋಧಿ ಲೇಪನವು ಲೆನ್ಸ್ ಮೇಲಿನ ಪ್ರತಿಫಲನವನ್ನು ಕಡಿಮೆ ಮಾಡುತ್ತದೆ. ಎಲ್ಲ ಹೊಳಪನ್ನೂ ತಡೆಯುವುದಿಲ್ಲ.'],
  ['Check the product specification before describing this lens.', 'लेंस की जानकारी पहले उत्पाद विवरण में जाँचें।', 'ಲೆನ್ಸ್ ವಿವರಗಳನ್ನು ಮೊದಲು ಪರಿಶೀಲಿಸಿ.']
];
export function advise(run, intent, lang, catalog = {}) {
  const i = Math.max(0,languages.indexOf(lang));
  const o = run.order;
  const corrected = stages.filter(k => run.misses[k]).map(k =>
    [['frame','फ्रेम','ಫ್ರೇಮ್'],['left lens','बायाँ लेंस','ಎಡ ಲೆನ್ಸ್'],['right lens','दायाँ लेंस','ಬಲ ಲೆನ್ಸ್']][stages.indexOf(k)][i] + ' (' + run.misses[k] + ')').join(', ');
  const frame = Object.hasOwn(catalog,o.frame) && catalog[o.frame].kind === 'frame' ? catalog[o.frame].name : '';
  const messages = {
    history: corrected ? [`Corrected before dispatch: ${corrected}. All three labels then matched.`,`भेजने से पहले ठीक किया गया: ${corrected}। फिर तीनों लेबल सही मिले।`,`ಕಳುಹಿಸುವ ಮೊದಲು ಸರಿಪಡಿಸಲಾಗಿದೆ: ${corrected}. ಮೂರೂ ಲೇಬಲ್‌ಗಳು ಹೊಂದಿವೆ.`] :
      ['All three labels matched without a blocked scan.', 'तीनों लेबल पहली बार में सही मिले।', 'ಮೂರೂ ಲೇಬಲ್‌ಗಳು ಮೊದಲ ಬಾರಿಯೇ ಹೊಂದಿವೆ.'],
    lens: lens[types.indexOf(o.type)],
    frame: [`Frame label: ${o.frame}. ${frame || 'No model details in the demo catalog.'}`,`फ्रेम कोड: ${o.frame}। ${frame || 'मॉडल की जानकारी उपलब्ध नहीं है।'}`,`ಫ್ರೇಮ್ ಕೋಡ್: ${o.frame}. ${frame || 'ಮಾದರಿ ವಿವರಗಳಿಲ್ಲ.'}`],
    policy: ['Show the itemised invoice and compare the listed features. Check the current price and written warranty with the store lead before promising coverage or a discount.', 'बिल पर हर मद और सुविधा समझाएँ। छूट या वारंटी का वादा करने से पहले स्टोर लीड से शर्तें जाँचें।', 'ಬಿಲ್‌ನ ವಿವರಗಳನ್ನು ತೋರಿಸಿ. ರಿಯಾಯಿತಿ ಅಥವಾ ವಾರಂಟಿಯ ಭರವಸೆ ನೀಡುವ ಮೊದಲು ಅಂಗಡಿ ಮುಖ್ಯಸ್ಥರೊಂದಿಗೆ ಷರತ್ತುಗಳನ್ನು ಪರಿಶೀಲಿಸಿ.'],
    service: ['Check the invoice and inspect the item with the customer. Record the issue and consult the service desk before confirming a repair, return or replacement.', 'बिल जाँचें और ग्राहक के साथ सामान देखें। समस्या दर्ज करें और मरम्मत, वापसी या बदलाव से पहले सर्विस डेस्क से पूछें।', 'ಬಿಲ್ ಪರಿಶೀಲಿಸಿ ಮತ್ತು ಗ್ರಾಹಕರೊಂದಿಗೆ ವಸ್ತುವನ್ನು ನೋಡಿ. ಸಮಸ್ಯೆ ದಾಖಲಿಸಿ. ದುರಸ್ತಿ ಅಥವಾ ಬದಲಾವಣೆಗೂ ಮೊದಲು ಸೇವಾ ವಿಭಾಗವನ್ನು ಕೇಳಿ.'],
    unknown: ['I cannot verify that from this package or guide. Ask the store lead or optician.', 'इसकी पुष्टि नहीं हो सकी। स्टोर लीड या ऑप्टिशियन से पूछें।', 'ಇದನ್ನು ಖಚಿತಪಡಿಸಲು ಸಾಧ್ಯವಿಲ್ಲ. ಅಂಗಡಿ ಮುಖ್ಯಸ್ಥ ಅಥವಾ ಆಪ್ಟಿಷಿಯನ್ ಅವರನ್ನು ಕೇಳಿ.']
  };
  const text = (Object.hasOwn(messages,intent) ? messages[intent] : messages.unknown)[i];
  return {text: intent === 'policy' ? messages.lens[i] + ' ' + text : text,
    source: intent === 'history' ? 'Package scan record' : intent === 'frame' ? 'Package and demo catalog' : 'Demo store guide'};
}
