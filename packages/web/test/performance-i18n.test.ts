import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const sources = [
  'app/settings/performance.tsx',
  'app/settings/page.tsx',
  'app/settings/app-sync.tsx',
  'app/settings/connected-devices.tsx',
  'features/remote/phone-remote-link.tsx',
  'app/settings/apps.tsx',
  'components/media/release-offset-dialog.tsx',
  'app/settings/browsing.tsx',
  'app/settings/player.tsx',
  'features/player/channel-carousel.tsx',
  'features/player/episode-carousel.tsx',
  'features/player/chapter-carousel.tsx',
  'features/player/pause-screen.tsx',
  'components/media/item-menu.tsx',
  'app/home/pinned-shows-row.tsx',
  'app/settings/_components/home-rows.tsx',
  'app/settings/_components/smart-rows.tsx',
  'app/home/personalised-rows.tsx',
  'components/media/library-list.tsx',
  'components/media/release-status-badge.tsx',
  'features/player/options.tsx',
  'features/player/multiscreen.ts',
  'features/player/controls.tsx',
  'features/remote/remote-sheet.tsx',
  'features/player/live.tsx',
  'app/settings/_components/shortcut-settings.tsx',
  'lib/playback/sound.ts',
  'app/settings/audio.tsx',
  'app/settings/_components/player-controls.tsx',
  'app/calendar/page.tsx',
  'app/calendar/anime-release-agenda.tsx',
  'app/history/page.tsx',
  'app/favourites/page.tsx',
  'app/favourites/personal-library.tsx',
  'app/discover/page.tsx',
  'app/discover/cross-catalog-discovery.tsx',
  'app/live-tv/page.tsx',
  'features/player/next-episode.tsx',
  'app/person/page.tsx',
  'lib/performance/library-labels.ts',
  'app/search/page.tsx',
];
const read = (path: string) =>
  readFileSync(new URL('../src/' + path, import.meta.url), 'utf8');

test('static settings labels exist in the English catalog and translation template', () => {
  const english = read('locales/en-GB.po');
  const template = read('locales/messages.pot');
  const missing: string[] = [];
  for (const path of sources) {
    for (const match of read(path).matchAll(/\bt\x60([^\x60]+)\x60|<Trans>([^<]+)<\/Trans>/g)) {
      const message = (match[1] ?? match[2]).replace(/&apos;/g, "'").replace(/&amp;/g, '&').replace(/&quot;/g, '"');
      if (message.includes('$' + '{') || message.includes('\n') || message.includes('\\')) continue;
      const id = 'msgid ' + JSON.stringify(message) + '\n';
      const start = english.indexOf(id);
      if (start < 0 || !english.slice(start + id.length).startsWith('msgstr "')) {
        missing.push(path + ': English: ' + message);
      } else if (english.slice(start + id.length).startsWith('msgstr ""\n')) {
        missing.push(path + ': empty English translation: ' + message);
      }
      if (!template.includes(id)) missing.push(path + ': template: ' + message);
    }
  }
  assert.deepEqual(missing, []);
});


test('dedicated premiere settings and badges have complete English messages', () => {
  const english = read('locales/en-GB.po');
  const template = read('locales/messages.pot');
  const labels = [
  "Premiere placement",
  "Show unstarted premieres of followed series in Continue Watching or in their own row.",
  "Disabled",
  "Continue watching",
  "Dedicated row",
  "Premiere visibility window",
  "How long after airing to show premieres, and how far ahead when upcoming premieres are enabled.",
  "7 days",
  "14 days",
  "30 days",
  "60 days",
  "Premiere types",
  "New series",
  "Returning seasons",
  "New series and returning seasons",
  "Premiere card action",
  "Upcoming premieres always open their title page.",
  "Same as Continue Watching",
  "Play",
  "Open versions",
  "Open title page",
  "Maximum premiere titles",
  "Show upcoming premieres",
  "Include scheduled first episodes that have not aired yet.",
  "Premieres",
  "Upcoming premiere",
  "Season premiere",
  "Premiere"
];
  for (const label of labels) {
    const id = 'msgid ' + JSON.stringify(label) + '\n';
    assert.ok(template.includes(id), 'Template: ' + label);
    const start = english.indexOf(id);
    assert.ok(start >= 0 && english.slice(start + id.length).startsWith('msgstr "') &&
      !english.slice(start + id.length).startsWith('msgstr ""\n'), 'English: ' + label);
  }
});

test('V4.11 contextual actions, position counters and opt-in last channel have English strings', () => {
  const english = read('locales/en-GB.po');
  const template = read('locales/messages.pot');
  for (const label of ['Last channel', 'Mark {code} watched', '{count} ready',
    '{position} of {total}', 'Chapter {position} of {total}',
    '{count, plural, one {# episode available} other {# episodes available}}']) {
    const id = 'msgid ' + JSON.stringify(label) + '\n';
    assert.ok(template.includes(id), 'Template: ' + label);
    assert.ok(english.includes(id + 'msgstr ' + JSON.stringify(label)), 'English: ' + label);
  }
});

