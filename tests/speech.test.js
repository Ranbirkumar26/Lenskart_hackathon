import {test} from 'node:test';
import assert from 'node:assert/strict';
import {TranscribeStreamingClient} from '@aws-sdk/client-transcribe-streaming';
import {PollyClient} from '@aws-sdk/client-polly';
import {readFileSync} from 'node:fs';
process.env.SPEECH_ROLE_ARN='arn:aws:iam::000000000000:role/Test';
process.env.SPEECH_TRANSCRIBE='1';
process.env.SPEECH_POLLY='1';
const {parseClip,recognize,narrate}=await import('../lib/speech.js');

test('speech accepts only complete 16-bit samples in the allowed window and languages',()=>{
  for(const size of [0,7998,7999,8001,480002])assert.equal(parseClip(Buffer.alloc(size).toString('base64'),'en'),null);
  for(const lang of ['hi','en','kn'])assert.equal(parseClip(Buffer.alloc(480000).toString('base64'),lang).length,480000);
  for(const lang of ['ar','constructor',null])assert.equal(parseClip(Buffer.alloc(8000).toString('base64'),lang),null);
  assert.equal(parseClip('%%%','en'),null);
});

test('transcription sends bounded PCM chunks, discards interim text and returns an editable transcript',async t=>{
  t.mock.method(TranscribeStreamingClient.prototype,'send',async ({input})=>{
    assert.equal(input.LanguageCode,'kn-IN');
    assert.equal(input.MediaEncoding,'pcm');
    assert.equal(input.MediaSampleRateHertz,16000);
    const sizes=[];
    for await(const frame of input.AudioStream)sizes.push(frame.AudioEvent.AudioChunk.length);
    assert.deepEqual(sizes,[3200,3200,1600]);
    return {TranscriptResultStream:[{TranscriptEvent:{Transcript:{Results:[
      {IsPartial:true,Alternatives:[{Transcript:'draft'}]},
      {IsPartial:false,Alternatives:[{Transcript:'ಕನ್ನಡ'}]}
    ]}}}]};
  });
  assert.deepEqual(await recognize(Buffer.alloc(8000),'kn'),{text:'ಕನ್ನಡ',provider:'amazon-transcribe'});
});

test('Polly keeps text literal and never speaks Kannada in the wrong language',async t=>{
  t.mock.method(PollyClient.prototype,'send',async ({input})=>{
    assert.equal(input.LanguageCode,'hi-IN');
    assert.equal(input.TextType,'text');
    assert.equal(input.VoiceId,'Kajal');
    return {AudioStream:{transformToByteArray:async()=>Uint8Array.of(1)}};
  });
  assert.equal((await narrate('नमस्ते','hi')).mime,'audio/mpeg');
  await assert.rejects(narrate('ಕನ್ನಡ','kn'));
});

test('each cue has translated captions and separate offline audio segments',()=>{
  const read=name=>JSON.parse(readFileSync(new URL('../voice/'+name+'.json',import.meta.url)));
  const prompts=read('prompts'),times=read('timing');
  assert.equal(Object.keys(prompts).length,26);
  assert.deepEqual(Object.keys(times),['en','hi','kn']);
  for(const [index,lang] of ['en','hi','kn'].entries()){
    assert.deepEqual(Object.keys(times[lang]),Object.keys(prompts));
    let end=0;
    for (const [key,text] of Object.entries(prompts)) {
      assert.equal(text.length,3);
      assert.match(text[index], [/[A-Za-z]/,/\p{Script=Devanagari}/u,/\p{Script=Kannada}/u][index]);
      const [offset,len]=times[lang][key];
      assert.ok(Number.isFinite(offset) && Number.isFinite(len));
      assert.ok(offset>=end && len>0.5);
      if(end) assert.ok(offset-end >= 0.249);
      end=offset+len;
    }
  }
});
