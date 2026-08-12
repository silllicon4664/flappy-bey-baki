(() => {
  'use strict';

  // ── DOM ──────────────────────────────────────────────
  const canvas = document.getElementById('game-canvas');
  const ctx = canvas.getContext('2d');
  const overlay = document.getElementById('overlay');
  const startScreen = document.getElementById('start-screen');
  const gameoverScreen = document.getElementById('gameover-screen');
  const hud = document.getElementById('hud');
  const startBtn = document.getElementById('start-btn');
  const restartBtn = document.getElementById('restart-btn');
  const currentScoreEl = document.getElementById('current-score');
  const menuHighScoreEl = document.getElementById('menu-high-score');
  const finalScoreEl = document.getElementById('final-score');
  const finalHighScoreEl = document.getElementById('final-high-score');
  const newRecordEl = document.getElementById('new-record');

  // ── Constants ────────────────────────────────────────
  // Tek tık = sabit, dengeli sıçrama (combo yok → spam gerekmez)
  const GAME_WIDTH = 400;
  const GAME_HEIGHT = 600;
  const GRAVITY = 1450;
  const FLAP = -450;
  const MAX_FALL = 520;
  const PIPE_SPEED = 165;
  const PIPE_WIDTH = 60;
  const PIPE_GAP = 168;
  const PIPE_SPAWN_INTERVAL = 1.9;
  const GROUND_HEIGHT = 80;
  const BIRD_SIZE = 34;
  const FLAP_COOLDOWN = 0.12;
  const HIGH_SCORE_KEY = 'flappy_bey_baki_highscore';

  const STATES = { MENU: 'menu', PLAYING: 'playing', GAMEOVER: 'gameover' };

  // ── State ────────────────────────────────────────────
  let state = STATES.MENU;
  let score = 0;
  let highScore = loadHighScore();
  let bird = null;
  let pipes = [];
  let pipeTimer = 0;
  let groundOffset = 0;
  let cloudOffset = 0;
  let animFrameId = null;
  let lastTime = 0;
  let audioCtx = null;
  let wingPhase = 0;
  let flapCooldown = 0;
  let groundDecor = [];

  menuHighScoreEl.textContent = highScore;

  // ── Audio (Web Audio API, no external files) ─────────
  function ensureAudio() {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (audioCtx.state === 'suspended') audioCtx.resume();
  }

  function playTone(freq, duration, type = 'sine', volume = 0.15) {
    if (!audioCtx) return;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(volume, audioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start();
    osc.stop(audioCtx.currentTime + duration);
  }

  function playFlapSound() { playTone(420, 0.08, 'square', 0.1); }
  function playScoreSound() { playTone(660, 0.12, 'sine', 0.12); playTone(880, 0.12, 'sine', 0.1); }
  function playHitSound() {
    playTone(150, 0.3, 'sawtooth', 0.15);
    playTone(80, 0.4, 'square', 0.1);
  }

  // ── Persistence ────────────────────────────────────────
  function loadHighScore() {
    try { return parseInt(localStorage.getItem(HIGH_SCORE_KEY), 10) || 0; }
    catch { return 0; }
  }

  function saveHighScore(val) {
    try { localStorage.setItem(HIGH_SCORE_KEY, String(val)); }
    catch { /* ignore */ }
  }

  // ── Bird ─────────────────────────────────────────────
  function createBird() {
    return {
      x: GAME_WIDTH * 0.25,
      y: GAME_HEIGHT / 2,
      velocity: 0,
      rotation: 0,
    };
  }

  function updateBird(dt) {
    bird.velocity += GRAVITY * dt;
    if (bird.velocity > MAX_FALL) bird.velocity = MAX_FALL;
    bird.y += bird.velocity * dt;
    bird.rotation = Math.min(Math.max(bird.velocity * 0.003, -0.5), 1.2);
    wingPhase += dt * 12;
    if (flapCooldown > 0) flapCooldown = Math.max(0, flapCooldown - dt);
  }

  function flap() {
    if (flapCooldown > 0) return;
    bird.velocity = FLAP;
    flapCooldown = FLAP_COOLDOWN;
    playFlapSound();
  }

  // ── Pipes ────────────────────────────────────────────
  function createPipe() {
    const minTop = 60;
    const maxTop = GAME_HEIGHT - GROUND_HEIGHT - PIPE_GAP - 60;
    const topHeight = minTop + Math.random() * (maxTop - minTop);
    return {
      x: GAME_WIDTH + PIPE_WIDTH,
      topHeight,
      scored: false,
    };
  }

  function updatePipes(dt) {
    pipeTimer += dt;
    if (pipeTimer >= PIPE_SPAWN_INTERVAL) {
      pipes.push(createPipe());
      pipeTimer = 0;
    }

    for (let i = pipes.length - 1; i >= 0; i--) {
      pipes[i].x -= PIPE_SPEED * dt;
      if (pipes[i].x + PIPE_WIDTH < 0) pipes.splice(i, 1);
    }
  }

  function checkScore() {
    for (const pipe of pipes) {
      if (!pipe.scored && pipe.x + PIPE_WIDTH < bird.x) {
        pipe.scored = true;
        score++;
        currentScoreEl.textContent = score;
        playScoreSound();
      }
    }
  }

  // ── Collision ────────────────────────────────────────
  function checkCollision() {
    const pad = 4;
    const bx = bird.x;
    const by = bird.y;
    const br = BIRD_SIZE / 2 - pad;

    if (by - br < 0 || by + br > GAME_HEIGHT - GROUND_HEIGHT) return true;

    for (const pipe of pipes) {
      const inX = bx + br > pipe.x && bx - br < pipe.x + PIPE_WIDTH;
      if (!inX) continue;
      if (by - br < pipe.topHeight || by + br > pipe.topHeight + PIPE_GAP) return true;
    }
    return false;
  }

  // ── Drawing ──────────────────────────────────────────
  function drawBackground() {
    const grad = ctx.createLinearGradient(0, 0, 0, GAME_HEIGHT);
    grad.addColorStop(0, '#4ec0ca');
    grad.addColorStop(0.6, '#87ceeb');
    grad.addColorStop(1, '#98d8aa');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, GAME_WIDTH, GAME_HEIGHT);

    cloudOffset = (cloudOffset + 0.3) % (GAME_WIDTH + 200);
    drawClouds();
  }

  function drawClouds() {
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    const clouds = [
      { x: 50 - cloudOffset * 0.3, y: 80, s: 1 },
      { x: 200 - cloudOffset * 0.2, y: 140, s: 0.7 },
      { x: 320 - cloudOffset * 0.25, y: 60, s: 0.85 },
      { x: 450 - cloudOffset * 0.3, y: 110, s: 0.6 },
    ];
    for (const c of clouds) {
      const x = ((c.x % (GAME_WIDTH + 100)) + GAME_WIDTH + 100) % (GAME_WIDTH + 100) - 50;
      drawCloud(x, c.y, c.s);
    }
  }

  function drawCloud(x, y, scale) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(scale, scale);
    ctx.beginPath();
    ctx.arc(0, 0, 25, 0, Math.PI * 2);
    ctx.arc(30, -5, 20, 0, Math.PI * 2);
    ctx.arc(55, 0, 22, 0, Math.PI * 2);
    ctx.arc(25, 8, 18, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawPipe(x, topHeight) {
    const bottomY = topHeight + PIPE_GAP;
    const bottomHeight = GAME_HEIGHT - GROUND_HEIGHT - bottomY;

    ctx.fillStyle = '#2ecc71';
    ctx.strokeStyle = '#27ae60';
    ctx.lineWidth = 3;

    drawPipeSegment(x, 0, topHeight, true);
    drawPipeSegment(x, bottomY, bottomHeight, false);
  }

  function drawPipeSegment(x, y, h, isTop) {
    ctx.fillRect(x, y, PIPE_WIDTH, h);
    ctx.strokeRect(x, y, PIPE_WIDTH, h);

    const capH = 24;
    const capY = isTop ? y + h - capH : y;
    ctx.fillStyle = '#27ae60';
    ctx.fillRect(x - 4, capY, PIPE_WIDTH + 8, capH);
    ctx.strokeRect(x - 4, capY, PIPE_WIDTH + 8, capH);
    ctx.fillStyle = '#2ecc71';
  }

  function initGroundDecor() {
    groundDecor = [];
    for (let x = 0; x < GAME_WIDTH + 120; x += 1) {
      if (Math.random() > 0.72) continue;
      groundDecor.push({
        x,
        h: 6 + Math.random() * 14,
        w: 1 + Math.random() * 2,
        shade: Math.random(),
        type: Math.random() > 0.88 ? 'tuft' : 'blade',
      });
    }
    for (let i = 0; i < 18; i++) {
      groundDecor.push({
        x: Math.random() * (GAME_WIDTH + 120),
        type: 'pebble',
        r: 2 + Math.random() * 3,
        shade: Math.random(),
      });
    }
  }

  function drawGround() {
    const scrollSpeed = state === STATES.PLAYING ? PIPE_SPEED : PIPE_SPEED * 0.35;
    groundOffset = (groundOffset + scrollSpeed * (1 / 60)) % (GAME_WIDTH + 120);
    const gy = GAME_HEIGHT - GROUND_HEIGHT;

    const soilGrad = ctx.createLinearGradient(0, gy, 0, GAME_HEIGHT);
    soilGrad.addColorStop(0, '#7cb342');
    soilGrad.addColorStop(0.08, '#8d6e4a');
    soilGrad.addColorStop(0.35, '#6d4c2f');
    soilGrad.addColorStop(1, '#4e342e');
    ctx.fillStyle = soilGrad;
    ctx.fillRect(0, gy, GAME_WIDTH, GROUND_HEIGHT);

    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(0, gy + 2, GAME_WIDTH, 6);

    ctx.strokeStyle = 'rgba(62,39,35,0.25)';
    ctx.lineWidth = 1;
    for (let y = gy + 18; y < GAME_HEIGHT; y += 14) {
      ctx.beginPath();
      for (let x = 0; x <= GAME_WIDTH; x += 8) {
        const wave = Math.sin((x + groundOffset * 0.4 + y) * 0.08) * 2;
        if (x === 0) ctx.moveTo(x, y + wave);
        else ctx.lineTo(x, y + wave);
      }
      ctx.stroke();
    }

    for (const item of groundDecor) {
      const x = ((item.x - groundOffset) % (GAME_WIDTH + 120) + GAME_WIDTH + 120) % (GAME_WIDTH + 120) - 20;
      if (x < -20 || x > GAME_WIDTH + 20) continue;

      if (item.type === 'pebble') {
        ctx.fillStyle = item.shade > 0.5 ? '#8d7b68' : '#6d5d4b';
        ctx.beginPath();
        ctx.ellipse(x, gy + 28 + item.r, item.r, item.r * 0.7, 0.2, 0, Math.PI * 2);
        ctx.fill();
        continue;
      }

      const green = item.shade > 0.5 ? '#558b2f' : '#689f38';
      const darkGreen = item.shade > 0.5 ? '#33691e' : '#43a047';
      ctx.strokeStyle = item.type === 'tuft' ? darkGreen : green;
      ctx.lineWidth = item.w;
      ctx.lineCap = 'round';

      if (item.type === 'tuft') {
        for (let i = -1; i <= 1; i++) {
          ctx.beginPath();
          ctx.moveTo(x + i * 3, gy + 4);
          ctx.quadraticCurveTo(x + i * 5, gy - item.h * 0.5, x + i * 2, gy - item.h);
          ctx.stroke();
        }
      } else {
        ctx.beginPath();
        ctx.moveTo(x, gy + 3);
        ctx.quadraticCurveTo(x + 2, gy - item.h * 0.45, x - 1, gy - item.h);
        ctx.stroke();
      }
    }

    ctx.fillStyle = 'rgba(129,199,132,0.55)';
    ctx.fillRect(0, gy, GAME_WIDTH, 3);
  }

  function drawBird() {
    ctx.save();
    ctx.translate(bird.x, bird.y);
    ctx.rotate(bird.rotation);

    const s = BIRD_SIZE / 2;
    const wingY = Math.sin(wingPhase) * 4;

    ctx.fillStyle = '#f1c40f';
    ctx.beginPath();
    ctx.ellipse(0, 0, s, s * 0.85, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#e67e22';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.fillStyle = '#f39c12';
    ctx.beginPath();
    ctx.ellipse(-2, wingY, s * 0.55, s * 0.35, -0.3, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.arc(s * 0.35, -s * 0.15, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#2c3e50';
    ctx.beginPath();
    ctx.arc(s * 0.42, -s * 0.12, s * 0.1, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#e74c3c';
    ctx.beginPath();
    ctx.moveTo(s * 0.7, 0);
    ctx.lineTo(s * 1.1, s * 0.08);
    ctx.lineTo(s * 0.7, s * 0.18);
    ctx.closePath();
    ctx.fill();

    ctx.restore();
  }

  function render() {
    drawBackground();
    for (const pipe of pipes) drawPipe(pipe.x, pipe.topHeight);
    drawGround();
    drawBird();
  }

  // ── Game flow ────────────────────────────────────────
  function resizeCanvas() {
    const container = document.getElementById('game-container');
    const maxW = container.clientWidth;
    const maxH = container.clientHeight;
    const scale = Math.min(maxW / GAME_WIDTH, maxH / GAME_HEIGHT, 1.5);
    canvas.width = GAME_WIDTH;
    canvas.height = GAME_HEIGHT;
    canvas.style.width = `${GAME_WIDTH * scale}px`;
    canvas.style.height = `${GAME_HEIGHT * scale}px`;
  }

  function resetGame() {
    bird = createBird();
    pipes = [];
    pipeTimer = PIPE_SPAWN_INTERVAL * 0.5;
    score = 0;
    groundOffset = 0;
    wingPhase = 0;
    flapCooldown = 0;
    currentScoreEl.textContent = '0';
  }

  function startGame() {
    ensureAudio();
    resetGame();
    state = STATES.PLAYING;
    overlay.classList.remove('visible');
    startScreen.classList.add('hidden');
    gameoverScreen.classList.add('hidden');
    hud.classList.remove('hidden');
    lastTime = performance.now();
    if (animFrameId) cancelAnimationFrame(animFrameId);
    animFrameId = requestAnimationFrame(gameLoop);
  }

  function endGame() {
    state = STATES.GAMEOVER;
    playHitSound();

    const isNewRecord = score > highScore;
    if (isNewRecord) {
      highScore = score;
      saveHighScore(highScore);
    }

    finalScoreEl.textContent = score;
    finalHighScoreEl.textContent = highScore;
    menuHighScoreEl.textContent = highScore;
    newRecordEl.classList.toggle('hidden', !isNewRecord);

    hud.classList.add('hidden');
    overlay.classList.add('visible');
    startScreen.classList.add('hidden');
    gameoverScreen.classList.remove('hidden');
  }

  function showMenu() {
    state = STATES.MENU;
    overlay.classList.add('visible');
    startScreen.classList.remove('hidden');
    gameoverScreen.classList.add('hidden');
    hud.classList.add('hidden');
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    bird = createBird();
    render();
  }

  function gameLoop(timestamp) {
    if (state !== STATES.PLAYING) return;

    const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
    lastTime = timestamp;

    updateBird(dt);
    updatePipes(dt);
    checkScore();

    if (checkCollision()) {
      endGame();
      return;
    }

    render();
    animFrameId = requestAnimationFrame(gameLoop);
  }

  // ── Input ────────────────────────────────────────────
  function handleFlap(e) {
    if (e.type === 'keydown' && e.code !== 'Space') return;
    e.preventDefault();

    if (state === STATES.PLAYING) {
      flap();
    }
  }

  function initInput() {
    startBtn.addEventListener('click', (e) => { e.stopPropagation(); startGame(); });
    restartBtn.addEventListener('click', (e) => { e.stopPropagation(); startGame(); });

    // pointerdown: iOS Safari + Android tek olay (click gecikmesi yok)
    canvas.addEventListener('pointerdown', handleFlap);
    document.addEventListener('keydown', handleFlap);

    window.addEventListener('resize', resizeCanvas);
    window.addEventListener('orientationchange', () => setTimeout(resizeCanvas, 100));
  }

  // ── Init ─────────────────────────────────────────────
  function init() {
    resizeCanvas();
    initGroundDecor();
    initInput();
    bird = createBird();
    render();
  }

  init();
})();
