"""Saving, reloading, winning, losing, extra time, the daily board, settings, broken saves, no storage."""
from kit import *

SHOT="()=>{const p=.9;const g=game,a=g.aim;Object.assign(a,{x:g.run.freeX(0),dx:.02,dy:1,power:p,mode:'pull'});g.shoot()}"
with site() as (b,url):
    pg=boot(b,url,'W'); J=pg.evaluate; log=pg.log
    # --- first run
    ok('first title has no daily button and no carry on', 'daily' not in sheet(pg)[0].lower() and 'Carry' not in sheet(pg)[0], sheet(pg))
    click(pg,'play'); J("go(4)"); ok('first play skips the table screen', J("game.canAim()"), sheet(pg))
    ok('hand is showing', J("getComputedStyle(document.querySelector('.hand')).opacity")=='1' )
    # reload before the first shot
    reload(pg); ok('title offers to carry on', 'Carry on' in sheet(pg)[0], sheet(pg)); click(pg,'resume'); J("go(3)"); ok('resumes at the same board', J("game.canAim()&&game.run.board.shotsTaken===0"))
    # reload in the middle of a shot
    J("()=>{game.run.s.board.target=99999}"); J(SHOT); J("go(.3)"); ok('moving', J("game.run.s.phase")=='moving'); reload(pg); click(pg,'resume'); J("go(3)")
    st=J("[game.run.board.shotsTaken,game.run.s.phase]"); ok('a shot cannot be taken back by reloading', st[0]==1, st)
    # win during a reload
    J("()=>{game.run.s.board.target=1;game.run.s.board.score=0}"); 
    J("()=>{const g=game,c=g.run.world.coins()[0];c.x=31;c.y=31;const a=g.aim;a.x=g.run.freeX(0);const dx=31-a.x,dy=31+25.2,L=Math.hypot(dx,dy);Object.assign(a,{dx:dx/L,dy:dy/L,power:.6,mode:'pull'});g.shoot()}"); J("go(.2)")
    ph=J("(game.p.run||{}).phase"); reload(pg); click(pg,'resume'); J("go(3)"); pg.wait_for_timeout(300); s=sheet(pg)
    ok(f'winning shot then reload lands on the winnings ({ph})', ph!='won' or 'match is lit' in s[-1], s)
    if ph!='won': J("()=>{game.run.s.board.score=5;game.busy=true;game.run.win();game.after(game.run.out.splice(0))}"); J("go(3)"); pg.wait_for_timeout(300)
    ok('board behind the winnings is the real one', J("game.shown===game.run.world"))
    click(pg,'go'); J("go(1)"); pg.wait_for_timeout(300); ok('stall opens', 'Matchbox stall' in sheet(pg)[-1], sheet(pg))
    a0=J("[game.run.s.annas,JSON.stringify(game.run.s.shop)]"); reload(pg); click(pg,'resume'); J("go(1)"); pg.wait_for_timeout(300); a1=J("[game.run.s.annas,JSON.stringify(game.run.s.shop)]"); ok('stall is the same after a reload', a0==a1 and 'Matchbox stall' in sheet(pg)[-1], [a0,a1])
    click(pg,'menu'); ok('pause opens over the stall','Paused' in sheet(pg)[-1],sheet(pg)); click(pg,'go'); click(pg,'next'); J("go(3)"); ok('second board', J("game.canAim()&&game.run.s.stage===1"))
    # losing
    J("()=>{const r=game.run;r.s.board.shotsLeft=1;r.s.board.target=99999;game.ui.shots(r)}"); J("()=>{const g=game,a=g.aim;Object.assign(a,{x:g.run.freeX(-20),dx:-.99,dy:.1,power:.1,mode:'pull'});g.shoot()}"); J("go(.1)")
    ok('losing shot is saved as lost', J("game.p.run.phase")=='lost', J("game.p.run.phase")); reload(pg); click(pg,'resume'); J("go(4)"); pg.wait_for_timeout(300)
    ok('ending shows', 'lamp goes out' in sheet(pg)[-1], sheet(pg)); ok('run is gone from the save', J("JSON.parse(localStorage.getItem('midnight-carrom')).run")==None); ok('one run counted, something unlocked', J("game.p.runs===1&&game.p.unlocked.length===1"), J("[game.p.runs,game.p.unlocked]"))
    reload(pg); ok('title now has the daily board', 'daily' in sheet(pg)[0].lower(), sheet(pg)); ok('not carrying on', 'Carry' not in sheet(pg)[0])
    # victory
    J("()=>{game.begin('run')}"); J("go(3)"); J("()=>{const r=game.run;r.s.stage=11;r.startBoard();r.s.board.score=9999;r.s.stats.sunk=40;r.out.length=0;game.busy=true;r.win();game.ui.board(r);game.after(r.out.splice(0))}"); ok('last board is won',till(pg,'match is lit'),sheet(pg)); click(pg,'go'); ok('victory shows',till(pg,'beat the house'),sheet(pg)); v=J("[game.p.runs,game.p.wins,game.p.sunk,game.p.nightMax,game.p.unlocked.length]"); print('   after victory',v)
    reload(pg); ok('victory survives a reload','Carry on' in sheet(pg)[0],sheet(pg)); click(pg,'resume'); J("go(2)"); pg.wait_for_timeout(300); ok('and shows again','beat the house' in sheet(pg)[-1],sheet(pg)); ok('without counting twice', J("[game.p.runs,game.p.wins,game.p.sunk,game.p.nightMax,game.p.unlocked.length]")==v, J("[game.p.runs,game.p.wins,game.p.sunk,game.p.nightMax,game.p.unlocked.length]"))
    click(pg,'on'); J("go(1)"); pg.wait_for_timeout(300); ok('endless opens the stall','Matchbox' in sheet(pg)[-1],sheet(pg)); click(pg,'next'); J("go(3)"); ok('extra time label', 'Extra time' in J("document.querySelector('#hud .act').textContent"), J("document.querySelector('#hud .act').textContent"))
    J("()=>{const r=game.run;r.s.board.shotsLeft=0;r.setPhase('lost');game.after(r.out.splice(0))}"); J("go(4)"); pg.wait_for_timeout(300); w=J("[game.p.runs,game.p.wins,game.p.sunk]"); ok('extra time does not count as another night', w==v[:3], [w,v]); click(pg,'home'); pg.wait_for_timeout(300); J("go(.5)")
    # daily
    J("()=>{game.today=()=>new Date('2027-01-05T10:00:00Z');game.toTitle()}"); pg.wait_for_timeout(300); click(pg,'daily'); J("go(3)"); seed=J("game.run.s.seed"); la=J("JSON.stringify(game.run.s.board.coins)"); ok('daily seed', seed=='daily:2027-01-05', seed)
    J("()=>{game.toTitle()}"); pg.wait_for_timeout(300); ok('daily can be left and finished','Finish daily' in sheet(pg)[0],sheet(pg)); click(pg,'daily'); J("go(3)"); ok('same daily board', la==J("JSON.stringify(game.run.s.board.coins)"))
    J("()=>{const r=game.run;r.s.board.shotsLeft=0;r.setPhase('lost');game.after(r.out.splice(0))}"); J("go(4)"); pg.wait_for_timeout(300); ok('daily ending has no play again', 'Back to the club' in sheet(pg)[-1] and 'Play again' not in sheet(pg)[-1], sheet(pg)); click(pg,'home'); pg.wait_for_timeout(300); J("go(.5)"); ok('daily is done', 'Daily done' in sheet(pg)[0] and J("document.querySelector('[data-act=daily]').disabled"), sheet(pg))
    J("()=>{game.today=()=>new Date('2027-01-06T10:00:00Z');game.toTitle()}"); pg.wait_for_timeout(300); click(pg,'daily'); J("go(3)"); J("()=>{const r=game.run;r.s.board.shotsLeft=0;r.setPhase('lost');game.after(r.out.splice(0))}"); J("go(4)"); pg.wait_for_timeout(300); ok('two days in a row','2 days in a row' in sheet(pg)[-1],sheet(pg)); click(pg,'home'); pg.wait_for_timeout(300)
    ok('normal run is not touched by the daily', J("game.p.run")==None)
    # new night over an old one
    J("()=>{game.begin('run')}"); J("go(3)"); J("game.toTitle()"); pg.wait_for_timeout(300); click(pg,'play'); ok('asks before throwing a night away','Start again?' in sheet(pg)[-1],sheet(pg)); click(pg,'no'); ok('keeps it', J("!!game.p.run")); click(pg,'play'); click(pg,'yes'); ok('table opens','Set the table' in sheet(pg)[-1],sheet(pg)); click(pg,'close'); ok('old night is gone', J("!game.p.run"))
    # settings stick
    click(pg,'options'); pg.select_option('.sheet:last-child select','low'); pg.click('.sheet:last-child [data-set=calm]'); click(pg,'close'); reload(pg); ok('settings are kept', J("game.p.settings.quality==='low'&&game.p.settings.calm===true"))
    click(pg,'options'); click(pg,'wipe'); click(pg,'yes'); pg.wait_for_timeout(300); ok('erase works', J("game.p.runs===0&&game.p.unlocked.length===0&&game.p.settings.quality==='low'") and 'daily' not in sheet(pg)[-1].lower(), sheet(pg))
    ok('no errors in the console', not log, log[:5]); pg.context.close()
    # --- broken saves
    for name,raw in [('garbage','{{{'),('null','null'),('wrong version','{"v":9}'),('half a run','{"v":1,"runs":3,"run":{"v":1,"board":{"coins":[]},"charms":[]}}'),('odd types','{"v":1,"runs":"x","tips":5,"settings":{"sound":"loud"},"daily":[1,2],"best":null,"run":7,"unlocked":{"a":1}}')]:
        pg=boot(b,url,'W',save=raw); click(pg,'play') if 'Carry' not in sheet(pg)[0] else None; pg.evaluate("go(3)"); s=sheet(pg)
        ok('survives a save that is '+name, not [l for l in pg.log if 'PAGEERROR' in l] and (pg.evaluate("game.canAim()") or 'Set the table' in s[-1]), [pg.log,s]); pg.context.close()
    # --- the graphics card takes the picture away
    pg=boot(b,url,'M'); click(pg,'play'); pg.evaluate("go(4)"); pg.evaluate("game.view.gl.getContext().getExtension('WEBGL_lose_context').loseContext()"); pg.wait_for_timeout(500)
    ok('losing the picture offers a way back',pg.evaluate("!document.querySelector('#load').classList.contains('off')&&document.querySelector('#load .btn').textContent==='Wake it up'")); pg.click('#load .btn'); pg.wait_for_function("window.game&&document.querySelector('.title')",timeout=60000); ready(pg); ok('and the night is still there','Carry on' in sheet(pg)[0],sheet(pg)); pg.context.close()
    # --- no storage at all
    c=b.new_context(viewport={'width':1000,'height':700}); c.add_init_script("Object.defineProperty(window,'localStorage',{get(){throw new DOMException('no','SecurityError')}})"); pg=c.new_page(); er=[]; pg.on('pageerror',lambda e: er.append(str(e)[:300])); pg.goto(url+'?q=low'); ready(pg); click(pg,'play'); pg.evaluate("go(4)"); ok('plays without storage', pg.evaluate("game.canAim()") and not er, er); c.close()
done()
