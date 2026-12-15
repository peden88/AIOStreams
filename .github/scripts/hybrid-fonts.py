"""Use the same Inter release as the standalone client, including its licence."""
from pathlib import Path
from shutil import copyfile
from fontTools.ttLib import TTFont

source = Path('packages/web/node_modules/@fontsource/inter')
target = Path('packages/android/app/src/main/assets/hybrid')
target.mkdir(parents=True, exist_ok=True)
copyfile(next(source.glob('LICENSE*')), target/'Inter-LICENSE.txt')
for weight in [400, 500, 600, 700]:
    font = TTFont(source/'files'/f'inter-latin-{weight}-normal.woff2')
    font.flavor = None
    font.save(target/f'inter-{weight}.ttf')
