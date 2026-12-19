// Optional, server-side preview speech. No stored recordings, S3 bucket or batch jobs.
import { awsCredentialsProvider } from '@vercel/oidc-aws-credentials-provider';
import { TranscribeStreamingClient, StartStreamTranscriptionCommand } from '@aws-sdk/client-transcribe-streaming';
import { PollyClient, SynthesizeSpeechCommand } from '@aws-sdk/client-polly';

const region = process.env.SPEECH_REGION || 'ap-south-1';
const roleArn = process.env.SPEECH_ROLE_ARN;
const options = {region,maxAttempts:1};
if (roleArn) options.credentials = awsCredentialsProvider({
  roleArn,roleSessionName:'packing-check-speech',durationSeconds:900,clientConfig:{region,maxAttempts:1}
});
export const recognition = !!roleArn && process.env.SPEECH_TRANSCRIBE === '1';
export const synthesis = !!roleArn && process.env.SPEECH_POLLY === '1';
const languages = {en:'en-IN',hi:'hi-IN',kn:'kn-IN'};
let transcriber, reader;

// 16 kHz mono signed little-endian samples. Send 100 ms chunks at audio cadence.
async function* inputAudio(bytes,signal) {
  for(let start=0;start<bytes.length && !signal.aborted;start+=3200) {
    if(start) await new Promise(resolve=>setTimeout(resolve,100));
    yield {AudioEvent:{AudioChunk:bytes.subarray(start,start+3200)}};
  }
}
export function parseClip(audio,lang) {
  if(!Object.hasOwn(languages,lang) || typeof audio!=='string' || audio.length>640000 ||
     !/^[A-Za-z0-9+/]+={0,2}$/.test(audio)) return null;
  const bytes=Buffer.from(audio,'base64');
  if(bytes.length<8000 || bytes.length>480000 || bytes.length%2 || bytes.toString('base64')!==audio)return null;
  return bytes;
}
export async function recognize(bytes,lang) {
  if(!recognition)throw Error('Speech disabled');
  transcriber ||= new TranscribeStreamingClient(options);
  const signal=AbortSignal.timeout(24000);
  const response=await transcriber.send(new StartStreamTranscriptionCommand({
    LanguageCode:languages[lang],MediaEncoding:'pcm',MediaSampleRateHertz:16000,
    AudioStream:inputAudio(bytes,signal)
  }),{abortSignal:signal});
  const lines=[];
  for await(const event of response.TranscriptResultStream) {
    for(const result of event.TranscriptEvent?.Transcript?.Results || []) {
      if(!result.IsPartial && result.Alternatives?.[0]?.Transcript)lines.push(result.Alternatives[0].Transcript);
    }
  }
  return {text:lines.join(' ').trim(),provider:'amazon-transcribe'};
}
export async function narrate(text,lang) {
  if(!synthesis || !['en','hi'].includes(lang))throw Error('Voice unavailable');
  reader ||= new PollyClient(options);
  const r=await reader.send(new SynthesizeSpeechCommand({
    Text:text,TextType:'text',OutputFormat:'mp3',Engine:'neural',LanguageCode:languages[lang],VoiceId:'Kajal'
  }),{abortSignal:AbortSignal.timeout(9000)});
  return {audio:Buffer.from(await r.AudioStream.transformToByteArray()),mime:'audio/mpeg',provider:'amazon-polly'};
}
