"""Opt-in smoke test for the Qwen sidecar. Only sends to a local app."""
import json
import os
from urllib.request import Request, urlopen

base = 'http://127.0.0.1:' + str(int(os.getenv('DEMO_PORT', '3000'))) + '/api/'
with urlopen(base+'health') as r:
    assert 'local' in json.load(r)['routes']
for question, intent in [('What is the warranty?', 'policy'),
                         ('Was there a packing mistake?', 'history'),
                         ('Explain progressive lenses','lens'),
                         ('Can I get a refund?', 'service'),
                         ('Which frame did we order?', 'frame'),
                         ('How tall is the tallest building?', 'unknown')]:
    payload = json.dumps(dict(question=question, provider='local')).encode()
    req = Request(base+'journey', payload, {'Content-Type':'application/json'})
    with urlopen(req,timeout=15) as response:
        result = json.load(response)
    assert result['intent']==intent, result
    if intent == 'unknown':
        assert not result['attempts']
    else:
        assert result['attempts'][0]['provider']=='local' and result['attempts'][0]['status']=='ok',result
    print(intent,result['source'],result['attempts'])
