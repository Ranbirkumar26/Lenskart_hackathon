// Translate recurring shop-floor phrases before English retrieval. Only use a
// complete rewrite when all remaining words are part of a simple how-to question.
const phrases = [
  [/\b(?:laal|lal|kempu|kempuu|red)\s+(?:stop\s+)?(?:screen|skrin|skreen|display)\b/gi,'red STOP screen'],
  [/\b(?:phata|fata|harida)\s+(?:label|tag)\b/gi,'torn label'],
  [/\b(?:galat|galath|tappu|thappu)\s+(lens|frame|item)\b/gi,'wrong $1'],
  [/\b(?:bandre|bandare|bandaga|aane par|aaye to|aaye toh)\b/gi,'when it appears'],
  [/\b(?:aa gayi|aa gai|aa gaya|aa gya|aa rahi|aa rha|aa raha|aagayi|aagaya|bandide|banthu|bantu)\b/gi,'appeared'],
  [/\b(?:kya|kya ab|kaise)\s+(?:karu+n?|karoon|kare+n?|karna hai|kru+n?|karna chahiye)\b/gi,'what should I do'],
  [/\b(?:enu|yen[u]?|en)\s*(?:maa?d(?:a)?be[kq]+u?|maa?dli|maa?dodu)\b/gi,'what should I do'],
  [/\b(?:scan|read)\s+(?:nahin? ho rah[ai](?: hai)?|nhi ho rha|agta illa|aagta illa|agalla|aagalla|aagthilla)\b/gi,'will not scan'],
  [/\b(?:pehle|pahle|sabse pehle|modalu|modlu)\b/gi,'first'],
  [/\b(?:parchi|parchiyaan|chiti|cheeti)\b/gi,'slip'],
  [/\b(?:kyun|kyu|kyon|kyo|yaake|yake)\b/gi,'why'],
  [/\b(?:ruka|roka|ruk gaya|rok diya|nillisidru|nillisi)\b/gi,'blocked']
];

export function prepareQuestion(input) {
  const text = input.normalize('NFKC').trim().replace(/\s+/g,' ');
  const hint = phrases.reduce((s,[pattern,replacement])=>s.replace(pattern,replacement), text);
  const rest = hint.toLowerCase().replace(/\b(?:what should i do|when it appears|appeared|ab|hai|h|toh?|par|pe|aayi|aaya|if|i|see|the|a|on|now|what|do|should|when|appears|please|screen par)\b/g,' ').replace(/[?,!.\s]+/g,' ').trim();
  if (rest==='red stop screen') return {english:'What should I do on a red STOP screen?'};
  if (/^(?:barcode|qr|qr code|label) will not scan$/.test(rest)) return {english:'What should I do if a barcode or QR label will not scan?'};
  return {hint};
}

// Keep identifiers and signed lens powers intact even when the model translates.
export function keepsValues(source,translated) {
  const values = s => (s.toUpperCase().match(/\b(?:ORD|LNS|FRM)[ -][A-Z0-9-]+|[+-]?\d+(?:\.\d+)?/g)||[])
    .map(v=>v.replace(' ','-')).sort().join('|');
  return values(source)===values(translated);
}
