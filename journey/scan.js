// Some captures fail at a particular pixel pitch even with clean QR edges.
// Re-sample at a few scales before asking the operator to retry.
export function qrFromCanvas(canvas) {
  const {width,height} = canvas;
  const pixels = canvas.getContext('2d').getImageData(0,0,width,height);
  return window.jsQR(pixels.data,width,height,{inversionAttempts:'dontInvert'})?.data;
}
export async function readImage(device, file, cancelled) {
  try {
    return await device.scanFile(file,false);
  } catch (firstError) {
    if (cancelled()) throw firstError;
    const bitmap = await createImageBitmap(file);
    try {
      const canvas = document.createElement('canvas');
      for (const width of [320,440,768]) {
        if (cancelled()) break;
        const scale = width / Math.max(bitmap.width,bitmap.height);
        canvas.width = Math.round(bitmap.width*scale);
        canvas.height = Math.round(bitmap.height*scale);
        canvas.getContext('2d').drawImage(bitmap,0,0,canvas.width,canvas.height);
        const decoded = qrFromCanvas(canvas);
        if (decoded) return decoded;
        const blob = await new Promise(resolve => canvas.toBlob(resolve));
        if (!blob || cancelled()) break;
        try {
          return await device.scanFile(new File([blob],'label.png',{type:'image/png'}),false);
        } catch { /* Try another resolution. */ }
      }
      throw firstError;
    } finally {
      bitmap.close();
    }
  }
}
