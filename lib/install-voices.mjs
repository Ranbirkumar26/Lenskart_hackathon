// Model downloads happen at install time only. This directory is never sent to phones.
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
const dest = 'node_modules/saathi-voices';
const models = {
  hi:['hindi','0ec944736087f6815201c3efc6403e58b24ae091','38a556de554e0ff1d0b8e7b906b9d485fd8bfce5c1ed02c48975fb317dff6866'],
  kn:['kannada','94eeabb26d06168ea4c9a0e5fe0b0cefa7a65bfa','756eac47f4aa7bf665a2e6a75b19dfaf7be0eb298514ab8362a56829cdc9cc3e']
};
function valid(buf,sha) {
  return buf && createHash('sha256').update(buf).digest('hex')===sha;
}
async function install([lang,[name,rev,manifestHash]]) {
  const base = 'https://huggingface.co/sulabhkatiyar/indic-tiny-tts-'+name+'/resolve/'+rev+'/';
  async function verified(path,sha) {
    if (process.env.INDIC_MODELS) {
      const local=await readFile(join(process.env.INDIC_MODELS,name,path));
      if(valid(local,sha)) return local;
      throw Error('Unverified local file '+path);
    }
    for(let i=0;i<3;i++) {
      try {
        const r = await fetch(base+path,{signal:AbortSignal.timeout(65000)});
        if(!r.ok)throw Error('Voice download HTTP '+r.status);
        const data=Buffer.from(await r.arrayBuffer());
        if(!valid(data,sha))throw Error('Unverified voice file '+path);
        return data;
      } catch(e) { if(i===2)throw e; }
    }
  }
  const {files}=JSON.parse(await verified('MANIFEST.json',manifestHash));
  const parts=['config.json','onnx/text_encoder.onnx','onnx/flow_decoder.onnx'];
  // Both languages share exactly the same Vocos model.
  if(lang==='hi')parts.push('onnx/vocoder.onnx');
  await Promise.all(parts.map(async path=>{
    const target=join(dest,path==='onnx/vocoder.onnx'?'vocoder.onnx':lang+'-'+path.split('/').pop());
    if(valid(await readFile(target).catch(()=>null),files[path]))return;
    await writeFile(target,await verified(path,files[path]));
  }));
  console.log('Verified Indic Tiny TTS',lang);
}
if(process.env.VERCEL || process.env.INDIC_MODELS || process.argv.includes('--fetch')) {
  await mkdir(dest,{recursive:true});
  await Promise.all(Object.entries(models).map(install));
}
