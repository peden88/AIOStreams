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
patch('packages/web/src/app/home/page.tsx','(override ?? nativeDefault) && views.isSuccess','(override ?? true) && views.isSuccess')
patch('packages/web/src/main.tsx','setupTv();',"""const realFetch = window.fetch;
window.fetch = async (input, init) => {
 const url = String(input);
 if(!url.startsWith('https://fixture.invalid')) return realFetch(input,init);
 const names = ['Blue Harbour','The Crossing','Northbound','Winter Sun','The Signal','Wild Coast','After Midnight','Deep Water'];
 const views = ['Popular movies','New releases','Recently added'].map((Name,i)=>({Name,Id:'lib'+i,CollectionType:'movies',Type:'CollectionFolder'}));
 const items = names.map((Name,i)=>({Id:'movie'+i,Name,Type:'Movie',ProductionYear:2025,OfficialRating:'PG',CommunityRating:8.1,Overview:'A journey along a remote coast uncovers a family secret and brings two old friends together.',Genres:['Drama','Mystery']}));
 const ids = new URL(url).searchParams.get('Ids')?.split(',');
 const Items = ids ? items.filter(item=>ids.includes(item.Id)) : url.includes('/UserViews') ? views : url.includes('/Items?') ? items : [];
 const detail = items.find(item=>url.includes('/Items/'+item.Id));
 return Response.json(detail || {Items,TotalRecordCount:Items.length});
};
setupTv();""")
patch('packages/web/src/app/home/page.tsx','leave={() => setOverride(false)}',"""leave={() => {setOverride(false); setTimeout(()=>{location.hash='/item/movie1'},13000)}}""")
