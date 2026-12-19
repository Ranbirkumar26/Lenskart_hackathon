// CPU inference for Indic Tiny TTS by Sulabh Katiyar. Model and data credits in docs/speech.md.
import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {InferenceSession,Tensor} from 'onnxruntime-node';
import FFT from 'fft.js';
import {wav} from './replyVoice.js';

const root=join(process.cwd(),'node_modules','saathi-voices');
const voices=new Map();
let vocoder;
const session=file=>InferenceSession.create(join(root,file+'.onnx'),{
  executionProviders:['cpu'], intraOpNumThreads:1, interOpNumThreads:1, enableCpuMemArena:false
});
async function load(lang){
  const cfg=JSON.parse(await readFile(join(root,lang+'-config.json'),'utf8'));
  const [encoder,decoder,vocos]=await Promise.all([
    session(lang+'-text_encoder'),session(lang+'-flow_decoder'),
    vocoder??=session('vocoder').catch(e=>{vocoder=null;throw e;})
  ]);
  const speaker=cfg.voices[lang==='hi'?'female':'male'];
  const ids=new Map(cfg.vocab.symbols.map((s,i)=>[s.slice(2),i]));
  return {encoder,decoder,vocos,cfg,speaker,ids};
}

// Pronounce common interface terms and spell out unfamiliar codes and digits.
const words={
  hi:{
    abc:'ए बी सी डी ई एफ जी एच आई जे के एल एम एन ओ पी क्यू आर एस टी यू वी डब्ल्यू एक्स वाई ज़ेड',
    digits:'शून्य एक दो तीन चार पाँच छह सात आठ नौ',
    qr:'क्यू आर',stop:'स्टॉप',pass:'पास',label:'लेबल',scan:'स्कैन',read:'रीड',it:'इट',with:'विथ',
    "won't":'वोन्ट',ai:'ए आई',order:'ऑर्डर',frame:'फ्रेम',lens:'लेंस',blue:'ब्लू',cut:'कट',
    '+':'प्लस','-':'माइनस','.':'दशमलव','%':'प्रतिशत'
  },
  kn:{
    abc:'ಎ ಬಿ ಸಿ ಡಿ ಇ ಎಫ್ ಜಿ ಎಚ್ ಐ ಜೆ ಕೆ ಎಲ್ ಎಮ್ ಎನ್ ಓ ಪಿ ಕ್ಯೂ ಆರ್ ಎಸ್ ಟಿ ಯು ವಿ ಡಬ್ಲ್ಯೂ ಎಕ್ಸ್ ವೈ ಝೆಡ್',
    digits:'ಸೊನ್ನೆ ಒಂದು ಎರಡು ಮೂರು ನಾಲ್ಕು ಐದು ಆರು ಏಳು ಎಂಟು ಒಂಬತ್ತು',
    qr:'ಕ್ಯೂ ಆರ್',stop:'ಸ್ಟಾಪ್',pass:'ಪಾಸ್',label:'ಲೇಬಲ್',scan:'ಸ್ಕ್ಯಾನ್',read:'ರೀಡ್',it:'ಇಟ್',with:'ವಿತ್',
    "won't":'ವೋಂಟ್',ai:'ಎ ಐ',order:'ಆರ್ಡರ್',frame:'ಫ್ರೇಮ್',lens:'ಲೆನ್ಸ್',blue:'ಬ್ಲೂ',cut:'ಕಟ್',
    '+':'ಪ್ಲಸ್','-':'ಮೈನಸ್','.':'ಪಾಯಿಂಟ್','%':'ಶೇಕಡಾ'
  }
};
export function spokenText(text,lang){
  const dict=words[lang],letters=dict.abc.split(' '),digits=dict.digits.split(' ');
  return text.normalize('NFC').replace(/[’]/g,"'").replace(/[\u200c\u200d]/g,'')
    .replace(/[०-९೦-೯]/g,c=>String(c.charCodeAt(0)-(c<'೦'?0x966:0xce6)))
    .replace(/([A-Za-z])-(?=\d)/g,'$1 ')
    .replace(/(?<=\d)\.(?=\d)|[+\-](?=\d)|%/g,c=>' '+dict[c]+' ')
    .replace(/[0-9]/g,d=>' '+digits[d]+' ')
    .replace(/[A-Za-z]+(?:'[A-Za-z]+)?/g,w=>{
      const key=w.toLowerCase();
      const term=Object.hasOwn(dict,key)&&key!=='abc'&&key!=='digits'?dict[key]:
        [...key.replaceAll("'",'')].map(c=>letters[c.charCodeAt(0)-97]).join(' ');
      return ' '+term+' ';
    }).replace(/\s+/g,' ').replace(/ +([।.!?,])/g,'$1').trim();
}

