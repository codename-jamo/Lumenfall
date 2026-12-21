# Run a Blender model script headless and wait for it.
#   python probe/tools/models/blender/run.py gloam          -> runs gloam.py, writes the .glb-free JS mesh + .blend
# Finds Blender from $BLENDER, then `blender` on PATH, then the Microsoft Store launcher alias.
import glob, os, shutil, subprocess, sys, time

HERE = os.path.dirname(os.path.abspath(__file__))
WEB = os.path.normpath(os.path.join(HERE, '..', '..', '..'))   # probe/


def find_blender():
    if os.environ.get('BLENDER'):
        return os.environ['BLENDER']
    b = shutil.which('blender')
    if b:
        return b
    apps = os.path.join(os.environ.get('LOCALAPPDATA', ''), 'Microsoft', 'WindowsApps')
    for d in sorted(glob.glob(os.path.join(apps, 'BlenderFoundation.Blender*')), reverse=True):
        for exe in ('blender.exe', 'blender-launcher.exe'):
            if os.path.exists(os.path.join(d, exe)):
                return os.path.join(d, exe)
    sys.exit('Blender not found: install it or set BLENDER to blender.exe')


def main():
    name = sys.argv[1] if len(sys.argv) > 1 else 'gloam'
    script = os.path.join(HERE, name + '.py')
    log = os.path.join(HERE, '.' + name + '.log')
    done = log + '.done'
    for f in (log, done):
        if os.path.exists(f):
            os.remove(f)
    exe = find_blender()
    # the Store launcher may return before Blender finishes: the script writes `done` as its last act
    subprocess.run([exe, '-b', '--factory-startup', '--python', script, '--', WEB, log, done])
    t0 = time.time()
    while not os.path.exists(done) and time.time() - t0 < 300:
        time.sleep(0.5)
    if os.path.exists(log):
        print(open(log, encoding='utf-8').read())
    ok = os.path.exists(done) and open(done).read().strip() == 'ok'
    for f in (log, done):
        if os.path.exists(f):
            os.remove(f)
    sys.exit(0 if ok else 1)


if __name__ == '__main__':
    main()
