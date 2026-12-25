"""Two players: on one screen, over the internet (with a meeting point started here), and through an artifact's room."""
import subprocess, sys
from kit import *
BOT = """async (n)=>{const g=game;let bad=[];for(let i=0;i<n;i++){const d=g.duel;if(!d)return ['match vanished'];
  for(let k=0;k<200&&!(g.canAim()||g.ui.busy);k++)await go(.15);
  if(g.ui.busy){await sleep(460);const b=document.querySelector('.sheet:last-of-type:not(.bye) [data-act=next],.sheet:last-of-type:not(.bye) [data-act=again]');if(!b)return ['stuck on a sheet'];b.click();await go(.4);continue}
  const q=d.duel,s=q.s;if(g.shown!==q.world)bad.push('screen shows another board');
  const plates=[...document.querySelectorAll('#duel .plate')],on=plates.findIndex(p=>p.classList.contains('on'));
  if(on<0)bad.push('nobody is lit');
  const cs=q.world.coins(),t=cs[Math.floor(Math.random()*cs.length)],x=q.freeX((Math.random()-.5)*40),dx=t.x-x+(Math.random()-.5)*2,dy=t.y-q.baseY(),L=Math.hypot(dx,dy)||1;
  Object.assign(g.aim,{x,dx:dx/L,dy:dy/L,power:.35+Math.random()*.65,mode:'pull'});await go(.05);g.shoot();if(q.phase!=='moving')bad.push('shot refused');
  if(bad.length>5)break}
  for(let k=0;k<200&&!(g.canAim()||g.ui.busy);k++)await go(.15);return bad}"""
J2 = "()=>JSON.stringify(game.duel.duel.save())"
def two(a, b, sec):  # both clocks run side by side
    for _ in range(int(sec / .3)): a.evaluate('go(.3)'); b.evaluate('go(.3)'); a.wait_for_timeout(15)
def quiet(a, b):
    for _ in range(120):
        two(a, b, .3)
        f = "()=>!game.duel.busy&&!game.duel.moving"
        if a.evaluate(f) and b.evaluate(f) and a.evaluate('game.duel.duel.s.n') == b.evaluate('game.duel.duel.s.n'): return True
    return False
def shot(pg, x, dx, dy, p): return pg.evaluate("([x,dx,dy,p])=>{const g=game,L=Math.hypot(dx,dy);Object.assign(g.aim,{x:g.duel.duel.freeX(x),dx:dx/L,dy:dy/L,power:p,mode:'pull'});const n=g.duel.duel.s.n;g.shoot();return g.duel.duel.s.n>n}", [x, dx, dy, p])
def online(a, b, tag):
    click(a, 'duel'); click(a, 'host'); a.wait_for_selector('.code', timeout=15000); a.wait_for_timeout(300); code = a.inner_text('.code'); ok(f'{tag}: a five-letter code', len(code) == 5, code)
    click(b, 'duel'); click(b, 'join'); b.fill('.codein', 'aeiou'); click(b, 'sit'); ok(f'{tag}: a bad code is explained', 'five letters' in b.inner_text('.err'))
    b.fill('.codein', code.lower()); b.press('.codein', 'Enter')
    for _ in range(60):
        two(a, b, .3)
        if a.evaluate('!!game.duel') and b.evaluate('!!game.duel'): break
        a.wait_for_timeout(250)
    ok(f'{tag}: both sit down', a.evaluate('!!game.duel') and b.evaluate('!!game.duel'), [sheet(a), sheet(b), b.log]); quiet(a, b)
    ok(f'{tag}: host breaks, guest waits', a.evaluate('game.canAim()') and not b.evaluate('game.canAim()'))
    ok(f'{tag}: guest sits across', a.evaluate("game.duel.seat") == 0 and b.evaluate("game.view.project(0,25.2).y>game.view.project(0,-25.2).y"))
    ok(f'{tag}: guest cannot shoot out of turn', not shot(b, 0, 0, 1, .5))
    a.evaluate("()=>{Object.assign(game.aim,{dx:.6,dy:.8,power:.7,mode:'pull'})}"); two(a, b, 1.2); a.wait_for_timeout(250); two(a, b, .6); ok(f'{tag}: guest sees the host aim', abs(b.evaluate('game.duel.farNow.p') - .7) < .1, b.evaluate('game.duel.farNow'))
    a.evaluate("()=>game.cancel()"); played = 0
    for i in range(10):
        me, _ = (a, b) if a.evaluate('game.canAim()') else (b, a)
        if a.evaluate('game.ui.busy'): click(a if i % 2 else b, 'next'); quiet(a, b); continue
        s = -1 if me is b else 1; played += shot(me, (i * 7 % 30 - 15), s * (.3 - .07 * i), s, .6 + .04 * i); a.wait_for_timeout(120); quiet(a, b)
        if a.evaluate(J2) != b.evaluate(J2): ok(f'{tag}: boards agree after shot {i}', False); return code
    ok(f'{tag}: {played} shots and both boards agree to the last digit', played >= 6 and a.evaluate(J2) == b.evaluate(J2), played)
    return code

