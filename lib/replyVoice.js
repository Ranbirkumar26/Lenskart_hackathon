// On-demand, CPU-only fallback for browsers without a matching system voice.
let engine;
export async function replyVoice(text,lang) {
  if (!['hi','kn','en'].includes(lang)) throw Error('Unsupported language');
  engine ??= import('@echogarden/espeak-ng-emscripten').then(async ({default:load})=>{
    const runtime=await load();
    return new runtime.eSpeakNGWorker();
  }).catch(e=>{engine=null;throw e;});
  const voice=await engine;
  // Synthesis is synchronous, so simultaneous requests cannot interleave voice changes.
  if (voice.set_voice(lang)!==0) throw Error('Missing voice');
  voice.set_rate(150);
  const rate=voice.get_samplerate(), parts=[];
  let size=0;
  voice.synthesize(text.replace(/[<>\[\]\u0000]/g,' '),pcm=>{
    size+=pcm.byteLength;
    if(size>3000000)return true;
    parts.push(Buffer.from(pcm.buffer,pcm.byteOffset,pcm.byteLength));
    return false;
  });
  if(!size || size>3000000)throw Error('Invalid audio size');
  return wav(parts,rate);
}

export function wav(parts,rate){
  const size=parts.reduce((n,part)=>n+part.length,0);
  if(!size || size>3000000)throw Error('Invalid audio size');
  const header=Buffer.alloc(44);
  header.write('RIFF');header.writeUInt32LE(size+36,4);
  header.write('WAVEfmt ',8);header.writeUInt32LE(16,16);
  header.writeUInt16LE(1,20);header.writeUInt16LE(1,22);
  header.writeUInt32LE(rate,24);header.writeUInt32LE(rate*2,28);
  header.writeUInt16LE(2,32);header.writeUInt16LE(16,34);
  header.write('data',36);header.writeUInt32LE(size,40);
  return Buffer.concat([header,...parts]);
}
