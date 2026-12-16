# Run only in the separate unsigned emulator checkout.
from pathlib import Path
def patch(path,old,new):
    p=Path(path)
    s=p.read_text()
    assert old in s,old
    p.write_text(s.replace(old,new,1))
patch('packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt', 'private fun onTv() =','private fun onTv() = true ||')
patch('packages/web/src/app.tsx','{__STANDALONE__ ? <Standalone /> : <Served />}','<Session base="https://fixture.invalid" />')
patch('packages/web/src/app.tsx','useSessionPhase(base, askAll);', '''React.useMemo(() => ({phase:{kind:'ready',user:{Id:'test',Name:'Test'},client:new JellyfinClient(base,'sample')}}), [base]) as any;''')

# Keep the renderer and shell unchanged. Feed both renderers the same local images.
patch('packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt','            BuildConfig.VERSION_NAME,','            BuildConfig.VERSION_NAME + "." + intent.getStringExtra("fixture"),')
patch('packages/web/src/lib/jellyfin/client.ts','  url(path: string, query?: Query): string {',"""  url(path: string, query?: Query): string {
    if(path.includes('/Images/')) {
      const [, , id, , kind] = path.split('/');
      return location.origin + '/testart/' + id + '-' + kind + '.png';
    }""")
native=Path('packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/HybridHome.kt')
native.write_text(native.read_text().replace('.data(url)', '.data("file:///android_asset/web/testart/" + url.substringAfterLast("/"))'))
for name in ['app/home/page.tsx','app/home/native-home.tsx']:
    patch('packages/web/src/'+name,'= useSetting(settings.interface.heroMode);',"""= [(globalThis as any).fixtureHero];""")
patch('packages/web/src/components/media/hero.tsx','const [seconds] = useSetting(settings.interface.heroSeconds);','const seconds = 120;')
patch('packages/web/src/components/shell/layout.tsx','const [railShape] = useSetting(settings.interface.railShape);',"""const [savedShape] = useSetting(settings.interface.railShape);
  const railShape = (globalThis as any).fixtureHero==='corner' ? 'auto-hide' : savedShape;""")
patch('packages/web/src/app/home/native-home.tsx','const [rail] = useSetting(settings.interface.railShape);',"""const [configuredRail] = useSetting(settings.interface.railShape);
  const rail = (globalThis as any).fixtureHero === 'corner' ? 'auto-hide' : configuredRail;""")
patch('packages/web/src/app/home/native-home.tsx','const [compactPages] = useSetting(settings.performance.compactNativePages);',"""const compactPages = (globalThis as any).aiostreamsApp.version.endsWith('.compact');""")
patch('packages/web/src/main.tsx','setupTv();',"""const scenario = (window as any).aiostreamsApp.version.split('.').pop();
(globalThis as any).fixtureHero = scenario==='preview' ? 'follow' : ['follow','corner'].includes(scenario) ? scenario : 'rotate';
const realFetch = window.fetch;
const names = ['Blue Harbour','The Crossing','Northbound','Winter Sun','The Signal','Wild Coast','After Midnight','Deep Water'];
const items = names.map((Name,i)=>({Id:'movie'+i,Name,Type:i===2?'Series':'Movie',RemoteTrailers: scenario==='preview' ? [{Name:'Local sample',Url:'http://127.0.0.1:18654/clip.mp4'}] : [],ProductionYear:2025,OfficialRating:'PG',CommunityRating:8.1,Overview:'A journey along a remote coast uncovers a family secret and brings two old friends together.',Genres:['Drama','Mystery'],ImageTags:scenario==='plain'?{}:{Primary:'p',Thumb:'t',Logo:'l'},BackdropImageTags:scenario==='plain'?[]:['b'],UserData:{IsFavorite:i===1,Played:i===5}}));
(globalThis as any).sampleItems=items;
window.fetch = async (input, init) => {
 const url = String(input);
 if(!url.startsWith('https://fixture.invalid')) return realFetch(input,init);
 const views = ['Popular movies','New releases','Recently added'].map((Name,i)=>({Name,Id:'lib'+i,CollectionType:'movies',Type:'CollectionFolder'}));
 // A single-item request returns the item itself, including its preview URL.
 const detail = items.find(item => new URL(url).pathname.endsWith('/Items/'+item.Id));
 if(detail) return Response.json(detail);
 const ids = new URL(url).searchParams.get('Ids')?.split(',');
 const Items = ids ? items.filter(item=>ids.includes(item.Id)) : url.includes('/UserViews') ? views :
   url.includes('/UserItems/Resume') && scenario==='personal' ? [0,1].map(i=>({...items[i],RunTimeTicks:36000000000,UserData:{PlayedPercentage:28+i*30,PlaybackPositionTicks:10000000000}})) :
   url.includes('/Seasons') ? [{Id:'season1',Type:'Season',Name:'Season 1',IndexNumber:1}] :
   url.includes('/Episodes') ? items.map((i,index)=>({...i,Type:'Episode',SeriesId:'movie2',IndexNumber:index+1,ParentIndexNumber:1})) :
   url.includes('/Items?') ? items : [];
 return Response.json({Items,TotalRecordCount:Items.length});
};
if (scenario==='reference') setTimeout(()=>{setTimeout(()=>{location.hash='/item/movie1'},6000);setTimeout(()=>{location.hash='/item/movie2'},23000);setTimeout(()=>{location.hash='/search?q=Blue'},40000);setTimeout(()=>{location.hash='/discover/lib0'},57000);setTimeout(()=>{location.hash='/favourites'},74000)},18000);
setupTv();""")
patch('packages/web/src/lib/jellyfin/use-pinned-shows.ts','return { pins, schedules: result.data, loading: result.isFetching };',"""if ((window as any).aiostreamsApp.version.endsWith('.personal')) {
    const examples = (globalThis as any).sampleItems.slice(2,5).map((s:any)=>({...s,Type:'Series'}));
    const schedules = examples.map((series:any,i:number)=>({series,offset:{series,days:0},episodes:[{
      Id:series.Id+'-11', Type:'Episode', SeriesId:series.Id, SeriesName:series.Name, Name:'The long road home',
      IndexNumber:11,ParentIndexNumber:1,RunTimeTicks:36000000000,
      PremiereDate:new Date(Date.now()+(i===2?1:-1)*86400000).toISOString(),
      UserData:i===0?{PlaybackPositionTicks:12000000000,PlayedPercentage:33}:{}
    }]}));
    return {pins:examples,schedules,loading:false};
  }
  return { pins, schedules: result.data, loading: result.isFetching };""")

