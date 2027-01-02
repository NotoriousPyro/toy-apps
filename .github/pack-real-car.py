"""Usage: python3 pack-real-car.py <path to the real-car folder of a clean checkout> <new empty output folder> [targets]
Targets default to linux-x64 linux-arm64 win-x64; give darwin-arm64 darwin-x64 on a Mac, which signs them.
Builds the publishable zips (needs Node 22 or newer; downloads Node from nodejs.org, checksum checked)."""
import sys, os, zipfile, subprocess, shutil, json, tarfile, glob
game, out = os.path.abspath(sys.argv[1]), os.path.abspath(sys.argv[2])
os.makedirs(out, exist_ok=True)
targets = sys.argv[3:] or ['linux-x64', 'linux-arm64', 'win-x64']
subprocess.check_call(['node', game + '/lan-host/package.js', *targets])
dist = game + '/lan-host/dist'
tar = glob.glob(dist + '/node-v*/node-v*.tar.gz')[0]
with tarfile.open(tar) as t:
    licence = t.extractfile(os.path.basename(tar)[:-7] + '/LICENSE').read()
files = json.loads(subprocess.check_output(['node', '-e',
    "const p=require(process.argv[1]);process.stdout.write(JSON.stringify(p.stamp(p.assets(),process.argv[2])))",
    game + '/lan-host/package.js', out]))
for extra in ['ASSETS.md', 'js/vendor/jsQR.LICENSE', 'js/vendor/qrcode.LICENSE']:
    files[extra] = game + '/' + extra
with zipfile.ZipFile(out + '/real-car-web.zip', 'w', zipfile.ZIP_DEFLATED) as z:
    for name in sorted(files):
        z.write(files[name], 'real-car/' + name)
if os.path.exists(out + '/build.js'): os.remove(out + '/build.js')
for t in targets:
    exe = 'real-car-host-' + t + ('.exe' if t.startswith('win') else '')
    with zipfile.ZipFile(out + '/real-car-host-' + t + '.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
        z.write(dist + '/' + exe, exe)
        z.write(game + '/lan-host/QUICKSTART.md', 'QUICKSTART.md')
        z.write(game + '/ASSETS.md', 'ASSETS.md')
        z.writestr('NODE-LICENSE.txt', licence)
