"""Fingers, mouse and keyboard, sent as real browser events."""
from kit import *

FRESH="()=>{const r=game.run;r.s.board.target=99999;r.s.board.shotsLeft=9;game.ui.board(r)}"
def rest(J):
    for _ in range(80):
        J("go(.2)")
        if J("game.canAim()"): return
with site() as (b,url):
    # ---- fingers
    pg=boot(b,url,'M'); J=pg.evaluate; cdp=pg.context.new_cdp_session(pg)
    P=lambda x,y: J(f"(()=>{{const p=game.view.project({x},{y});return [p.x,p.y]}})()")
    def touch(t,pts): cdp.send('Input.dispatchTouchEvent',{'type':t,'touchPoints':[{'x':x,'y':y,'id':i} for i,(x,y) in enumerate(pts)]}); J("go(.05)")
    click(pg,'play'); J("go(4)"); J(FRESH)
    a=P(5,0); touch('touchStart',[a]); 
    for k in range(1,9): touch('touchMove',[(a[0]-3*k,a[1]+11*k)])
    s=J("[game.aim.mode,game.aim.power,game.aim.dx,game.aim.dy]"); ok('a finger pulls the shot back',s[0]=='pull' and s[1]>.5 and s[2]>0 and s[3]>.9,s); ok('and points it the other way',s[2]>0)
    touch('touchEnd',[]); ok('letting go shoots',J("game.run.s.phase")=='moving'); rest(J)
    n=J("game.run.board.shotsTaken"); touch('touchStart',[a]); touch('touchMove',[(a[0],a[1]+60)]); touch('touchStart',[(a[0],a[1]+60),(a[0]+90,a[1])]); ok('a second finger calls it off',J("game.aim.power")==0,J("[game.aim.mode,game.aim.power]")); touch('touchEnd',[]); ok('no shot was taken',J("game.run.board.shotsTaken")==n)
    touch('touchStart',[a]); touch('touchMove',[(a[0],a[1]+4)]); touch('touchEnd',[]); ok('a tiny pull does nothing',J("game.run.board.shotsTaken")==n)
    touch('touchStart',[a]); touch('touchMove',[(a[0],a[1]+70)]); touch('touchMove',[(a[0],a[1]+3)]); touch('touchEnd',[]); ok('pushing back to the start cancels',J("game.run.board.shotsTaken")==n)
    s0=P(J("game.aim.x"),-25.2); touch('touchStart',[s0]); 
    for k in range(1,8): touch('touchMove',[(s0[0]+12*k,s0[1])])
    x=J("game.aim.x"); touch('touchEnd',[]); ok('the striker slides along its line',x>8,x); ok('sliding does not shoot',J("game.run.board.shotsTaken")==n)
    r=J("(()=>{const r=document.querySelector('.slide').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()"); y=r[1]+r[3]/2; touch('touchStart',[(r[0]+r[2]/2,y)]); touch('touchMove',[(r[0]+r[2]*.2,y)]); touch('touchMove',[(r[0]+4,y)]); pg.wait_for_timeout(120); touch('touchEnd',[]); pg.wait_for_timeout(60); x=J("game.aim.x"); ok('the slider under the board moves it too',abs(x-J('game.run.freeX(-20.4)'))<.6,x); ok('and stops at the end of the line',x>=-20.5,x)
    touch('touchStart',[a]); touch('touchMove',[(a[0],a[1]+70)]); pg.set_viewport_size({'width':844,'height':390}); pg.wait_for_timeout(300); J("go(.4)"); ok('turning the phone keeps the game on screen',J("game.ui.app.dataset.layout==='wide'&&game.ui.app.dataset.short==='1'")); touch('touchEnd',[]); rest(J); pg.set_viewport_size({'width':390,'height':844}); pg.wait_for_timeout(300); J("go(.4)"); ok('and back',J("game.ui.app.dataset.layout")=='tall'); rest(J)
    # tap on a charm, then outside
    J("()=>{game.run.s.charms=[{id:'kajal',n:0}];game.run.s.powders=['tea'];game.ui.shelf(game.run)}"); q=J("(()=>{const r=document.querySelector('[data-powder]').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()"); pg.touchscreen.tap(*q); pg.wait_for_timeout(300); ok('tapping a powder opens it',J("game.ui.busy")); left=J("game.run.board.shotsLeft"); click(pg,'use'); J("go(1)"); ok('strong tea gives a shot',J("game.run.board.shotsLeft")==left+1); ok('and is used up',J("game.run.s.powders.length")==0)
    ok('no errors in the console', not pg.log, pg.log); pg.context.close()
    # ---- keys only
    pg=boot(b,url,'W'); J=pg.evaluate; K=pg.keyboard
    K.press('Tab'); f=J("document.activeElement.dataset.act"); ok('tab reaches the menu',f=='play',f); pg.wait_for_timeout(450); K.press('Enter'); J("go(4)"); ok('enter starts',J("game.canAim()")); J(FRESH)
    K.press('Space'); ok('space during the hint does not fire',J("game.run.s.phase")=='aim'); 
    K.down('ArrowRight'); J("go(.5)"); K.up('ArrowRight'); x=J("game.aim.x"); ok('right arrow slides',x>5,x)
    K.down('ArrowUp'); J("go(.6)"); K.up('ArrowUp'); K.down('a'); J("go(.3)"); K.up('a'); s=J("[game.aim.mode,game.aim.power,game.aim.dx]"); ok('up and A set power and turn',s[0]=='keys' and s[1]>.7 and s[2]<0,s)
    K.press('Escape'); pg.wait_for_timeout(260); ok('escape pauses',J("game.paused")and 'Paused' in J("document.querySelector('.sheet:last-child').innerText")); pg.wait_for_timeout(250); K.press('Escape'); pg.wait_for_timeout(260); J("go(.2)"); ok('escape again goes back',not J("game.paused")and not J("game.ui.busy"))
    K.press('Space'); J("go(.1)"); 
    if J("game.run.s.phase")=='aim': K.press('Space')
    ok('space shoots',J("game.run.s.phase")=='moving'); K.press('Space'); rest(J)
    # ---- mouse
    P=lambda x,y: J(f"(()=>{{const p=game.view.project({x},{y});return [p.x,p.y]}})()"); n=J("game.run.board.shotsTaken")
    a=P(0,5); pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(a[0],a[1]+200,steps=6); pg.mouse.move(a[0]-30,1400,steps=3); J("go(.1)"); ok('pulling past the window edge keeps the aim',J("game.aim.power")==1,J("game.aim.power")); pg.mouse.up(); J("go(.05)"); ok('and still shoots',J("game.run.board.shotsTaken")==n+1); rest(J)
    pg.mouse.move(*a); pg.mouse.down(button='right'); pg.mouse.move(a[0],a[1]+150); pg.mouse.up(button='right'); ok('right button does nothing',J("game.aim.mode")=='idle')
    pg.mouse.move(*a); pg.mouse.down(); pg.mouse.move(a[0],a[1]+150,steps=4); J("window.dispatchEvent(new Event('blur'))"); J("()=>{Object.defineProperty(document,'hidden',{value:true,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"); ok('leaving the tab lets the shot go',J("game.aim.power")==0); J("()=>{Object.defineProperty(document,'hidden',{value:false,configurable:true});document.dispatchEvent(new Event('visibilitychange'))}"); n=J("game.run.board.shotsTaken"); pg.mouse.up(); J("go(.1)"); ok('coming back does not fire it',J("game.run.board.shotsTaken")==n)
    ok('no errors in the console', not pg.log, pg.log); pg.context.close()
done()