# Geometric calibration plates are deliberately fixed across test runs.
from PIL import Image, ImageDraw, ImageFont
dest=Path('packages/web/public/testart')
dest.mkdir(parents=True,exist_ok=True)
names=['Blue Harbour','The Crossing','Northbound','Winter Sun','The Signal','Wild Coast','After Midnight','Deep Water']
for i,name in enumerate(names):
    for kind,w,h in [('Primary',336,504),('Thumb',640,360),('Logo',600,130),('Backdrop',1280,720)]:
        im=Image.new('RGBA',(w,h))
        draw=ImageDraw.Draw(im)
        if kind!='Logo':
            for y in range(h):
                draw.line((0,y,w,y),fill=(20+i*13,40+int(100*y/h),95+i*14))
            draw.ellipse((w*.52,h*.15,w*.52+h*.27,h*.42),fill='#f8c981')
            draw.polygon([(0,h*.74),(w*.35,h*.41),(w,h*.84),(w,h),(0,h)],fill='#173340')
        if kind in ('Logo','Primary'):
            font=ImageFont.truetype('DejaVuSans-Bold.ttf',int(w*.088))
            draw.text((w*.055,h*.55),name,fill='white',font=font,anchor='lm')
        im.save(dest/(f'movie{i}-{kind}.png'))

# Only the unsigned test checkout opts into previews and logs the player transitions.
patch('packages/web/src/components/media/hero.tsx',"const on = useTrailersOn('hero');","const on = useTrailersOn('hero') || (globalThis as any).aiostreamsApp.version.endsWith('.preview');")
activity='packages/android/app/src/main/kotlin/io/github/viren070/aiostreams/MainActivity.kt'
patch('packages/web/src/components/media/release-status-badge.tsx','const app=enhanced&&','const app=(enhanced||(globalThis as any).aiostreamsApp.version.endsWith(".personal"))&&')
patch(activity,'if (hybrid != null && !inlineTrailer)', '''android.util.Log.i("HybridTest", "inline=$inlineTrailer")
            if (hybrid != null && !inlineTrailer)''')
patch(activity,'screen.keepAwake(playing)','''if (session.isPlaying) android.util.Log.i("HybridTest", "playing")
        screen.keepAwake(playing)''')

patch('packages/web/src/app/home/page.tsx','const [nativeDefault] = useSetting(settings.performance.nativeHome);',"""const nativeDefault = !(globalThis as any).aiostreamsApp.version.includes('.web.');""")
