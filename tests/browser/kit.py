"""Opens the real game in headless Chromium and takes over its clock.
Needs: pip install playwright && playwright install chromium, and a dev build (node tools/build.mjs --dev)."""
import contextlib, http.server, os, threading, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..')
SIZES = {'M': (390, 844, True, 2), 'S': (360, 640, True, 2), 'L': (844, 390, True, 2), 'W': (1366, 768, False, 1), 'T': (768, 1024, True, 1), 'H': (1920, 1080, False, 1), 'C': (821, 462, False, 1), 'N': (320, 568, True, 2)}
CLOCK = """()=>{const g=game;window.requestAnimationFrame=()=>0;const draw=g.view.gl.render.bind(g.view.gl);
  window.run=(s,last)=>{const v=g.view.gl;v.render=(s,c)=>{if(v.getRenderTarget()===g.view.powder.rt)draw(s,c)};const n=Math.round(s*60);for(let i=0;i<n;i++)g.step(1/60);v.render=draw;if(last!==false)g.step(1/60);};
  window.sleep=ms=>new Promise(r=>setTimeout(r,ms)); window.go=async(s,last)=>{for(let t=0;t<s;t+=.1){run(.1,false);await sleep(0)}if(last)run(0,true)}}"""
results = []

class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass

@contextlib.contextmanager
def site():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), functools.partial(Quiet, directory=os.path.join(ROOT, 'dist-dev')))
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    try:
        with sync_playwright() as p:
            b = p.chromium.launch(args=['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'])
            yield b, f'http://127.0.0.1:{srv.server_port}/index.html'
            b.close()
    finally: srv.shutdown()

def boot(b, url, size, q='low', save=None):
    w, h, touch, dpr = SIZES[size]
    c = b.new_context(viewport={'width': w, 'height': h}, has_touch=touch, is_mobile=touch, device_scale_factor=dpr); pg = c.new_page(); pg.log = []
    pg.on('console', lambda m: pg.log.append(m.type + ': ' + m.text[:300]) if m.type in ('error', 'warning') and 'GL Driver' not in m.text and 'parallel_shader' not in m.text else None)
    pg.on('pageerror', lambda e: pg.log.append('PAGEERROR ' + str(e)[:600]))
    if save: c.add_init_script(f"try{{if(!localStorage.getItem('midnight-carrom'))localStorage.setItem('midnight-carrom',{save!r})}}catch(e){{}}")
    pg.goto(url + f'?q={q}'); ready(pg); return pg
def ready(pg):
    pg.wait_for_function('window.game', timeout=60000); pg.evaluate(CLOCK); pg.evaluate('go(.8)'); pg.wait_for_timeout(280)
def reload(pg): pg.reload(); ready(pg)
def click(pg, act): pg.click(f'.sheet:last-child [data-act="{act}"]'); pg.evaluate('go(.3)'); pg.wait_for_timeout(260)
def sheet(pg): return pg.evaluate("[...document.querySelectorAll('#sheets .sheet:not(.bye)')].map(s=>s.innerText.replace(/\\s+/g,' ').slice(0,500))")
def till(pg, text, n=30):
    for _ in range(n):
        s = sheet(pg)
        if s and text in s[-1]: pg.wait_for_timeout(250); return True
        pg.evaluate('go(.3)'); pg.wait_for_timeout(20)
    return False
def ok(name, good, extra=''): results.append(bool(good)); print(('ok   ' if good else 'FAIL ') + name, '' if good else extra)
def done():
    print(sum(results), 'of', len(results)); raise SystemExit(0 if all(results) else 1)
