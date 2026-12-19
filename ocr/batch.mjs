// Bridge to reuse the exact browser feature extractor during training and evaluation.
import {readFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {splitLabel, predict} from './reader.js';

const evaluate = process.argv.includes('--evaluate');
const model = evaluate ? JSON.parse(readFileSync(new URL('./weights.json',import.meta.url))) : null;
const lines = createInterface({input: process.stdin});
for await (const line of lines) {
  const {data,width,height} = JSON.parse(line);
  const parts = splitLabel(Buffer.from(data,'base64'),width,height);
  console.log(JSON.stringify(evaluate ? predict(parts,model) : parts));
}
