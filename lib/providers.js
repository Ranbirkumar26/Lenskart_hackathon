// These are server-side settings. The browser can only select a route, never a URL or model ID.
import { BedrockRuntimeClient, ConverseCommand, InvokeModelCommand } from '@aws-sdk/client-bedrock-runtime';
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';

const env = process.env;
export const models = {
  bedrock: () => env.BEDROCK_CLAUDE_MODEL_ID,
  'bedrock-gpt': () => env.BEDROCK_GPT_MODEL_ID,
  claude: () => env.ANTHROPIC_MODEL || 'claude-haiku-4-5-20251001',
  openai: () => env.OPENAI_MODEL || 'gpt-4.1-mini',
  local: () => env.LOCAL_LLM_MODEL || 'qwen2.5-0.5b-instruct'
};
const region = () => env.BEDROCK_REGION || env.AWS_REGION;
// Vercel's infrastructure credentials alone do not grant access to our AWS account.
const bedrockReady = () => region() && (env.VERCEL !== '1' || env.BEDROCK_ROLE_ARN ||
  env.AWS_BEARER_TOKEN_BEDROCK || (env.AWS_ACCESS_KEY_ID && env.AWS_SECRET_ACCESS_KEY));
export const enabled = {
  bedrock: () => !!(bedrockReady() && models.bedrock()),
  'bedrock-gpt': () => !!(bedrockReady() && models['bedrock-gpt']()),
  claude: () => !!env.ANTHROPIC_API_KEY,
  openai: () => !!env.OPENAI_API_KEY,
  local: () => !!env.LOCAL_LLM_URL
};
export const preferredRoute = p => Object.hasOwn(models,p) ? p : 'auto';
export function plan(preference, image=false) {
  if (preference === 'local') return !image && enabled.local() ? ['local'] : [];
  return [...new Set([preferredRoute(preference),...Object.keys(models)])]
    .filter(p => p !== 'auto' && enabled[p]() && !(image && ['local','bedrock-gpt'].includes(p)));
}
const clientCache = new Map();
function bedrock() {
  const r = region();
  const roleArn = env.BEDROCK_ROLE_ARN;
  const key = JSON.stringify([r,roleArn]);
  if (!clientCache.has(key)) {
    const options = {region:r,maxAttempts:1};
    if (roleArn) {
      // Exchange Vercel's rotating identity token for short-lived STS credentials.
      options.credentials = awsCredentialsProvider({
        roleArn, roleSessionName:'packing-check-bedrock', durationSeconds:900,
        clientConfig:{region:r,maxAttempts:1}
      });
    }
    clientCache.set(key,new BedrockRuntimeClient(options));
  }
  return clientCache.get(key);
}

function imageParts(url) {
  const match = /^data:image\/(jpeg|png|webp);base64,([a-z0-9+/=]+)$/i.exec(url);
  if (!match) throw Error('Invalid image format');
  return {format:match[1],data:match[2]};
}

async function post(url, headers, body, signal) {
  const response = await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...headers},
    body:JSON.stringify(body),signal});
  if (!response.ok) throw Error('Provider HTTP '+response.status);
  return response.json();
}

export async function requestText(route, opts, signal) {
  const {system='',prompt,json=false,imageDataUrl,maxTokens=600} = opts;
  const instruction = [system,json?'Return only one valid JSON object.':''].filter(Boolean).join('\n');
  const model = models[route]();
  const image = imageDataUrl && imageParts(imageDataUrl);
  if (route === 'claude' || (route === 'bedrock' && image)) {
    const content = [{type:'text',text:prompt}];
    if (image) content.unshift({type:'image',source:{type:'base64',media_type:'image/'+image.format,data:image.data}});
    const message = {max_tokens:maxTokens,...(instruction && {system:instruction}),messages:[{role:'user',content}]};
    let result;
    if (route === 'bedrock') {
      // Keep the label as base64 in Claude's native Messages payload.
      const response = await bedrock().send(new InvokeModelCommand({
        modelId:model, contentType:'application/json', accept:'application/json',
        body:JSON.stringify({anthropic_version:'bedrock-2023-05-31',...message})
      }),{abortSignal:signal});
      result = JSON.parse(new TextDecoder().decode(response.body));
    } else {
      result = await post('https://api.anthropic.com/v1/messages',
        {'x-api-key':env.ANTHROPIC_API_KEY,'anthropic-version':'2023-06-01'},
        {model,...message},signal);
    }
    return result.content?.filter(c=>c.type==='text').map(c=>c.text).join('');
  }
  if (route.startsWith('bedrock')) {
    if (image) throw Error('This Bedrock route is text only');
    const result = await bedrock().send(new ConverseCommand({
      modelId:model, ...(instruction && {system:[{text:instruction}]}),
      messages:[{role:'user',content:[{text:prompt}]}],inferenceConfig:{maxTokens}
    }),{abortSignal:signal});
    return result.output?.message?.content?.map(c=>c.text || '').join('');
  }
  if (route === 'openai') {
    const content = [{type:'input_text',text:prompt}];
    if (image) content.push({type:'input_image',image_url:imageDataUrl,detail:'high'});
    const result = await post('https://api.openai.com/v1/responses',{Authorization:'Bearer '+env.OPENAI_API_KEY},{
      model,max_output_tokens:maxTokens,input:[...(instruction?[{role:'system',content:instruction}]:[]),{role:'user',content}],
      ...(json && {text:{format:{type:'json_object'}}})
    },signal);
    return result.output_text || result.output?.flatMap(o=>o.content || []).map(c=>c.text || '').join('');
  }
  // Only the fixed store topic task is delegated to the lightweight CPU model.
  if (route === 'local' && opts.task === 'topic') {
    const result = await post(env.LOCAL_LLM_URL,{}, {question:prompt},signal);
    return JSON.stringify({intent:result.intent});
  }
  throw Error('Unsupported task');
}
