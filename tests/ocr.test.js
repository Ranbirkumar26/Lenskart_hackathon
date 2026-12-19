import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { predict, splitLabel } from '../ocr/reader.js';

const model = JSON.parse(readFileSync(new URL('../ocr/weights.json',import.meta.url)));
test('OCR model covers the printed SKU alphabet and has compatible shapes', () => {
  assert.equal(model.alphabet,'+-.0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ_');
  assert.equal(model.hidden.weights.length,195);
  assert.equal(model.hidden.bias.length,model.output.weights.length);
  assert.equal(model.output.bias.length,model.alphabet.length);
  for (const layer of [model.hidden,model.output]) {
    for (const row of layer.weights) {
      assert.equal(row.length,layer.bias.length);
      assert.ok(row.every(Number.isFinite));
    }
  }
});

test('blank or low contrast crops cannot produce a draft', () => {
  const gray = new Uint8Array(80*30).fill(200);
  assert.equal(predict(splitLabel(gray,80,30),model),null);
  gray.fill(190,20,100);
  assert.equal(predict(splitLabel(gray,80,30),model),null);
});

test('reject a continuous bar or a barcode with many thin bars', () => {
  for (const bars of [1,40]) {
    const gray = new Uint8Array(160*40).fill(255);
    for (let i=0;i<bars;i++) {
      for (let y=10;y<30;y++) gray.fill(25,y*160+i*4,y*160+i*4+2);
    }
    assert.equal(predict(splitLabel(gray,160,40),model),null);
  }
});
