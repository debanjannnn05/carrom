"""python tests/browser/robot.py seeds shots size   e.g.  a,b,c 80 W   (a seed starting with d plays the daily board)"""
import subprocess, sys, tempfile, time
from kit import *

seeds, shots, size = (sys.argv[1:] + ['a,b,d1', '60', 'W'][len(sys.argv) - 1:])[:3]
js = os.path.join(tempfile.mkdtemp(), 'robot.js')
subprocess.run(['npx', 'esbuild', os.path.join(ROOT, 'tests/browser/robot.ts'), '--bundle', '--format=iife', '--define:process.argv=[]', '--outfile=' + js, '--log-level=warning'], cwd=ROOT, check=True, shell=os.name == 'nt')
with site() as (b, url):
    for s in seeds.split(','):
        t = time.time(); pg = boot(b, url, size); pg.add_script_tag(path=js)
        setup = pg.evaluate('([s,d])=>openAll(s,d)', [s, s.startswith('d')]); pg.evaluate('([s,n])=>fuzz(s,{shots:n,cheat:.7})', [s, int(shots)])
        bad = pg.evaluate('FZ') + pg.log; ok(f'robot {s} {setup} {time.time() - t:.0f}s', not bad, bad); pg.context.close()
done()