// Reconstruct the Vocos 24 kHz waveform from a one-sided spectrum with a centered Hann window.
const size=1024,hop=256,fft=new FFT(size);
const hann=Float64Array.from({length:size},(_,i)=>0.5-0.5*Math.cos(2*Math.PI*i/size));
function waveform({real,imag}){
  const n=real.dims[2],len=(n-1)*hop;
  const spec=fft.createComplexArray(),frame=fft.createComplexArray();
  const samples=new Float32Array(len),scale=new Float32Array(len);
  for(let i=0;i<n;i++){
    for(let k=0;k<=size/2;k++){
      spec[2*k]=real.data[k*n+i];
      spec[2*k+1]=imag.data[k*n+i];
    }
    fft.completeSpectrum(spec);
    fft.inverseTransform(frame,spec);
    const offset=i*hop-size/2;
    for(let k=Math.max(0,-offset);k<Math.min(size,len-offset);k++){
      samples[offset+k]+=frame[2*k]*hann[k];
      scale[offset+k]+=hann[k]**2;
    }
  }
  let energy=0;
  for(let i=0;i<len;i++){
    samples[i]/=scale[i];
    energy+=samples[i]**2;
  }
  const rms=Math.sqrt(energy/len);
  if(!(rms>0.0005))throw Error('Silent voice');
  const gain=Math.min(5,0.12/rms);
  const pcm=Buffer.alloc(len*2);
  for(let i=0;i<len;i++)pcm.writeInt16LE(Math.round(31000*Math.tanh(samples[i]*gain)),2*i);
  return pcm;
}

const int=value=>new Tensor('int64',BigInt64Array.of(BigInt(value)),[1]);
const floats=(data,dims)=>new Tensor('float32',data,dims);
async function render({encoder,decoder,vocos,cfg,speaker,ids},text){
  const tokens=[0];
  for(const ch of text)tokens.push(ids.get(ch)??ids.get(' '),0);
  const count=tokens.length;
  const {logw,mu_x,cond}=await encoder.run({
    tokens:new Tensor('int64',BigInt64Array.from(tokens,BigInt),[1,count]),
    token_lengths:int(count),language:int(cfg.ids.language),speaker:int(cfg.ids.speakers[speaker]),
    style:int(cfg.ids.styles.read)
  });
  // Expand character durations into mel frames. The decoder requires an even frame count.
  let total=0;
  const end=Float32Array.from(logw.data,l=>total+=Math.ceil(Math.exp(l))*cfg.synthesis.length_scale[speaker]);
  const n=Math.floor(total),pad=n+n%2;
  if(!(n>4 && n<2400))throw Error('Bad speech length');
  const means=new Float32Array(100*pad);
  for(let i=0,k=0;i<n;i++){
    while(k<count-1 && i>=end[k])k++;
    for(let c=0;c<100;c++)means[c*pad+i]=mu_x.data[c*count+k];
  }
  const dims=[1,100,pad];
  const mask=floats(new Float32Array(pad).fill(1,0,n),[1,1,pad]);
  const mu=floats(means,dims);
  // Deterministic noise makes replays consistent.
  let seed=42;
  const random=()=>((seed=Math.imul(1664525,seed)+1013904223>>>0)+0.5)/4294967296;
  const x=Float32Array.from(means,()=>cfg.synthesis.temperature*Math.sqrt(-2*Math.log(random()))*Math.cos(2*Math.PI*random()));
  const steps=cfg.synthesis.n_timesteps;
  for(let i=0;i<steps;i++){
    const {v}=await decoder.run({x:floats(x,dims),mask,mu,t:floats(Float32Array.of(i/steps),[1]),cond});
    for(let j=0;j<x.length;j++)x[j]+=v.data[j]/steps;
  }
  const [mean,std]=cfg.mel_stats,mel=new Float32Array(100*n);
  for(let c=0;c<100;c++)for(let i=0;i<n;i++)mel[c*n+i]=x[c*pad+i]*std+mean;
  return waveform(await vocos.run({mel:floats(mel,[1,100,n])}));
}

export async function indicVoice(text,lang){
  if(!['hi','kn'].includes(lang))throw Error('Unknown language');
  const line=spokenText(text,lang);
  if(!line || line.length>640)throw Error('Unsupported speech length');
  if(!voices.has(lang))voices.set(lang,load(lang).catch(e=>{voices.delete(lang);throw e;}));
  const model=await voices.get(lang);
  const chunks=[];
  for(const sentence of line.split(/(?<=[।.!?])\s+/)){
    let part='';
    for(const word of sentence.split(' ')){
      if(word.length>160)throw Error('Long token');
      if(part.length+word.length>160){chunks.push(part);part='';}
      part=part?part+' '+word:word;
    }
    if(part)chunks.push(part);
  }
  if(chunks.length>10)throw Error('Too many phrases');
  const audio=[];
  for(const part of chunks){
    audio.push(await render(model,part),Buffer.alloc(7200));
  }
  return wav(audio,24000);
}
