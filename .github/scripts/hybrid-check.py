from pathlib import Path
from PIL import Image,ImageChops,ImageStat
import os, json
d=Path('captures')
expected=tuple(map(int,os.environ['SIZE'].split('x')))
def read(name):
    im=Image.open(d/(name+'.png')).convert('RGB')
    assert im.size==expected,(name,im.size)
    assert max(ImageStat.Stat(im).stddev)>4, name+' blank'
    return im
report={}
for name in ['plain','rotate','follow','corner','personal','pinned','details','series','search','discover','library']:
    a,b={'plain':('native','web'),'details':('details','web-details')}.get(name,((name if name in ['series','search','discover','library'] else 'native-'+name),'web-'+name))
    left,right=read(a),read(b)
    diff=ImageChops.difference(left,right)
    error=round(sum(ImageStat.Stat(diff).mean)/3,2)
    report[name]={'comparison':'shared page via native navigation' if name in ('details','series','search','discover','library') else 'native shelves vs web','mean_abs_channel_error_0_255':error}
    preview=Image.new('RGB',(1920,360))
    for i,im in enumerate([left,right,diff]):
        preview.paste(im.resize((640,360)),(640*i,0))
    preview.save(d/('compare-'+name+'.png'))
assert ImageChops.difference(read('native'),read('right')).getbbox(), 'focus did not move'
for name in ['episodes','keyboard','menu','library-focus','returned','compact-series','compact-episodes','trailer','trailer-move']:read(name)
print(json.dumps(report,indent=2))
(d/'measurements.json').write_text(json.dumps(report,indent=2))

# The original title controls and poster must be present after native handoff.
for page in ['details','series']:
    assert report[page]['mean_abs_channel_error_0_255'] < 8, page+' does not match reference'
from xml.etree import ElementTree
assert any(node.get('text')=='♥' and node.get('selected')=='true'
    for node in ElementTree.parse(d/'returned.xml').iter('node')), 'Back lost the selected movie'
