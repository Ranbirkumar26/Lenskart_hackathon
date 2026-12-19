// Offline OCR for tight, horizontal crops of a single printed SKU.
// A model score only selects a draft for the operator to inspect.
function threshold(gray) {
  const histogram = new Uint32Array(256);
  let sum = 0;
  for (const v of gray) { histogram[v]++; sum += v; }
  let left = 0, moment = 0, best = 0, cut = -1;
  for (let v = 0; v < 255; v++) {
    left += histogram[v];
    moment += v * histogram[v];
    const right = gray.length - left;
    if (!left || !right) continue;
    const contrast = (sum - moment) / right - moment / left;
    const score = left * right * contrast * contrast;
    if (contrast >= 35 && score > best) { best = score; cut = v; }
  }
  return cut;
}

// Align each character to a 12 by 16 grid. Three more values preserve width,
// height and baseline information so e.g. a dot and a stem stay distinct.
function features(gray, width, cut, box, lineTop, lineHeight) {
  const [x0, x1, y0, y1] = box;
  const w = x1 - x0, h = y1 - y0;
  const vector = [];
  for (let j = 0; j < 16; j++) {
    for (let i = 0; i < 12; i++) {
      let ink = 0;
      for (let dy = 0; dy < 3; dy++) {
        const row = (y0 + Math.floor((j + (dy + 0.5)/3) * h / 16)) * width;
        for (let dx = 0; dx < 3; dx++) {
          const col = x0 + Math.floor((i + (dx + 0.5)/3) * w / 12);
          if (gray[row + col] <= cut) ink++;
        }
      }
      vector.push(ink / 9);
    }
  }
  vector.push(3*w/lineHeight, 3*h/lineHeight, 3*(y0-lineTop)/lineHeight);
  return vector;
}

export function splitLabel(gray, width, height) {
  if (width < 12 || height < 8 || gray.length !== width * height) return [];
  const cut = threshold(gray);
  if (cut < 0) return [];
  const boxes = [];
  let lineTop = height, lineBottom = 0;
  let x0 = -1, y0 = height, y1 = 0;
  for (let x = 0; x <= width; x++) {
    let top = height, end = 0;
    if (x < width) {
      for (let y = 0; y < height; y++) {
        if (gray[y*width+x] <= cut) { top = Math.min(top,y); end = y+1; }
      }
    }
    if (end > top) {
      if (x0 < 0) x0 = x;
      y0 = Math.min(y0,top);
      y1 = Math.max(y1,end);
    } else if (x0 >= 0) {
      if (y1-y0 >= 2 || x-x0 >= 2) {
        boxes.push([x0,x,y0,y1]);
        lineTop = Math.min(lineTop,y0);
        lineBottom = Math.max(lineBottom,y1);
      }
      x0 = -1; y0 = height; y1 = 0;
    }
  }
  const lineHeight = lineBottom-lineTop;
  if (lineHeight < 8 || boxes.length < 2 || boxes.length > 32 ||
      boxes.some(([a,b]) => b-a > 1.65*lineHeight)) return [];
  return boxes.map(box => features(gray,width,cut,box,lineTop,lineHeight));
}

function affine(input, {weights,bias}) {
  const output = bias.slice();
  for (let i = 0; i < input.length; i++) {
    if (!input[i]) continue;
    const row = weights[i];
    for (let j = 0; j < output.length; j++) output[j] += row[j] * input[i];
  }
  return output;
}

export function predict(glyphs, model) {
  if (!glyphs.length) return null;
  let text = '', score = 1;
  for (const input of glyphs) {
    const hidden = affine(input,model.hidden).map(v => Math.max(v,0));
    const logits = affine(hidden,model.output);
    const max = Math.max(...logits);
    const confidence = 1 / logits.reduce((sum,z) => sum + Math.exp(z-max),0);
    text += model.alphabet[logits.indexOf(max)];
    score = Math.min(score,confidence);
  }
  return /^[A-Z0-9][A-Z0-9._+-]+$/.test(text) ? {text,score} : null;
}

let model;
export async function readLabel(file) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement('canvas');
    const scale = Math.min(1,1280/Math.max(bitmap.width,bitmap.height));
    const width = canvas.width = Math.round(bitmap.width*scale);
    const height = canvas.height = Math.round(bitmap.height*scale);
    if (!width || !height) return null;
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0,0,width,height);
    ctx.drawImage(bitmap,0,0,width,height);
    const pixels = ctx.getImageData(0,0,width,height).data;
    const gray = new Uint8Array(width*height);
    for (let i = 0; i < gray.length; i++) {
      gray[i] = (pixels[4*i]*77 + pixels[4*i+1]*150 + pixels[4*i+2]*29) >> 8;
    }
    const glyphs = splitLabel(gray,width,height);
    if (!glyphs.length) return null;
    if (!model) {
      const response = await fetch(new URL('./weights.json',import.meta.url));
      if (!response.ok) return null;
      model = await response.json();
    }
    return predict(glyphs,model);
  } finally {
    bitmap.close();
  }
}
