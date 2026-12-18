"""Store the bundled icon library in one deterministic archive in the build output."""
from pathlib import Path
import sys
from zipfile import ZipFile, ZipInfo

runtime = Path(sys.argv[1]).resolve()
if runtime.name != 'eiagent-runtime' or runtime.parent.name != 'resources':
    raise ValueError('Expected packaged runtime')
root = runtime / 'ppt-master/skills/ppt-master'
icons = root / 'templates/icons'
script = root / 'scripts/icon_sync.py'
source = script.read_text(encoding='utf-8')
marker = '        elif dst.is_file():'
files = sorted(icons.glob('*/*.svg'))
if source.count(marker) != 1 or not files:
    raise ValueError('Unexpected PPT Master layout')
archive = icons / 'icons.zip'
with ZipFile(archive, 'x') as out:
    for file in files:
        out.writestr(ZipInfo(file.relative_to(icons).as_posix()), file.read_bytes())
with ZipFile(archive) as packed:
    if packed.testzip() or len(packed.namelist()) != len(files):
        raise ValueError('Icon archive verification failed')
fallback = '''        elif (global_dir / "icons.zip").is_file():
            from zipfile import ZipFile
            with ZipFile(global_dir / "icons.zip") as packed:
                key = f"{lib}/{name}.svg"
                if key in packed.namelist():
                    dst.parent.mkdir(parents=True, exist_ok=True)
                    dst.write_bytes(packed.read(key))
                    copied.append(f"{lib}/{name}")
                elif dst.is_file():
                    copied.append(f"{lib}/{name} (already in project)")
                else:
                    missing.append(f"{lib}/{name}")
'''
updated = source.replace(marker, fallback + marker)
compile(updated, str(script), 'exec')
script.write_text(updated, encoding='utf-8')
for file in files:
    file.unlink()
print('Packed', len(files), 'SVG icons')
