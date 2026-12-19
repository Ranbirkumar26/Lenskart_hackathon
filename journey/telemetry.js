// Keep only timing and routing metadata on this device. No question, image or extracted text.
export const routeNames = {
  auto:'Automatic', bedrock:'Bedrock · Claude', 'bedrock-gpt':'Bedrock · GPT',
  claude:'Claude API', openai:'OpenAI · GPT', local:'Local CPU · Qwen',
  rules:'Local rules', escalation:'Staff review', guide:'Guide shortcut',
  trained:'SKU reader', tesseract:'Tesseract'
};
export const routeName = id => Object.hasOwn(routeNames,id) ? routeNames[id] : 'Unavailable';
export function logRoute(key, type, source, attempts=[], runId=null) {
  const last = JSON.parse(localStorage.getItem('saathi.v1.routes') || '[]');
  last.unshift({key,type,source,attempts,runId,time:Date.now()});
  localStorage.setItem('saathi.v1.routes',JSON.stringify(last.slice(0,30)));
}
