"""Train and evaluate a local recognizer on newly rendered synthetic labels."""
import base64
import json
import os
from pathlib import Path
import random
import shutil
import string
import subprocess
import tempfile

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont
from sklearn.neural_network import MLPClassifier

ROOT = Path(__file__).resolve().parent
BASE = Path(os.getenv('OCR_FONT_DIR', '/usr/share/fonts/truetype'))
TRAIN = [
    'dejavu/DejaVuSansMono.ttf', 'dejavu/DejaVuSansMono-Bold.ttf',
    'dejavu/DejaVuSans.ttf', 'dejavu/DejaVuSans-Bold.ttf',
    'liberation/LiberationSans-Regular.ttf', 'liberation/LiberationSans-Bold.ttf',
    'liberation/LiberationMono-Regular.ttf', 'liberation/LiberationMono-Bold.ttf',
    'noto/NotoSansMono-Regular.ttf', 'noto/NotoSansMono-Bold.ttf',
    'noto/NotoSans-Regular.ttf', 'noto/NotoSans-Bold.ttf',
]
HELD_OUT = ['open-sans/OpenSans-Regular.ttf','open-sans/OpenSans-Bold.ttf']
LETTERS = string.ascii_uppercase
DIGITS = string.digits
SEED = 1945


def sample(rng):
    group = lambda alphabet, n: ''.join(rng.choices(alphabet,k=n))
    return (group(LETTERS,3) + '-' + group(LETTERS,1) + group(DIGITS,3)
            + rng.choice(['-','-','+','_','.']) + group(LETTERS,3))


def render(text, path, rng, noise, training):
    size = rng.randint(24,58)
    font = ImageFont.truetype(str(BASE/path),size,layout_engine=ImageFont.Layout.BASIC)
    spacing = rng.randint(2,5) if training else rng.randint(0,4)
    ink, paper = rng.randint(0,95), rng.randint(184,255)
    w = round(sum(font.getlength(c) + spacing for c in text)) + size
    image = Image.new('L',(w,round(size*1.6)),paper)
    draw = ImageDraw.Draw(image)
    x = size/2
    for c in text:
        draw.text((x,size*1.1),c,font=font,anchor='ls',fill=ink)
        x += font.getlength(c) + spacing
    angle = rng.uniform(-1.2,1.2)
    image = image.rotate(angle, Image.Resampling.BICUBIC, fillcolor=paper)
    image = image.filter(ImageFilter.GaussianBlur(rng.uniform(0,0.85)))
    grid = np.asarray(image,dtype=np.float32)
    grid += noise.normal(0,rng.uniform(0,6),grid.shape)
    grid += np.linspace(-1,1,w)*rng.uniform(-12,12)
    return Image.fromarray(np.uint8(np.clip(grid,0,255)))


def batch(images, evaluate=False):
    lines = [json.dumps({'data':base64.b64encode(im.tobytes()).decode(),
                         'width':im.width,'height':im.height}) for im in images]
    cmd = ['node',str(ROOT/'batch.mjs')]
    result = subprocess.run(cmd + (['--evaluate'] if evaluate else []),
                            input='\n'.join(lines)+'\n',text=True,capture_output=True,check=True)
    return [json.loads(line) for line in result.stdout.splitlines()]


def generate(n, fonts, seed, used, training=False):
    rng = random.Random(seed)
    noise = np.random.default_rng(seed)
    for i in range(n):
        text = sample(rng)
        while text in used:
            text = sample(rng)
        used.add(text)
        yield text,render(text,fonts[i % len(fonts)],rng,noise,training)


def train(used):
    rows = list(generate(1800,TRAIN,SEED,used,True))
    x,y = [],[]
    for k in range(0,len(rows),300):
        texts,images = zip(*rows[k:k+300])
        for text, vectors in zip(texts,batch(images),strict=True):
            if len(text)==len(vectors):
                x.extend(vectors)
                y.extend(text)
    print('Fitting',len(y),'glyphs',flush=True)
    model = MLPClassifier(hidden_layer_sizes=(80,),batch_size=128,learning_rate_init=.004,
                          max_iter=45,random_state=SEED,early_stopping=True,n_iter_no_change=6)
    model.fit(np.array(x,dtype=np.float32),np.array([ord(c) for c in y]))
    def layer(i):
        return {'weights':model.coefs_[i].astype(float).round(6).tolist(),
                'bias':model.intercepts_[i].astype(float).round(6).tolist()}
    weights = {'alphabet':''.join(chr(c) for c in model.classes_), 'hidden':layer(0),'output':layer(1)}
    (ROOT/'weights.json').write_text(json.dumps(weights,separators=(',',':'))+'\n')
    return {'seed':SEED,'rendered':len(rows),'segmented_glyphs':len(y),
            'epochs':model.n_iter_,'model_bytes':(ROOT/'weights.json').stat().st_size}


def baseline(images):
    with tempfile.TemporaryDirectory() as tmp:
        names = []
        for i,im in enumerate(images):
            path = Path(tmp)/f'{i}.png'
            im.save(path)
            names.append(str(path))
        source = Path(tmp)/'images.txt'
        source.write_text('\n'.join(names)+'\n')
        result = subprocess.run(['tesseract',str(source),'stdout','-l','eng','--psm','7',
                '-c', 'tessedit_char_whitelist='+LETTERS+DIGITS+'-_.+'],
                env={**os.environ,'OMP_THREAD_LIMIT':'1'},capture_output=True,text=True,check=True)
        return [s.strip() for s in result.stdout.split('\f')[:len(images)]]


def evaluate(used, fonts, seed):
    labels, images = zip(*generate(120,fonts,seed,used))
    results = batch(images, True)
    offered = [(l,v) for l,v in zip(labels,results,strict=True) if v and v['score']>=0.75]
    metrics = {'labels':len(labels),
               'exact':sum(bool(v) and l==v['text'] for l,v in zip(labels,results)),
               'offered':len(offered),'offered_exact':sum(l==v['text'] for l,v in offered)}
    if shutil.which('tesseract'):
        base = baseline(images)
        metrics['tesseract_exact'] = sum(l==v for l,v in zip(labels,base,strict=True))
    print(metrics,flush=True)
    return metrics


if __name__=='__main__':
    used = set()
    metrics = {'training':train(used),
               'new_labels':evaluate(used,TRAIN,SEED+1),
               'unseen_fonts':evaluate(used,HELD_OUT,SEED+2)}
    (ROOT/'metrics.json').write_text(json.dumps(metrics,indent=2)+'\n')