test('trailer volume options reuse the translated percentage message', () => {
  const browsing = read('app/settings/browsing.tsx');
  const picker = browsing.match(/options=\{TRAILER_VOLUME_STEPS\.map\((\w+) => \(\{ value: String\(\1\), label: t\x60\$\{\1\}%\x60 \}\)\)\}/);
  assert.ok(picker, 'Trailer volume picker uses a matching value and percentage label');
  const message = '{' + picker[1] + '}%';
  const id = 'msgid ' + JSON.stringify(message) + '\n';
  assert.ok(read('locales/messages.pot').includes(id), 'Template: ' + message);
  assert.ok(read('locales/en-GB.po').includes(id + 'msgstr ' + JSON.stringify(message)), 'English: ' + message);
});

test('version carousel settings, fallback and position counter are translated', () => {
  const english = read('locales/en-GB.po');
  const template = read('locales/messages.pot');
  for (const label of ["Version picker style","Choose how versions are presented during video playback.","Horizontal version carousel","Classic version picker","Height of the episode, chapter and version carousels. Small screens may need more room.","Previous","Next","{position} of {total}"]) {
    const id = 'msgid ' + JSON.stringify(label) + '\n';
    assert.ok(template.includes(id), 'Template: ' + label);
    const at = english.indexOf(id);
    assert.ok(at >= 0 && english.slice(at + id.length).startsWith('msgstr "') && !english.slice(at + id.length).startsWith('msgstr ""\n'), 'English: ' + label);
  }
});

test('unified tracks and V4.19 release and statistics messages are translated in both English locales', () => {
  const template = read('locales/messages.pot');
  const labels = [
  "Use global settings",
  "Preferred audio",
  "Save current audio for this series",
  "Use global audio settings",
  "Preferred subtitles",
  "Save current subtitles for this series",
  "Use global subtitle settings",
  "Sync & style",
  "Series",
  "Active",
  "Preferred",
  "In the file",
  "External",
  "Audio & subtitles",
  "Pinned",
  "All languages ({count})",
  "Remember audio selections for shows",
  "Remember subtitle selections for shows",
  "Audio processing is unavailable during passthrough.",
  "Select subtitles to adjust timing and style.",
  "Experimental features",
  "Local playback statistics",
  "This device’s viewing statistics",
  "Release centre",
  "{remaining} released unwatched"
];
  for (const label of labels) {
    const id = 'msgid ' + JSON.stringify(label) + '\n';
    assert.ok(template.includes(id), 'Template: ' + label);
    for (const locale of ['en-GB', 'en']) {
      const catalog = read('locales/' + locale + '.po');
      const at = catalog.indexOf(id);
      assert.ok(at >= 0 && catalog.slice(at + id.length).startsWith('msgstr "') &&
        !catalog.slice(at + id.length).startsWith('msgstr ""\n'), locale + ': ' + label);
    }
  }
  assert.ok(read('features/player/options.tsx').includes('t\x60All languages ($' + '{count})\x60'));
  assert.ok(read('app/home/pinned-shows-row.tsx').includes('t\x60$' + '{remaining} released unwatched\x60'));
});

test('advanced audio processing labels exist in both English catalogs and the template', () => {
  for (const label of ['Overall audio boost','Less overall audio boost','More overall audio boost','Less night mode compression','More night mode compression','Raises all decoded audio channels, with peak limiting. Not for sound passed through.','Off','Low','Medium','High']) {
    const id = 'msgid ' + JSON.stringify(label) + '\n';
    assert.ok(read('locales/messages.pot').includes(id), label);
    for(const locale of ['en','en-GB']) {
      const catalog = read('locales/'+locale+'.po');
      const at = catalog.indexOf(id);
      assert.ok(at >= 0 && !catalog.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);
    }
  }
});

 test('personal library labels and list-name placeholders are translated',()=>{ for(const label of ["My Library","Personal library","Personal lists","New personal list","Save search","Saved searches","More like this","Less like this","Add to {name}","Remove from {name}","Show as Home row","Remove selected"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });

test('anime release centre translations include dynamic offset',()=>{ for(const label of ["Anime release centre","Check recent pinned releases","Check sources","Sources found","Awaiting sources","Source check failed","English audio reported","Release offset: {offset} days","Unclassified"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });

test('followed release controls and season progress are translated',()=>{ for(const label of ["Follow releases","Unfollow releases","Automatic source checks","In-app release alerts","Following releases","Check recent followed releases","Season: {watched} of {known} known episodes watched","New episode sources found"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });

test('experimental features and playback controls have complete English translations',()=>{ for(const label of ["Per-series sound processing","Custom remote mappings","Device handoff","Connected-device controls","Dual-stream Live TV","Playback quality statistics","Continue on another device","Playback transferred","Handoff not confirmed. Local playback was kept.","Add to multiscreen","Left audio","Right audio","Close multiscreen","Second channel could not play","Save sound settings for this series","Use global sound settings"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });

test('V4.19 closeout features have complete English translations',()=>{ for(const label of ["First multiscreen channel:","Long-press another channel to add it.","Remove first multiscreen channel","Remote button diagnostic","Start button test","Stop button test","Across catalogues","Previous catalogues","Next catalogues","Android release notifications","Release notifications","Unverified"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });

test('V4.20 multiview pane labels have English and template entries',()=>{ for(const label of ["Change left channel","Change right channel","Left video: {name}","Right video: {name}"]){const id='msgid '+JSON.stringify(label)+'\n';assert.ok(read('locales/messages.pot').includes(id),label);for(const locale of ['en','en-GB']){const c=read('locales/'+locale+'.po');const at=c.indexOf(id);assert.ok(at>=0&&!c.slice(at+id.length).startsWith('msgstr ""\n'),locale+': '+label);}} });