with site() as (b, url):
    # ---- one screen
    pg = boot(b, url, 'M'); J = pg.evaluate; click(pg, 'duel'); ok('menu opens', 'Same screen' in sheet(pg)[-1]); click(pg, 'rules'); ok('rules explain the double foul', 'Double foul' in pg.inner_text('.sheet:last-child')); click(pg, 'close'); click(pg, 'to:25'); click(pg, 'local'); J('go(5)')
    ok('player one breaks', J('game.canAim()&&game.duel.duel.s.turn===0')); bad = J(BOT, 30); ok('30 shots by two robots', not bad, bad); ok('turns changed hands', J('game.duel.duel.s.n') >= 20)
    if sheet(pg): click(pg, 'next'); J('go(5)')
    J("()=>{const d=game.duel;d.duel.s.turn=1;d.duel.s.phase='aim';}"); J("()=>{void game.duel.turn(true)}"); J('go(2)')
    # player two, with a real finger: pulling down the screen shoots up the screen, which is towards player one
    cdp = pg.context.new_cdp_session(pg); touch = lambda t, p: (cdp.send('Input.dispatchTouchEvent', {'type': t, 'touchPoints': [{'x': x, 'y': y} for x, y in p]}), J('go(.05)'))
    touch('touchStart', [(200, 400)]); touch('touchMove', [(200, 450)]); touch('touchMove', [(196, 520)]); pg.wait_for_timeout(80); s = J('[game.aim.mode,game.aim.dy,game.aim.power]'); ok('player two aims from the far side', s[0] == 'pull' and s[1] < -.9 and s[2] > .4, s)
    touch('touchMove', [(200, 330)]); touch('touchMove', [(200, 290)]); pg.wait_for_timeout(80); s = J('[game.aim.dy,game.aim.power]'); ok('dragging up aims back behind the line', s[0] > .9 and s[1] > .3, s); touch('touchEnd', []); ok('and it shoots', J('game.duel.moving')); J('go(9)')
    n = J('game.duel.duel.s.n'); reload(pg); click(pg, 'duel'); ok('a match can be carried on', 'Carry on your match' in sheet(pg)[-1]); click(pg, 'resume'); J('go(5)'); ok('from the same shot', J('game.duel.duel.s.n') == n, [n, J('game.duel.duel.s.n')])
    ok('a run is untouched by it', J('game.p.run') is None); pg.click('#duel .menu'); pg.wait_for_timeout(300); click(pg, 'home'); ok('leaving goes home', J('!game.duel') and 'Two players' in sheet(pg)[0]); ok('no errors in the console', not pg.log, pg.log); pg.context.close()
    # ---- fouls and endings, shot for real
    pg = boot(b, url, 'S'); J = pg.evaluate; click(pg, 'duel'); click(pg, 'to:25'); click(pg, 'local'); J('go(5)')
    SET = "(f)=>{const d=game.duel,q=d.duel,w=q.world;q.s.phase='aim';q.s.broke=true;q.s.turn=0;q.s.fouls=[f,0];q.s.owes=[0,0];let i=0,k=0;for(const c of w.bodies){if(c.kind==='white'){c.alive=i>=4;c.x=-20+i++*4;c.y=20}else if(c.kind!=='striker'){c.alive=true;c.x=-20+k++*4;c.y=14}}}"
    SINK = "()=>{const q=game.duel.duel,x=q.freeX(20),dx=31.2-x,dy=-31.2-q.baseY(),L=Math.hypot(dx,dy);Object.assign(game.aim,{x,dx:dx/L,dy:dy/L,power:.35,mode:'pull'});game.shoot()}"
    say = "document.querySelector('#duel .say')?.textContent"; left = "game.duel.duel.world.bodies.filter(c=>c.alive&&c.kind==='white').length"
    for f, name, back in [(0, 'a foul gives one back', 1), (1, 'a second foul running gives two back', 2)]:
        J(SET, f); n = J(left); J(SINK); words = set()
        for _ in range(60):
            J('go(.2)'); words.add(J('document.body.innerText').replace('\n', ' '))
            if J('game.canAim()') and J('game.duel.duel.s.turn') == 1: break
        ok(name + ' and the turn passes', J(left) == n + back and J('game.duel.duel.s.turn') == 1, [n, J(left), J('JSON.stringify(game.duel.duel.s)')[:200]]); ok('  and says so', any(('Double foul' if f else 'Foul') in w for w in words)); J("()=>{game.duel.duel.s.turn=0;void game.duel.turn(true)}"); J('go(2)')
    for pts, name, act in [(0, 'a board ends', 'next'), (24, 'the match ends', 'again')]:
        J("(p)=>{const q=game.duel.duel,s=q.s;s.phase='aim';s.broke=true;s.turn=0;s.owes=[0,0];s.fouls=[0,0];s.pts=[p,3];s.queen=0;const me=q.color(0);let k=0,j=0;for(const c of q.world.bodies){if(c.kind==='queen')c.alive=false;else if(c.kind===me){c.alive=k++===0;c.x=27;c.y=-29.5}else if(c.kind!=='striker'){c.alive=true;c.x=-20+j++*4;c.y=14}}}", pts)
        J("()=>{const q=game.duel.duel,c=q.world.bodies.find(c=>c.alive&&c.kind===q.color(0)),x=q.freeX(20);c.x=28.6;c.y=-28.6-0;const dx=c.x-x,dy=c.y-q.baseY(),L=Math.hypot(dx,dy);Object.assign(game.aim,{x,dx:dx/L,dy:dy/L,power:.2,mode:'pull'});game.shoot()}")
        for _ in range(60):
            J('go(.2)')
            if sheet(pg) or J('game.canAim()'): break
        s = sheet(pg); J('run(0,true)'); pg.wait_for_timeout(350); pg.screenshot(path=f'/tmp/end_{pts}.jpg', type='jpeg'); ok(name, s and pg.query_selector(f'.sheet:last-child [data-act={act}]'), [s, J('JSON.stringify(game.duel.duel.s)')[:300]])
        if s: click(pg, act); J('go(4)'); ok('  and the next one deals', J('game.canAim()') and J('game.duel.duel.world.coins().length') == 19)
    ok('no errors in the console', not pg.log, pg.log); pg.context.close()
    # ---- playing alone: a coin behind the line, dragged at with a finger
    pg = boot(b, url, 'M'); J = pg.evaluate; click(pg, 'play'); J('go(6)'); J("()=>{window.C=game.shown.bodies.find(c=>c.alive&&c.kind==='white');C.x=0;C.y=-30.5}")
    cdp = pg.context.new_cdp_session(pg)
    for y in (420, 380, 300): cdp.send('Input.dispatchTouchEvent', {'type': 'touchStart' if y == 420 else 'touchMove', 'touchPoints': [{'x': 200, 'y': y}]}); J('go(.05)')
    pg.wait_for_timeout(80); cdp.send('Input.dispatchTouchEvent', {'type': 'touchEnd', 'touchPoints': []}); J('go(.3)'); ok('alone: a coin behind the line can be hit', J('!C.alive||C.x!==0||C.y!==-30.5')); pg.context.close()
    # ---- over the internet
    srv = subprocess.Popen(['npx', 'peerjs', '--host', '127.0.0.1', '--port', '9017', '--path', '/'], cwd=ROOT, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, shell=os.name == 'nt')
    try:
        import time; time.sleep(3); MEET = "()=>{game.meet={host:'127.0.0.1',port:9017,path:'/',secure:false}}"
        a, g = boot(b, url, 'W'), boot(b, url, 'M'); a.evaluate(MEET); g.evaluate(MEET)
        click(g, 'duel'); click(g, 'join'); g.fill('.codein', 'BCDFG'); click(g, 'sit'); g.wait_for_timeout(8000); ok('net: an unknown code is explained', 'No table' in g.inner_text('.err'), g.inner_text('.err')); click(g, 'close'); click(g, 'close')
        code = online(a, g, 'net')
        c = boot(b, url, 'S'); c.evaluate(MEET); click(c, 'duel'); click(c, 'join'); c.fill('.codein', code); click(c, 'sit'); c.wait_for_timeout(2500); ok('net: a third person is turned away', 'Two people' in c.inner_text('.err'), c.inner_text('.err')); c.context.close(); two(a, g, .6); ok('net: and the match goes on', not a.evaluate('!!game.duel.away'))
        me = a if a.evaluate('game.canAim()') else g; me.evaluate("()=>{game.duel.deadline=Date.now()-1}"); n = a.evaluate('game.duel.duel.s.turn'); me.wait_for_timeout(900); quiet(a, g); ok('net: running out of time passes the turn', a.evaluate('game.duel.duel.s.turn') != n and a.evaluate(J2) == g.evaluate(J2))
        g.context.set_offline(True); g.evaluate("()=>game.duel.link.close&&0"); st = g.evaluate(J2); g.close(); g = None
        for _ in range(50):
            a.evaluate('go(.3)'); a.wait_for_timeout(300)
            if len(sheet(a)): break
        ok('net: a friend who vanishes is noticed', any(w in ' '.join(sheet(a)) for w in ['Lost your friend', 'has left']), sheet(a)); a.context.close()
        # a friend who comes back finds the match as it was
        a, g = boot(b, url, 'W'), boot(b, url, 'M'); a.evaluate(MEET); g.evaluate(MEET); code = online(a, g, 'net again'); st = a.evaluate(J2)
        g.evaluate("()=>{const p=game.duel.link;window.removeEventListener('pagehide',p.close);window.dispatchEvent=()=>true}"); g.evaluate("()=>{game.duel.link.send=()=>{};game.duel.link.close=()=>{}}"); a.evaluate("()=>game.duel.dropped()"); ok('net: a dropped line waits', 'Lost your friend' in sheet(a)[-1]); two(a, g, .6); a.evaluate("()=>game.duel.joined()"); quiet(a, g); ok('net: and carries on', not a.evaluate('game.ui.busy') and a.evaluate(J2) == st == g.evaluate(J2))
        ok('no errors in the console', not a.log and not g.log, [a.log, g.log]); a.context.close(); g.context.close()
    finally: srv.terminate()
    # ---- inside an artifact, with a stand-in for its room
    ROOM = """(()=>{const ch=new BroadcastChannel('room'),me='p'+Math.random().toString(36).slice(2);const ps=new Map();let fs=[],pres={};const tell=()=>fs.forEach(f=>f({peers:[...ps].map(([peer,presence])=>({peer,sameTab:peer===me,presence}))}));ps.set(me,{});ch.onmessage=e=>{const m=e.data;if(m.gone)ps.delete(m.p);else{const isNew=!ps.has(m.p);ps.set(m.p,m.v);if(isNew)ch.postMessage({p:me,v:pres})}tell()};
      window.claude={use:async n=>n==='room'?{join:async name=>{ch.postMessage({p:me,v:pres});return {presence:async v=>{pres={...pres,...v};if(JSON.stringify(pres).length>4096)throw new Error('too big');ps.set(me,pres);ch.postMessage({p:me,v:pres});tell()},onPeers:f=>{fs.push(f);setTimeout(tell);return()=>{fs=[]}},leave:async()=>{ch.postMessage({p:me,gone:1})}}}}:null}})()"""
    ctx = b.new_context(viewport={'width': 900, 'height': 600}); ctx.add_init_script(ROOM); tabs = []
    for _ in range(2):
        t = ctx.new_page(); t.log = []; t.on('pageerror', lambda e, t=t: t.log.append(str(e)[:300])); t.goto(url + '?q=low'); ready(t); t.evaluate("()=>{try{localStorage.clear()}catch{}}"); tabs.append(t)
    online(*tabs, 'room'); tabs[1].evaluate("()=>{game.toTitle()}"); tabs[0].wait_for_timeout(700); tabs[0].evaluate('go(.5)'); ok('room: leaving tells the other side', 'has left' in ' '.join(sheet(tabs[0])), sheet(tabs[0])); ok('no page errors', not tabs[0].log and not tabs[1].log, [t.log for t in tabs]); ctx.close()
done()
