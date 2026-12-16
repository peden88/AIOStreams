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
for menu in ('item-menu','pinned-menu'):
    assert ImageChops.difference(read(menu),read(menu+'-next')).getbbox(), menu+' did not move'
    # Look for the focused card's purple outline in the same position while
    # the standard menu owns focus. Ignore the menu itself and the side rail.
    def outline(im, brightness):
        sample=im.resize((1280,720)).crop((80,0,500,700))
        # Sample only the known theme ring. Poster gradients also contain
        # purple, and their highlights disappear when the backdrop dims.
        target=tuple(round(c*brightness) for c in (159,146,255))
        tolerance=14 if brightness==1 else 50
        return {i for i,pixel in enumerate(sample.get_flattened_data())
                if pixel[2]-pixel[1]>23 and max(abs(a-b) for a,b in zip(pixel,target))<tolerance}
    before=outline(read(menu+'-return'),1)
    assert len(before)>160, menu+' lost its return focus'
    for capture in (menu,menu+'-next'):
        retained=len(outline(read(capture),.72) & before)/len(before)
        print(capture,'focus outline retained',round(retained,3))
        assert retained>.45, capture+' missing the native shelf behind the menu'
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
for name in ['episodes','keyboard','menu','back-menu','library-focus','returned','compact-series','compact-episodes','trailer','trailer-move']:read(name)
print(json.dumps(report,indent=2))
(d/'measurements.json').write_text(json.dumps(report,indent=2))

# The original title controls and poster must be present after native handoff.
for page in ['details','series']:
    assert report[page]['mean_abs_channel_error_0_255'] < 8, page+' does not match reference'
from xml.etree import ElementTree
assert any(node.get('text')=='♥' and node.get('selected')=='true'
    for node in ElementTree.parse(d/'returned.xml').iter('node')), 'Back lost the selected movie'

# Sample the selected outline along both straight edges in the fixed test theme.
scale=expected[0]/1280
def ring(rgb): return max(abs(c-ref) for c,ref in zip(rgb,(159,146,255))) < 8
for page in ['native-corner','native-follow','native-rotate','native-personal','returned']:
    im=read(page)
    x=round((48 if page=='native-corner' else 88)*scale)+1
    edge=[y for y in range(im.height) if ring(im.getpixel((x,y)))]
    assert len(edge)>150*scale, page+' incomplete vertical outline'
    bottom=[y for y in range(max(edge),im.height) if ring(im.getpixel((x+round(50*scale),y)))]
    assert bottom and max(bottom)<im.height-24*scale, page+' clipped bottom edge'
    print(page,'bottom clearance',round((im.height-1-max(bottom))/scale))

# A decoded frame from testsrc2 carries saturated colour bars absent in the fixture art.
clip=read("trailer").resize((320,180)).crop((160,8,318,82))
assert sum(1 for r,g,b in clip.get_flattened_data() if r>180 and b>180 and g<100)>60, 'no test video in hero'

# Exercise the populated schedules, including an in-progress episode.
badges = (d/'badges.xml').read_text()
for expected_label in ('Resume', 'Unverified', '2 ready'):
    assert expected_label in badges, 'missing pinned status '+expected_label
read('auto-menu')
read('auto-restored')
