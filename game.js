;(() => {
    const $ = sel => document.querySelector(sel);
    const canvas = $('#game');
    const ctx = canvas.getContext('2d');
  
    const ui = {
      score: $('#score'),
      best:  $('#best'),
      menu:  $('#menu'),
      gameover: $('#gameover'),
      final: $('#final'),
      startBtn: $('#startBtn'),
      retryBtn: $('#retryBtn'),
      jumpBtn:  $('#jumpBtn'),
      muteBtn:  $('#muteBtn'),
    };
  
    // ----------- Settings -----------
    const G = { // tuned at ~1080p; we scale with px ratio
      gravity: 2800,
      jumpV: 1050,
      baseSpeed: 360,       // px/s initial
      accel: 42,            // px/s^2
      maxSpeed: 980,
      spawnMin: 0.95,       // seconds
      spawnMax: 1.8,
      cloudSpawn: [1.3, 2.6],
      floorH: 96,           // ground height (logical px)
    };
  
    // ----------- Retina canvas -----------
    let DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
    let W = 0, H = 0; // canvas internal size
    function resize() {
      const rect = canvas.getBoundingClientRect();
      DPR = Math.max(1, Math.min(2, window.devicePixelRatio || 1));
      W = Math.round(rect.width * DPR);
      H = Math.round(rect.height * DPR);
      canvas.width = W; canvas.height = H;
    }
    window.addEventListener('resize', resize, {passive:true});
    resize();
  
    // ----------- RNG -----------
    const rand = (a=0,b=1) => a + Math.random()*(b-a);
    const rint = (a,b) => Math.floor(rand(a,b+1));
  
    // ----------- Audio (tiny synth) -----------
    const SFX = (() => {
      let ctx, out, muted = false;
      function init(){
        if (!ctx) {
          const AC = window.AudioContext || window.webkitAudioContext;
          if (!AC) return; // no audio available
          ctx = new AC();
          out = ctx.createGain();
          out.gain.value = 0.2; // global volume
          out.connect(ctx.destination);
        }
      }
      function ensure(){ init(); if (ctx && ctx.state === 'suspended') ctx.resume(); }
      function blip(type='sine', freq=440, dur=0.18, a=0.005, d=0.14){
        if (muted || !ctx) return;
        const t = ctx.currentTime;
        const o = ctx.createOscillator();
        const g = ctx.createGain();
        o.type = type; o.frequency.setValueAtTime(freq, t);
        g.gain.setValueAtTime(0, t);
        g.gain.linearRampToValueAtTime(1, t + a);
        g.gain.exponentialRampToValueAtTime(0.0001, t + a + d);
        o.connect(g); g.connect(out);
        o.start(t); o.stop(t + dur);
      }
      return {
        resume: ensure,
        toggle(){ muted = !muted; return muted; },
        jump(){ blip('square', 680, 0.18, 0.01, 0.16); },
        hit(){ blip('sawtooth', 120, 0.5, 0.001, 0.45); },
        tick(){ blip('triangle', 960, 0.1, 0.005, 0.07); },
        celebrate(){ blip('square', 880, 0.25, 0.005, 0.2); setTimeout(()=>blip('triangle', 1320, 0.25), 80); },
      }
    })();
  
    // ----------- Game state -----------
    let state = 'menu'; // 'playing' | 'gameover'
    let time = 0;       // seconds since start
    let speed = G.baseSpeed; // current ground speed
    let score = 0;      // integer
    let best = Number(localStorage.getItem('jbr_best') || 0) || 0;
    ui.best.textContent = `Meilleur : ${best}`;
  
    const world = {
      floorY(){ return H - G.floorH * DPR; },
      entities: [],
      obstacles: [],
      clouds: [],
      particles: [],
      nextSpawn: 1.0,
      nextCloud: 0.6,
    };
  
    // ----------- Bretzel hero -----------
    const hero = {
      x: 0.22, // as fraction of width
      y: 0, vy: 0, w: 110, h: 90, rot: 0,
      onGround: false,
      winkT: 0,
    };
  
    function resetGame(){
      time = 0; speed = G.baseSpeed; score = 0; state = 'playing';
      world.entities.length = 0; world.obstacles.length = 0; world.clouds.length = 0; world.particles.length = 0;
      world.nextSpawn = rand(G.spawnMin, G.spawnMax);
      world.nextCloud = rand(...G.cloudSpawn);
      hero.y = world.floorY() - 120 * DPR; hero.vy = 0; hero.rot = 0; hero.onGround = true; hero.winkT = 0;
      SFX.resume();
    }
  
    // ----------- Input -----------
    function jump(){
      if (state !== 'playing') return;
      if (hero.onGround) {
        hero.vy = -G.jumpV * DPR; hero.onGround = false; SFX.jump();
      }
    }
  
    window.addEventListener('keydown', (e)=>{
      if (e.code === 'Space' || e.code === 'ArrowUp'){ e.preventDefault(); if (state==='menu'){ startGame(); } jump(); }
      if (e.key === 'r' || e.key === 'R') { if (state!=='playing') startGame(); }
      if (e.key === 'm' || e.key === 'M') toggleMute();
    });
    canvas.addEventListener('pointerdown', ()=>{ if (state==='menu'){ startGame(); } jump(); });
    ui.jumpBtn.addEventListener('click', ()=>{ if (state==='menu'){ startGame(); } jump(); });
  
    function toggleMute(){
      const muted = SFX.toggle();
      ui.muteBtn.textContent = muted ? '🔇 Muet' : '🔊 Son';
    }
    ui.muteBtn.addEventListener('click', toggleMute);
  
    ui.startBtn.addEventListener('click', startGame);
    ui.retryBtn.addEventListener('click', startGame);
  
    function startGame(){
      ui.menu.classList.add('hidden'); ui.gameover.classList.add('hidden');
      SFX.resume();
      resetGame();
    }
  
    // ----------- Utility draws -----------
    function shadow(fn){
      ctx.save(); ctx.shadowColor = 'rgba(0,0,0,.18)'; ctx.shadowBlur = 18*DPR; ctx.shadowOffsetY = 10*DPR; fn(); ctx.restore();
    }
    function roundedRect(x,y,w,h,r){
      const rr = Math.min(r, w/2, h/2);
      ctx.beginPath();
      ctx.moveTo(x+rr,y);
      ctx.arcTo(x+w,y,x+w,y+h,rr);
      ctx.arcTo(x+w,y+h,x,y+h,rr);
      ctx.arcTo(x,y+h,x,y,rr);
      ctx.arcTo(x,y,x+w,y,rr);
      ctx.closePath();
    }
  
    // Pretzel cartoon
    function drawPretzel(x,y,scale=1, face=true){
      ctx.save();
      ctx.translate(x,y);
      ctx.scale(scale, scale);
      // dough base
      ctx.lineWidth = 18*DPR; ctx.lineCap='round'; ctx.lineJoin='round';
      ctx.strokeStyle = '#9c5a18'; ctx.fillStyle = '#d49447';
      // Pretzel path (two loops)
      ctx.beginPath();
      ctx.moveTo(-80*DPR, -10*DPR);
      ctx.bezierCurveTo(-110*DPR,-70*DPR, -10*DPR,-80*DPR, 0, -20*DPR);
      ctx.bezierCurveTo(10*DPR,-80*DPR, 110*DPR,-70*DPR, 80*DPR, -10*DPR);
      ctx.bezierCurveTo(70*DPR, 40*DPR, 10*DPR, 10*DPR, 0, 40*DPR);
      ctx.bezierCurveTo(-10*DPR,10*DPR, -70*DPR,40*DPR, -80*DPR,-10*DPR);
      ctx.closePath();
      shadow(()=>{ ctx.fill(); ctx.stroke(); });
      // salt crystals
      for(let i=0;i<10;i++){
        const sx = rint(-70,70)*DPR, sy = rint(-40,35)*DPR, s = rand(4,7)*DPR;
        ctx.save(); ctx.translate(sx,sy); ctx.rotate(rand(0,Math.PI));
        ctx.fillStyle = '#fff'; ctx.globalAlpha = .9;
        ctx.beginPath();
        ctx.moveTo(0,-s); ctx.lineTo(s,0); ctx.lineTo(0,s); ctx.lineTo(-s,0); ctx.closePath(); ctx.fill();
        ctx.restore();
      }
      if (face){
        // Eyes
        const blink = (Date.now()%2200 < 120);
        ctx.fillStyle = '#fff'; ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 3*DPR;
        for (const dx of [-28*DPR, 28*DPR]){
          ctx.beginPath(); roundedRect(dx-12*DPR, -8*DPR, 24*DPR, blink?4*DPR:20*DPR, 8*DPR); ctx.fill(); ctx.stroke();
          if (!blink){ ctx.fillStyle = '#2b1a0c'; ctx.beginPath(); ctx.arc(dx, 0, 5*DPR, 0, Math.PI*2); ctx.fill(); ctx.fillStyle='#fff'; }
        }
        // Smile
        ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 4*DPR; ctx.beginPath(); ctx.arc(0, 18*DPR, 20*DPR, 0, Math.PI, false); ctx.stroke();
      }
      ctx.restore();
    }
  
    // Obstacles (cartoon snacks)
    function spawnObstacle(){
      const kind = Math.random();
      const baseY = world.floorY();
      const x = W + 40*DPR;
      if (kind < .45){ // Salt stick
        const w = 36*DPR, h = rand(80, 140)*DPR;
        world.obstacles.push({kind:'stick', x, y: baseY - h, w, h, passed:false});
      } else if (kind < .8){ // Cheese wedge
        const w = 120*DPR, h = 90*DPR;
        world.obstacles.push({kind:'cheese', x, y: baseY - h, w, h, passed:false});
      } else { // Beer mug (taller)
        const w = 70*DPR, h = 150*DPR;
        world.obstacles.push({kind:'mug', x, y: baseY - h, w, h, passed:false});
      }
    }
  
    function drawObstacle(o){
      ctx.save();
      if (o.kind==='stick'){
        // crunchy salt stick
        const r=10*DPR; ctx.fillStyle = '#c97a2b'; ctx.strokeStyle="#8a4f1d"; ctx.lineWidth=4*DPR;
        roundedRect(o.x, o.y, o.w, o.h, r); shadow(()=>{ctx.fill(); ctx.stroke();});
        // crystals
        for(let i=0;i<6;i++){
          const sx = rand(o.x+6*DPR, o.x+o.w-6*DPR), sy = rand(o.y+6*DPR, o.y+o.h-12*DPR), s = rand(3,5)*DPR;
          ctx.save(); ctx.translate(sx,sy); ctx.rotate(rand(0,Math.PI)); ctx.fillStyle = '#fff';
          ctx.beginPath(); ctx.moveTo(0,-s); ctx.lineTo(s,0); ctx.lineTo(0,s); ctx.lineTo(-s,0); ctx.closePath(); ctx.fill(); ctx.restore();
        }
      }
      else if (o.kind==='cheese'){
        // triangle wedge
        ctx.fillStyle = '#ffd45a'; ctx.strokeStyle = '#b48b0a'; ctx.lineWidth = 4*DPR;
        ctx.beginPath(); ctx.moveTo(o.x, o.y+o.h); ctx.lineTo(o.x+o.w, o.y+o.h); ctx.lineTo(o.x+20*DPR, o.y); ctx.closePath();
        shadow(()=>{ ctx.fill(); ctx.stroke();});
        // holes
        ctx.fillStyle = '#f7bf2d';
        for (let i=0;i<4;i++){ ctx.beginPath(); const cx=rand(o.x+20*DPR,o.x+o.w-20*DPR), cy=rand(o.y+20*DPR,o.y+o.h-20*DPR); ctx.arc(cx,cy, rand(6,12)*DPR,0,Math.PI*2); ctx.fill(); }
      }
      else if (o.kind==='mug'){
        // beer mug
        const r=12*DPR; ctx.fillStyle = '#ffe28a'; ctx.strokeStyle = '#ad7c0b'; ctx.lineWidth = 4*DPR;
        roundedRect(o.x, o.y, o.w, o.h, r); shadow(()=>{ ctx.fill(); ctx.stroke(); });
        // foam
        ctx.fillStyle = '#fff'; for (let i=0;i<5;i++){ ctx.beginPath(); ctx.arc(o.x + 10*DPR + i*12*DPR, o.y - 4*DPR, 10*DPR, 0, Math.PI*2); ctx.fill(); }
        // handle
        ctx.beginPath(); ctx.strokeStyle = '#ad7c0b'; ctx.lineWidth = 6*DPR; ctx.arc(o.x + o.w + 8*DPR, o.y + o.h*0.5, 18*DPR, Math.PI/2, -Math.PI/2, true); ctx.stroke();
      }
      ctx.restore();
    }
  
    // Clouds & scenery
    function spawnCloud(){
      const s = rand(.6, 1.6); const y = rand(H*0.08, H*0.45);
      world.clouds.push({ x: W + 60*DPR, y, s, w: 140*DPR*s, h: 70*DPR*s });
    }
    function drawCloud(c){
      ctx.save(); ctx.translate(c.x, c.y); ctx.scale(c.s, c.s);
      ctx.fillStyle = '#fff';
      shadow(()=>{
        ctx.beginPath();
        ctx.arc(0,0,26*DPR,0,Math.PI*2);
        ctx.arc(30*DPR, -8*DPR, 20*DPR, 0, Math.PI*2);
        ctx.arc(60*DPR, 0, 24*DPR, 0, Math.PI*2);
        ctx.rect(-20*DPR, 10*DPR, 100*DPR, 26*DPR);
        ctx.fill();
      });
      ctx.restore();
    }
  
    // Ground pattern (pretzel crumbs)
    const groundPattern = (()=>{
      const t = document.createElement('canvas');
      t.width = 220*DPR; t.height = 100*DPR; const g = t.getContext('2d');
      // base stripe
      g.fillStyle = '#ffd7a3'; g.fillRect(0,0,t.width,t.height);
      g.fillStyle = '#f3b873'; g.fillRect(0, t.height-26*DPR, t.width, 26*DPR);
      // crumbs
      for(let i=0;i<36;i++){
        const x = rand(0,t.width), y = rand(8*DPR, t.height-30*DPR), r = rand(2,5)*DPR;
        g.fillStyle = i%2? '#b86a24' : '#a45b1f'; g.beginPath(); g.arc(x,y,r,0,Math.PI*2); g.fill();
      }
      return t;
    })();
  
    // Particles (crumbs on hit)
    function addCrumbs(x,y){
      for(let i=0;i<20;i++){
        world.particles.push({x, y, vx: rand(-240,240)*DPR, vy: rand(-420,-160)*DPR, r: rand(2,5)*DPR, life: rand(.5,1.1)});
      }
    }
  
    function drawParticles(dt){
      for(let i=world.particles.length-1;i>=0;i--){
        const p = world.particles[i];
        p.vy += 2400*dt; p.x += p.vx*dt; p.y += p.vy*dt; p.life -= dt;
        ctx.globalAlpha = Math.max(0, p.life);
        ctx.fillStyle = '#a45b1f'; ctx.beginPath(); ctx.arc(p.x,p.y,p.r,0,Math.PI*2); ctx.fill(); ctx.globalAlpha = 1;
        if (p.life<=0 || p.y>H) world.particles.splice(i,1);
      }
    }
  
    // ----------- Main loop -----------
    let last = performance.now();
    function tick(now){
      const dt = Math.min(0.033, (now - last)/1000);
      last = now;
  
      ctx.clearRect(0,0,W,H);
  
      // Sky gradient overlay (already in CSS, but reinforce and allow flashes)
      const sky = ctx.createLinearGradient(0,0,0,H);
      sky.addColorStop(0,'rgba(255,255,255,0)');
      sky.addColorStop(1,'rgba(255,255,255,0)');
      ctx.fillStyle = sky; ctx.fillRect(0,0,W,H);
  
      // Parallax: clouds
      world.nextCloud -= dt; if (world.nextCloud<=0){ spawnCloud(); world.nextCloud = rand(...G.cloudSpawn); }
      const cloudV = speed*0.25;
      for (let i=world.clouds.length-1;i>=0;i--){ const c = world.clouds[i]; c.x -= cloudV*dt; if (c.x < -200*DPR) world.clouds.splice(i,1); else drawCloud(c); }
  
      // Parallax: far hills (wavy)
      ctx.save(); ctx.translate(0, H*0.78);
      ctx.fillStyle = '#b8f5d9AA';
      ctx.beginPath(); ctx.moveTo(0,40*DPR);
      const hillAmp = 30*DPR, hillLen = 180*DPR;
      for(let x=0;x<=W+hillLen;x+=hillLen){ const y=Math.sin((x/timeScale())*0.01 + time*0.3)*hillAmp; ctx.quadraticCurveTo(x - hillLen*0.5, y, x, 40*DPR); }
      ctx.lineTo(W, H); ctx.lineTo(0,H); ctx.closePath(); ctx.fill();
      ctx.restore();
  
      // Ground
      const floorY = world.floorY();
      const groundH = H - floorY;
      // scroll pattern
      const t = groundPattern;
      const scroll = (time * speed * 1.2) % t.width;
      for(let x=-scroll; x<W; x+=t.width){ ctx.drawImage(t, x, floorY, t.width, groundH); }
  
      if (state === 'playing'){
        time += dt; speed = Math.min(G.maxSpeed, G.baseSpeed + G.accel * time);
        // hero physics
        hero.vy += G.gravity * DPR * dt; hero.y += hero.vy * dt;
        const targetY = floorY - 120*DPR;
        if (hero.y >= targetY){ hero.y = targetY; hero.vy = 0; hero.onGround = true; }
  
        // spawn obstacles
        world.nextSpawn -= dt;
        if (world.nextSpawn <= 0) { spawnObstacle(); world.nextSpawn = rand(G.spawnMin, G.spawnMax) * Math.max(.5, 1.2 - time*0.04); }
  
        // move/draw obstacles and collisions
        for (let i=world.obstacles.length-1;i>=0;i--){
          const o = world.obstacles[i]; o.x -= speed*dt;
          drawObstacle(o);
          if (!o.passed && (o.x + o.w) < heroX()) { o.passed = true; score++; SFX.tick(); ui.score.textContent = `Score : ${score}`; }
          if (o.x + o.w < -40*DPR) world.obstacles.splice(i,1);
          else if (AABB(o, heroBox())){ // collision
            addCrumbs(heroX(), hero.y);
            SFX.hit();
            gameOver(); break;
          }
        }
  
        // particles
        drawParticles(dt);
      }
  
      // hero draw (with cute wobble)
      const wob = Math.sin(time*10) * (hero.onGround ? 2*DPR : 6*DPR);
      const s = 0.9 + (hero.onGround?0:0.05);
      ctx.save(); ctx.translate(heroX(), hero.y + wob); ctx.rotate(hero.rot); drawPretzel(0,0, s); ctx.restore();
  
      // HUD line (ground)
      ctx.strokeStyle = '#a05a1a88'; ctx.lineWidth = 3*DPR; ctx.beginPath(); ctx.moveTo(0,floorY+.5); ctx.lineTo(W, floorY+.5); ctx.stroke();
  
      requestAnimationFrame(tick);
    }
  
    function gameOver(){
      state = 'gameover';
      if (score > best) { best = score; localStorage.setItem('jbr_best', String(best)); ui.best.textContent = `Meilleur : ${best}`; SFX.celebrate(); }
      ui.final.textContent = `Score : ${score}`;
      ui.gameover.classList.remove('hidden');
    }
  
    function heroX(){ return Math.round(W * hero.x); }
    function heroBox(){ return { x: heroX() - 46*DPR, y: hero.y - 40*DPR, w: 92*DPR, h: 80*DPR }; }
    function AABB(a,b){ return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y; }
    function timeScale(){ return Math.max(1, speed/200); }
  
    // Start loop
    requestAnimationFrame(tick);
  
    // ----------- Accessibility: focus buttons -----------
    // Ensure AudioContext starts on first interaction
    ['click','pointerdown','keydown','touchstart'].forEach(ev=> document.addEventListener(ev, ()=>SFX.resume(), {once:true, passive:true}));
  
    // Initial text
    ui.score.textContent = `Score : ${score}`;
  })();
  