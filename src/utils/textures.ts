import * as THREE from 'three';

export function createCarbonFiberTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#0f1116';
  ctx.fillRect(0, 0, size, size);

  // Fine 2x2 diagonal twill carbon weave
  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const diag = ((x / step + y / step) % 4 + 4) % 4;
      const bright = diag < 2;
      ctx.fillStyle = bright ? '#20242d' : '#11141a';
      ctx.fillRect(x, y, step, step);
      ctx.fillStyle = bright ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.28)';
      ctx.fillRect(x, y, step / 2, step - 1);
      ctx.fillStyle = 'rgba(0,0,0,0.18)';
      ctx.fillRect(x, y + step - 1, step, 1);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCarbonBumpTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#707070';
  ctx.fillRect(0, 0, size, size);

  const step = 8;
  for (let y = 0; y < size; y += step) {
    for (let x = 0; x < size; x += step) {
      const diag = ((x / step + y / step) % 4 + 4) % 4;
      ctx.fillStyle = diag < 2 ? '#b8b8b8' : '#585858';
      ctx.fillRect(x + 1, y + 1, step - 2, step - 2);
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(14, 14);
  tex.anisotropy = 8;
  return tex;
}

/**
 * Generates seamless vulcanized matte rubber micro-grain roughness/bump maps
 * with zero stripes, rings, or artificial patterns.
 */
export function createCleanTireTextures(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  rCtx.fillStyle = '#cfcfcf';
  rCtx.fillRect(0, 0, size, size);
  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  for (let i = 0; i < 6500; i++) {
    const x = (Math.random() * size) | 0;
    const y = (Math.random() * size) | 0;
    const rv = 188 + ((Math.random() * 44) | 0);
    const bv = 116 + ((Math.random() * 24) | 0);
    rCtx.fillStyle = `rgb(${rv},${rv},${rv})`;
    rCtx.fillRect(x, y, 2, 2);
    bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
    bCtx.fillRect(x, y, 2, 2);
  }

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = THREE.RepeatWrapping;
  roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(4, 4);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = THREE.RepeatWrapping;
  bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(4, 4);

  return { roughnessMap, bumpMap };
}

export interface AsphaltPBRTextures {
  map: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
  roughnessMap: THREE.CanvasTexture;
}

export function createAsphaltPBRTextures(wet = false): AsphaltPBRTextures {
  const size = 512;

  const albedoCanvas = document.createElement('canvas');
  albedoCanvas.width = size;
  albedoCanvas.height = size;
  const aCtx = albedoCanvas.getContext('2d')!;

  const bumpCanvas = document.createElement('canvas');
  bumpCanvas.width = size;
  bumpCanvas.height = size;
  const bCtx = bumpCanvas.getContext('2d')!;

  const roughCanvas = document.createElement('canvas');
  roughCanvas.width = size;
  roughCanvas.height = size;
  const rCtx = roughCanvas.getContext('2d')!;

  // Base tarmac coat
  aCtx.fillStyle = wet ? '#1c2028' : '#2e333c';
  aCtx.fillRect(0, 0, size, size);

  bCtx.fillStyle = '#808080';
  bCtx.fillRect(0, 0, size, size);

  rCtx.fillStyle = wet ? '#686868' : '#e6e6e6';
  rCtx.fillRect(0, 0, size, size);

  // Subtle weathered tonal blotches (real roads aren't uniform!)
  for (let i = 0; i < 65; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const rad = 18 + Math.random() * 55;
    const dark = Math.random() > 0.45;
    const g = aCtx.createRadialGradient(x, y, 2, x, y, rad);
    g.addColorStop(0, dark ? 'rgba(12,14,18,0.16)' : 'rgba(120,126,136,0.10)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = g;
    aCtx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }

  // Coarse crushed-stone aggregate pebbles (drives both visible roughness & bump relief)
  for (let i = 0; i < 42000; i++) {
    const x = (Math.random() * size) | 0;
    const y = (Math.random() * size) | 0;
    const w = Math.random() > 0.72 ? 3 : 2;
    const h = Math.random() > 0.72 ? 3 : 2;
    const rnd = Math.random();

    // Mix of dark basalt chips, mid-grey tarmac, and bright mineral quartz flecks
    let shade: number;
    let bumpVal: number;
    let roughVal: number;
    if (rnd < 0.35) {
      shade = 18 + ((Math.random() * 20) | 0);
      bumpVal = 40 + ((Math.random() * 50) | 0);
      roughVal = 235;
    } else if (rnd < 0.85) {
      shade = 44 + ((Math.random() * 28) | 0);
      bumpVal = 115 + ((Math.random() * 65) | 0);
      roughVal = 215;
    } else {
      // Mineral aggregate fleck
      shade = 82 + ((Math.random() * 38) | 0);
      bumpVal = 195 + ((Math.random() * 60) | 0);
      roughVal = 175;
    }

    if (wet) shade = Math.floor(shade * 0.72);
    aCtx.fillStyle = `rgb(${shade},${shade + 1},${shade + 3})`;
    aCtx.fillRect(x, y, w, h);

    bCtx.fillStyle = `rgb(${bumpVal},${bumpVal},${bumpVal})`;
    bCtx.fillRect(x, y, w, h);

    rCtx.fillStyle = `rgb(${roughVal},${roughVal},${roughVal})`;
    rCtx.fillRect(x, y, w, h);
  }

  // Realistic tar-sealed cracks & pavement joints
  aCtx.strokeStyle = 'rgba(12, 14, 17, 0.55)';
  bCtx.strokeStyle = 'rgba(18, 18, 18, 0.85)';
  rCtx.strokeStyle = 'rgba(120, 120, 120, 0.9)'; // smoother tar line
  for (let c = 0; c < 7; c++) {
    let cx = Math.random() * size;
    let cy = Math.random() * size;
    const lw = 1.2 + Math.random() * 1.4;
    aCtx.lineWidth = lw;
    bCtx.lineWidth = lw + 0.5;
    rCtx.lineWidth = lw + 1;

    aCtx.beginPath();
    bCtx.beginPath();
    rCtx.beginPath();
    aCtx.moveTo(cx, cy);
    bCtx.moveTo(cx, cy);
    rCtx.moveTo(cx, cy);
    for (let seg = 0; seg < 10; seg++) {
      cx += (Math.random() - 0.5) * 44;
      cy += (Math.random() - 0.5) * 44;
      aCtx.lineTo(cx, cy);
      bCtx.lineTo(cx, cy);
      rCtx.lineTo(cx, cy);
    }
    aCtx.stroke();
    bCtx.stroke();
    rCtx.stroke();
  }

  // Subtle twin wheel-track rubbered grooves running down the racing lane
  for (const grooveX of [size * 0.38, size * 0.62]) {
    const grad = aCtx.createLinearGradient(grooveX - 48, 0, grooveX + 48, 0);
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(0.5, 'rgba(10,12,15,0.28)');
    grad.addColorStop(1, 'rgba(0,0,0,0)');
    aCtx.fillStyle = grad;
    aCtx.fillRect(grooveX - 48, 0, 96, size);

    const rGrad = rCtx.createLinearGradient(grooveX - 42, 0, grooveX + 42, 0);
    rGrad.addColorStop(0, 'rgba(0,0,0,0)');
    rGrad.addColorStop(0.5, 'rgba(145,145,145,0.45)');
    rGrad.addColorStop(1, 'rgba(0,0,0,0)');
    rCtx.fillStyle = rGrad;
    rCtx.fillRect(grooveX - 42, 0, 84, size);
  }

  const configureTex = (canvas: HTMLCanvasElement, isColor: boolean): THREE.CanvasTexture => {
    const tex = new THREE.CanvasTexture(canvas);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 340);
    tex.anisotropy = 16;
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  };

  return {
    map: configureTex(albedoCanvas, true),
    bumpMap: configureTex(bumpCanvas, false),
    roughnessMap: configureTex(roughCanvas, false),
  };
}

export function createAsphaltTexture(wet = false): THREE.CanvasTexture {
  return createAsphaltPBRTextures(wet).map;
}

export function createCurbTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 64;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#e10600';
  ctx.fillRect(0, 0, 64, 64);
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 64, 64, 64);

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 220);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCheckerTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const ctx = c.getContext('2d')!;
  const cols = 16;
  const rows = 4;
  const cw = c.width / cols;
  const ch = c.height / rows;
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      ctx.fillStyle = (r + col) % 2 === 0 ? '#ffffff' : '#111827';
      ctx.fillRect(col * cw, r * ch, cw, ch);
    }
  }
  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 4;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createAdBoardTexture(
  text: string,
  bg: string,
  fg: string,
  aspect = 4
): THREE.CanvasTexture {
  const h = 192;
  const w = Math.max(256, Math.min(2048, Math.round(h * aspect)));
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const pad = 10;
  ctx.strokeStyle = fg;
  ctx.lineWidth = 6;
  ctx.strokeRect(pad, pad, w - pad * 2, h - pad * 2);

  // Auto-fit font size so text always sits comfortably inside the frame with generous margins
  const maxTextWidth = w - pad * 2 - 64;
  let fontSize = 96;
  ctx.font = `900 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  while (fontSize > 24 && ctx.measureText(text).width > maxTextWidth) {
    fontSize -= 2;
    ctx.font = `900 ${fontSize}px "Segoe UI", system-ui, sans-serif`;
  }

  ctx.fillStyle = fg;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2 + 2);

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createNumberDecalTexture(num: string, color = '#ffffff'): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, 128, 128);
  ctx.fillStyle = color;
  ctx.font = 'italic 900 84px Segoe UI, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(num || '1', 64, 68);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createTurntableTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  // Radial brushed gunmetal / carbon deck
  const bg = ctx.createRadialGradient(cx, cy, 18, cx, cy, size * 0.5);
  bg.addColorStop(0, '#1e2430');
  bg.addColorStop(0.55, '#131720');
  bg.addColorStop(0.92, '#0d1017');
  bg.addColorStop(1, '#262d3a');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, size, size);

  // Subtle concentric lathe grooves
  for (let r = 28; r < size * 0.48; r += 8) {
    ctx.strokeStyle = r % 24 === 0 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.22)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.stroke();
  }

  // 12 machined radial deck seams + 72 outer degree ticks
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    const major = i % 6 === 0;
    const r0 = major ? size * 0.14 : size * 0.435;
    const r1 = size * 0.468;
    ctx.strokeStyle = major ? 'rgba(255,255,255,0.12)' : 'rgba(217,255,43,0.35)';
    ctx.lineWidth = major ? 1.5 : 1;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
    ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.stroke();
  }

  // Pit-box alignment centerline + tire stop markings
  ctx.strokeStyle = 'rgba(217, 255, 43, 0.55)';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, cy - 175);
  ctx.lineTo(cx, cy + 175);
  ctx.stroke();

  // Tire contact guide brackets
  ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
  ctx.lineWidth = 2.5;
  for (const [bx, by] of [[-58, -110], [58, -110], [-58, 110], [58, 110]]) {
    ctx.strokeRect(cx + bx - 16, cy + by - 28, 32, 56);
  }

  // Outer volt-lime precision bezel stripe
  ctx.strokeStyle = '#d9ff2b';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.478, 0, Math.PI * 2);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGarageFloorTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#151922';
  ctx.fillRect(0, 0, size, size);

  // Subtle epoxy garage floor tiles with micro-speckle
  const tile = 64;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const shade = 20 + (((x + y) / tile) % 2) * 3;
      ctx.fillStyle = `rgb(${shade}, ${shade + 4}, ${shade + 10})`;
      ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }

  for (let i = 0; i < 3200; i++) {
    const x = (Math.random() * size) | 0;
    const y = (Math.random() * size) | 0;
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.03)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(5, 5);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGarageWallScreenTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#070b12';
  ctx.fillRect(0, 0, w, h);

  // Top telemetry header bar
  ctx.fillStyle = '#d9ff2b';
  ctx.fillRect(14, 14, 110, 22);
  ctx.fillStyle = '#080a0d';
  ctx.font = 'bold 13px Consolas, monospace';
  ctx.fillText('APEX TELEMETRY', 20, 29);

  ctx.fillStyle = '#38bdf8';
  ctx.font = 'bold 12px Consolas, monospace';
  ctx.fillText('PIT BAY 01  ·  AERO MAP LIVE  ·  TYRE BLANKETS 90°C', 138, 29);

  // Telemetry waveform graphs
  ctx.strokeStyle = 'rgba(255,255,255,0.08)';
  for (let y = 60; y < 220; y += 26) {
    ctx.beginPath();
    ctx.moveTo(16, y);
    ctx.lineTo(310, y);
    ctx.stroke();
  }
  const plotWave = (color: string, baseY: number, amp: number, freq: number, phase: number) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let x = 16; x <= 310; x += 6) {
      const y = baseY - Math.sin(x * freq + phase) * amp - Math.cos(x * freq * 0.45) * (amp * 0.4);
      if (x === 16) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
  };
  plotWave('#4ade80', 110, 22, 0.045, 0.2);
  plotWave('#38bdf8', 160, 18, 0.032, 1.4);
  plotWave('#ef4444', 208, 12, 0.055, 2.1);

  // Right-side sector & aero bars
  const bars = [
    ['DF BAL', 0.84, '#d9ff2b'],
    ['ERS SOC', 0.96, '#38bdf8'],
    ['BRAKE', 0.72, '#f97316'],
    ['GRIP', 0.91, '#4ade80'],
  ] as const;
  bars.forEach(([label, val, col], idx) => {
    const y = 68 + idx * 40;
    ctx.fillStyle = '#94a3b8';
    ctx.font = 'bold 11px Consolas, monospace';
    ctx.fillText(label, 332, y);
    ctx.fillStyle = 'rgba(255,255,255,0.1)';
    ctx.fillRect(332, y + 8, 160, 10);
    ctx.fillStyle = col;
    ctx.fillRect(332, y + 8, 160 * val, 10);
  });

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGarageBannerTexture(title = 'APEX GP  //  PIT BAY 01'): THREE.CanvasTexture {
  const w = 1024;
  const h = 160;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0c1018';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#d9ff2b';
  ctx.fillRect(0, 0, w, 10);
  ctx.fillRect(0, h - 8, w, 8);

  // Slanted motorsport accent bars on left & right
  ctx.fillStyle = '#d9ff2b';
  ctx.beginPath();
  ctx.moveTo(36, 36);
  ctx.lineTo(68, 36);
  ctx.lineTo(50, 124);
  ctx.lineTo(18, 124);
  ctx.closePath();
  ctx.fill();

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'italic 900 58px "Segoe UI", system-ui, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(title, w / 2 + 12, h / 2 + 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}


export function createSoftPuffTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Layered soft organic cloud puffs (no hard square edges)
  const puffs = [
    { x: 64, y: 64, r: 58, a: 0.72 },
    { x: 48, y: 56, r: 36, a: 0.45 },
    { x: 78, y: 60, r: 34, a: 0.42 },
    { x: 60, y: 78, r: 34, a: 0.38 },
  ];
  for (const p of puffs) {
    const g = ctx.createRadialGradient(p.x, p.y, 2, p.x, p.y, p.r);
    g.addColorStop(0, `rgba(255,255,255,${p.a})`);
    g.addColorStop(0.45, `rgba(255,255,255,${p.a * 0.55})`);
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createRainStreakTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 32;
  c.height = 128;
  const ctx = c.getContext('2d')!;
  const g = ctx.createLinearGradient(16, 0, 16, 128);
  g.addColorStop(0, 'rgba(220,235,255,0)');
  g.addColorStop(0.3, 'rgba(220,235,255,0.65)');
  g.addColorStop(0.8, 'rgba(240,248,255,0.85)');
  g.addColorStop(1, 'rgba(220,235,255,0)');
  ctx.fillStyle = g;
  ctx.fillRect(14, 0, 4, 128);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGrassTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#337630';
  ctx.fillRect(0, 0, size, size);

  // Clean mowed F1 circuit turf stripes
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(130, 220, 95, 0.09)' : 'rgba(15, 52, 18, 0.09)';
    ctx.fillRect(i * (size / 8), 0, size / 8, size);
  }

  // Subtle lush green meadow patches (zero rocks)
  for (let i = 0; i < 90; i++) {
    const px = Math.random() * size;
    const py = Math.random() * size;
    const rad = 18 + Math.random() * 44;
    const g = ctx.createRadialGradient(px, py, 2, px, py, rad);
    const bright = Math.random() > 0.45;
    g.addColorStop(0, bright ? 'rgba(92, 172, 68, 0.14)' : 'rgba(28, 76, 30, 0.14)');
    g.addColorStop(1, 'rgba(51, 118, 48, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(px, py, rad, 0, Math.PI * 2);
    ctx.fill();
  }

  // Fine crisp grass blades
  for (let i = 0; i < 26000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const r = 38 + ((Math.random() * 34) | 0);
    const g = 98 + ((Math.random() * 64) | 0);
    const b = 34 + ((Math.random() * 26) | 0);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 2, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(68, 68);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createGravelTexture(): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#a48f70';
  ctx.fillRect(0, 0, size, size);

  // Raked F1 gravel trap grooves
  for (let x = 0; x < size; x += 10) {
    ctx.fillStyle = 'rgba(60,48,32,0.08)';
    ctx.fillRect(x, 0, 4, size);
  }

  // Fine pebbles & sand grain
  for (let i = 0; i < 24000; i++) {
    const x = Math.random() * size;
    const y = Math.random() * size;
    const shade = 128 + ((Math.random() * 64) | 0);
    ctx.fillStyle = `rgb(${shade},${Math.floor(shade * 0.88)},${Math.floor(shade * 0.7)})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(3, 180);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFiaBarrierTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Weathered concrete lower wall
  ctx.fillStyle = '#9aa1aa';
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete grain & tire scuff streaks
  for (let i = 0; i < 6500; i++) {
    const x = (Math.random() * w) | 0;
    const y = (Math.random() * h) | 0;
    const v = 128 + ((Math.random() * 44) | 0);
    ctx.fillStyle = `rgb(${v},${v},${v + 2})`;
    ctx.fillRect(x, y, 2, 2);
  }

  // Dark tire-scuff horizontal rub band near lower-mid height
  const scuff = ctx.createLinearGradient(0, 62, 0, 108);
  scuff.addColorStop(0, 'rgba(20,22,26,0)');
  scuff.addColorStop(0.5, 'rgba(20,22,26,0.34)');
  scuff.addColorStop(1, 'rgba(20,22,26,0)');
  ctx.fillStyle = scuff;
  ctx.fillRect(0, 62, w, 46);

  // Upper FIA Tecpro red-and-white safety band
  const bandH = 38;
  for (let i = 0; i < 4; i++) {
    ctx.fillStyle = i % 2 === 0 ? '#d91616' : '#f1f5f9';
    ctx.fillRect(i * (w / 4), 6, w / 4, bandH);
  }
  // Metallic horizontal guardrail groove lines
  ctx.fillStyle = 'rgba(0,0,0,0.28)';
  ctx.fillRect(0, 44, w, 4);
  ctx.fillRect(0, 118, w, 10);

  // Panel vertical seam lines
  ctx.strokeStyle = 'rgba(15,20,28,0.45)';
  ctx.lineWidth = 3;
  for (let x = 0; x <= w; x += w / 4) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.repeat.set(220, 1);
  tex.anisotropy = 16;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCatchFenceTexture(): THREE.CanvasTexture {
  const size = 128;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  // Fine galvanized wire-mesh grid
  ctx.strokeStyle = 'rgba(205, 215, 226, 0.55)';
  ctx.lineWidth = 2;
  const step = 16;
  for (let i = 0; i <= size; i += step) {
    ctx.beginPath();
    ctx.moveTo(i, 0);
    ctx.lineTo(i, size);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(0, i);
    ctx.lineTo(size, i);
    ctx.stroke();
  }

  // Horizontal steel tension cables
  ctx.strokeStyle = 'rgba(160, 174, 192, 0.85)';
  ctx.lineWidth = 3;
  for (const y of [24, 64, 104]) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(420, 2);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCloudPuffTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(size, size);
  const data = img.data;

  // Tileable-ish deterministic 2D value noise for organic billowing cloud edges
  const hash = (ix: number, iy: number): number => {
    const n = Math.sin(ix * 127.1 + iy * 311.7) * 43758.5453123;
    return n - Math.floor(n);
  };
  const noise = (x: number, y: number): number => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const ux = fx * fx * (3 - 2 * fx);
    const uy = fy * fy * (3 - 2 * fy);
    const a = hash(ix, iy);
    const b = hash(ix + 1, iy);
    const c1 = hash(ix, iy + 1);
    const d = hash(ix + 1, iy + 1);
    return a + (b - a) * ux + (c1 - a) * uy + (a - b - c1 + d) * ux * uy;
  };
  const fbm = (x: number, y: number): number => {
    let val = 0;
    let amp = 0.5;
    let freq = 1;
    for (let o = 0; o < 5; o++) {
      val += amp * noise(x * freq, y * freq);
      freq *= 2.05;
      amp *= 0.5;
    }
    return val;
  };

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const nx = (x / size) * 2 - 1;
      const ny = (y / size) * 2 - 1;
      const dist = Math.hypot(nx, ny);
      const radial = Math.max(0, 1 - dist);
      const n = fbm((x / size) * 4.5 + 3.1, (y / size) * 4.5 + 7.4);

      // Soft billowy alpha + subtle top-to-bottom internal self-shadowing
      const density = Math.max(0, Math.min(1, (radial * 1.18 + (n - 0.44) * 0.65) * 1.45 - 0.15));
      const alpha = Math.pow(density, 1.35) * Math.pow(radial, 0.55);

      const shade = Math.round(224 + 31 * (1 - (ny * 0.5 + 0.5)) * (0.65 + 0.35 * n));
      const idx = (y * size + x) * 4;
      data[idx] = shade;
      data[idx + 1] = Math.min(255, shade + 2);
      data[idx + 2] = Math.min(255, shade + 6);
      data[idx + 3] = Math.round(Math.max(0, Math.min(1, alpha)) * 255);
    }
  }

  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createCarContactShadowTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  // Soft underbody Venturi floor shadow
  const drawOval = (cx: number, cy: number, rx: number, ry: number, alpha: number) => {
    ctx.save();
    ctx.translate(cx, cy);
    ctx.scale(rx, ry);
    const g = ctx.createRadialGradient(0, 0, 0.15, 0, 0, 1);
    g.addColorStop(0, `rgba(4, 6, 10, ${alpha})`);
    g.addColorStop(0.65, `rgba(4, 6, 10, ${alpha * 0.55})`);
    g.addColorStop(1, 'rgba(4, 6, 10, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 1, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  // Main chassis & sidepod ambient occlusion shadow
  drawOval(w * 0.5, h * 0.50, w * 0.34, h * 0.38, 0.72);
  // Front wing shadow (+Z = bottom in UV or top depending on rotation; symmetric front/rear)
  drawOval(w * 0.5, h * 0.14, w * 0.42, h * 0.10, 0.48);
  // Rear wing / diffuser shadow
  drawOval(w * 0.5, h * 0.87, w * 0.32, h * 0.09, 0.45);
  // 4 dark tire contact-patch shadows
  drawOval(w * 0.18, h * 0.25, w * 0.13, h * 0.08, 0.88);
  drawOval(w * 0.82, h * 0.25, w * 0.13, h * 0.08, 0.88);
  drawOval(w * 0.18, h * 0.78, w * 0.14, h * 0.09, 0.90);
  drawOval(w * 0.82, h * 0.78, w * 0.14, h * 0.09, 0.90);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createDesertSandTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#c8a97e';
  ctx.fillRect(0, 0, size, size);

  // Wind-blown sand ripples
  for (let y = 0; y < size; y += 6) {
    const shade = Math.sin(y * 0.22) * 10;
    ctx.fillStyle = shade > 0 ? `rgba(255,244,220,0.12)` : `rgba(120,88,48,0.12)`;
    ctx.fillRect(0, y, size, 3);
  }
  for (let i = 0; i < 6000; i++) {
    const x = (Math.random() * size) | 0;
    const y = (Math.random() * size) | 0;
    const r = 185 + ((Math.random() * 35) | 0);
    const g = 152 + ((Math.random() * 32) | 0);
    const b = 108 + ((Math.random() * 28) | 0);
    ctx.fillStyle = `rgb(${r},${g},${b})`;
    ctx.fillRect(x, y, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(45, 45);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createUrbanGroundTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#343a44';
  ctx.fillRect(0, 0, size, size);

  // Concrete urban plaza slabs
  const tile = 64;
  for (let y = 0; y < size; y += tile) {
    for (let x = 0; x < size; x += tile) {
      const s = 48 + (((x / tile + y / tile) & 1) * 6);
      ctx.fillStyle = `rgb(${s},${s + 4},${s + 9})`;
      ctx.fillRect(x + 1, y + 1, tile - 2, tile - 2);
    }
  }
  for (let i = 0; i < 3500; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.035)' : 'rgba(0,0,0,0.08)';
    ctx.fillRect((Math.random() * size) | 0, (Math.random() * size) | 0, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(40, 40);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createSkyscraperFacadeTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#18202c';
  ctx.fillRect(0, 0, w, h);

  // Architectural glass curtain wall with lit office/apartment windows
  for (let y = 8; y < h - 8; y += 14) {
    for (let x = 6; x < w - 6; x += 14) {
      const rnd = Math.random();
      if (rnd < 0.28) {
        ctx.fillStyle = '#dbeafe';
      } else if (rnd < 0.48) {
        ctx.fillStyle = '#fef3c7';
      } else if (rnd < 0.72) {
        ctx.fillStyle = '#334155';
      } else {
        ctx.fillStyle = '#1e293b';
      }
      ctx.fillRect(x, y, 10, 9);
    }
  }
  // Horizontal floor spandrels
  ctx.fillStyle = 'rgba(10, 14, 22, 0.7)';
  for (let y = 0; y < h; y += 14) {
    ctx.fillRect(0, y, w, 3);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createPitBuildingFacadeTexture(): THREE.CanvasTexture {
  const w = 256;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Weathered dark architectural concrete cladding
  ctx.fillStyle = '#1f2633';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#131822';
  ctx.fillRect(0, 0, w, 16);

  // Upper VIP paddock club glass windows
  for (let x = 14; x < w - 14; x += 38) {
    const g = ctx.createLinearGradient(x, 22, x, 54);
    g.addColorStop(0, '#475569');
    g.addColorStop(0.5, '#1e293b');
    g.addColorStop(1, '#0f172a');
    ctx.fillStyle = g;
    ctx.fillRect(x, 22, 32, 32);
    ctx.strokeStyle = '#64748b';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(x, 22, 32, 32);
  }

  // Lower pit garage roller shutter bay
  ctx.fillStyle = '#0c1017';
  ctx.fillRect(36, 66, w - 72, 62);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 2;
  ctx.strokeRect(36, 66, w - 72, 62);
  for (let y = 74; y < 126; y += 7) {
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(38, y, w - 76, 2);
  }

  // Glowing overhead garage strip light
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(46, 68, w - 92, 4);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createConcreteWallTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;

  const g = ctx.createLinearGradient(0, 0, 0, size);
  g.addColorStop(0, '#4b5563');
  g.addColorStop(0.75, '#374151');
  g.addColorStop(1, '#1f2937');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);

  // Concrete formwork seams & weathering noise
  ctx.strokeStyle = 'rgba(15, 23, 42, 0.35)';
  ctx.lineWidth = 2;
  for (let x = 0; x < size; x += 64) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, size);
    ctx.stroke();
  }
  for (let y = 0; y < size; y += 64) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.lineTo(size, y);
    ctx.stroke();
  }
  for (let i = 0; i < 4000; i++) {
    ctx.fillStyle = Math.random() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.07)';
    ctx.fillRect((Math.random() * size) | 0, (Math.random() * size) | 0, 2, 2);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(6, 2);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createFiaRunoffTexture(): THREE.CanvasTexture {
  const w = 128;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Dark tarmac apron with high-grip painted motorsport runoff chevrons
  ctx.fillStyle = '#252a33';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = 'rgba(29, 78, 216, 0.52)';
  for (let y = 0; y < h; y += 32) {
    ctx.fillRect(0, y, w * 0.45, 16);
  }
  ctx.fillStyle = 'rgba(220, 38, 38, 0.50)';
  for (let y = 16; y < h; y += 32) {
    ctx.fillRect(w * 0.55, y, w * 0.45, 16);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(1, 140);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export function createWheelBlurTexture(): THREE.CanvasTexture {
  const size = 256;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  const cx = size / 2;
  const cy = size / 2;

  ctx.clearRect(0, 0, size, size);

  // Subtle concentric radial motion-blur sheen for high-speed spinning F1 wheels
  for (let i = 0; i < 40; i++) {
    const a0 = (i / 40) * Math.PI * 2;
    const a1 = a0 + 0.24;
    const bright = i % 2 === 0 ? 'rgba(226, 232, 240, 0.14)' : 'rgba(15, 23, 42, 0.22)';
    ctx.strokeStyle = bright;
    ctx.lineWidth = 22;
    ctx.beginPath();
    ctx.arc(cx, cy, size * 0.29, a0, a1);
    ctx.stroke();
  }

  const g = ctx.createRadialGradient(cx, cy, size * 0.08, cx, cy, size * 0.36);
  g.addColorStop(0, 'rgba(248, 250, 252, 0.22)');
  g.addColorStop(0.55, 'rgba(148, 163, 184, 0.18)');
  g.addColorStop(1, 'rgba(15, 23, 42, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(cx, cy, size * 0.36, 0, Math.PI * 2);
  ctx.fill();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/**
 * High-resolution transparent side-projection F1 sponsor decal sheet.
 * Mapped in car rest-pose space: u = (x + 2.75) / 4.80 (nose->tail), v = y / 0.98 (bottom->top).
 * Uses original motorsport brands, crests, and technical markings.
 */
export function createCarSideDecalTexture(teamName = 'APEX GP'): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const shortTeam = (teamName || 'APEX GP').toUpperCase().slice(0, 14);

  // Subtle panel-line / aero louver detailing on sidepod & engine cover
  ctx.strokeStyle = 'rgba(8, 12, 20, 0.42)';
  ctx.lineWidth = 2;
  for (let i = 0; i < 6; i++) {
    const gx = 540 + i * 16;
    ctx.beginPath();
    ctx.moveTo(gx, 168);
    ctx.lineTo(gx + 10, 198);
    ctx.stroke();
  }

  // 1. Nose side sponsors (u: 0.08..0.30, y: 0.18..0.46 -> canvas y: 276..420)
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.55)';
  ctx.shadowBlur = 4;
  ctx.font = 'italic 900 26px "Arial Black", Impact, sans-serif';
  ctx.fillText('VELOCE', 92, 366);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(92, 374, 108, 4);
  ctx.fillStyle = '#f8fafc';
  ctx.font = '800 18px "Segoe UI", Arial, sans-serif';
  ctx.fillText('QUANTUM', 218, 358);
  ctx.fillStyle = '#ef4444';
  ctx.fillRect(218, 364, 24, 5);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(245, 364, 52, 5);
  ctx.restore();

  // 2. Chassis flank / cockpit side: Iconic Gold/Yellow Team Shield Crest + CHRONO
  ctx.save();
  const sx = 382;
  const sy = 258;
  ctx.beginPath();
  ctx.moveTo(sx - 22, sy - 28);
  ctx.lineTo(sx + 22, sy - 28);
  ctx.lineTo(sx + 20, sy + 6);
  ctx.quadraticCurveTo(sx, sy + 30, sx, sy + 32);
  ctx.quadraticCurveTo(sx, sy + 30, sx - 20, sy + 6);
  ctx.closePath();
  const shieldGrad = ctx.createLinearGradient(sx, sy - 28, sx, sy + 32);
  shieldGrad.addColorStop(0, '#fde047');
  shieldGrad.addColorStop(1, '#eab308');
  ctx.fillStyle = shieldGrad;
  ctx.fill();
  ctx.lineWidth = 2.5;
  ctx.strokeStyle = '#111827';
  ctx.stroke();
  // Tricolor top bar inside shield
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(sx - 18, sy - 25, 12, 5);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(sx - 6, sy - 25, 12, 5);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(sx + 6, sy - 25, 12, 5);
  // Stylized apex chevron inside shield
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(sx, sy - 14);
  ctx.lineTo(sx + 13, sy + 14);
  ctx.lineTo(sx + 6, sy + 14);
  ctx.lineTo(sx, sy + 1);
  ctx.lineTo(sx - 6, sy + 14);
  ctx.lineTo(sx - 13, sy + 14);
  ctx.closePath();
  ctx.fill();

  // Halo / cockpit upper sponsor
  ctx.fillStyle = '#ffffff';
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 3;
  ctx.font = '900 20px "Segoe UI", Arial, sans-serif';
  ctx.fillText('CHRONO', 432, 186);
  ctx.font = '700 13px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#e2e8f0';
  ctx.fillText('PRECISION LABS', 432, 202);
  ctx.restore();

  // 3. Main Sidepod Branding (u: 0.48..0.80, y: 0.22..0.58 -> canvas y: 215..400)
  ctx.save();
  // Gold sunburst / energy partner emblem
  const ex = 556;
  const ey = 304;
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(ex, ey, 30, Math.PI, 0, false);
  ctx.lineTo(ex + 22, ey + 24);
  ctx.lineTo(ex - 22, ey + 24);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 2.5;
  for (let r = -2; r <= 2; r++) {
    ctx.beginPath();
    ctx.moveTo(ex, ey + 22);
    ctx.lineTo(ex + r * 11, ey - 24);
    ctx.stroke();
  }

  // Primary bold italic sidepod script / team wordmark
  ctx.shadowColor = 'rgba(0,0,0,0.65)';
  ctx.shadowBlur = 6;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 44px "Arial Black", Impact, sans-serif';
  ctx.fillText(shortTeam, 608, 314);
  ctx.fillStyle = '#facc15';
  ctx.fillRect(608, 324, Math.min(250, shortTeam.length * 24), 5);

  // Lower sidepod / bargeboard sponsor box
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
  ctx.fillRect(468, 368, 138, 32);
  ctx.fillStyle = '#ffffff';
  ctx.font = '800 20px "Segoe UI", Arial, sans-serif';
  ctx.fillText('TURBO-X', 482, 391);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 800 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('AEROFLOW', 628, 378);
  ctx.restore();

  // 4. Engine Cover / Shark Fin (u: 0.66..0.93, y: 0.60..0.94 -> canvas y: 32..204)
  ctx.save();
  // Diagonal motorsport tricolor stripe across shark fin
  ctx.beginPath();
  ctx.moveTo(742, 68);
  ctx.lineTo(894, 48);
  ctx.lineTo(894, 62);
  ctx.lineTo(742, 82);
  ctx.closePath();
  ctx.fillStyle = '#16a34a';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(742, 82);
  ctx.lineTo(894, 62);
  ctx.lineTo(894, 76);
  ctx.lineTo(742, 96);
  ctx.closePath();
  ctx.fillStyle = '#ffffff';
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(742, 96);
  ctx.lineTo(894, 76);
  ctx.lineTo(894, 90);
  ctx.lineTo(742, 110);
  ctx.closePath();
  ctx.fillStyle = '#dc2626';
  ctx.fill();

  // Crisp engine-cover partner wordmark
  ctx.shadowColor = 'rgba(0,0,0,0.6)';
  ctx.shadowBlur = 4;
  ctx.fillStyle = '#ffffff';
  ctx.font = 'italic 900 32px "Arial Black", Impact, sans-serif';
  ctx.fillText('VORTEX', 692, 168);
  ctx.font = '700 15px "Segoe UI", Arial, sans-serif';
  ctx.fillStyle = '#f8fafc';
  ctx.fillText('HYBRID POWER', 696, 188);
  ctx.restore();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * High-resolution transparent top-projection F1 sponsor decal sheet.
 * Mapped in car rest-pose space: u = (x + 2.75) / 4.80 (nose->tail), v = (z + 0.85) / 1.70 (left->right).
 */
export function createCarTopDecalTexture(teamName = 'APEX GP'): THREE.CanvasTexture {
  const w = 1024;
  const h = 512;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const cy = h * 0.5;
  const shortTeam = (teamName || 'APEX GP').toUpperCase().slice(0, 12);

  // 1. Nose cone top stack (u: 0.04..0.38, centered around y=cy)
  ctx.save();
  // Gold energy emblem near nose tip
  const nx = 112;
  ctx.fillStyle = '#facc15';
  ctx.strokeStyle = '#dc2626';
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.arc(nx, cy, 20, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#0f172a';
  ctx.beginPath();
  ctx.moveTo(nx - 8, cy);
  ctx.lineTo(nx + 9, cy - 9);
  ctx.lineTo(nx + 4, cy);
  ctx.lineTo(nx + 9, cy + 9);
  ctx.closePath();
  ctx.fill();

  // Nose stacked sponsors rotated vertically to read cleanly across the nose cone
  const noseBrands = [
    { x: 168, text: 'QUANTUM', color: '#ffffff', size: 17 },
    { x: 214, text: 'VELOCE', color: '#facc15', size: 19 },
    { x: 262, text: 'CHRONO', color: '#ffffff', size: 17 },
    { x: 318, text: shortTeam, color: '#ffffff', size: 20 },
  ];
  for (const b of noseBrands) {
    ctx.save();
    ctx.translate(b.x, cy);
    ctx.rotate(-Math.PI / 2);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.shadowColor = 'rgba(0,0,0,0.6)';
    ctx.shadowBlur = 3;
    ctx.fillStyle = b.color;
    ctx.font = `900 ${b.size}px "Segoe UI", Arial, sans-serif`;
    ctx.fillText(b.text, 0, 0);
    ctx.restore();
  }
  ctx.restore();

  // 2. Sidepod top-deck cooling louvers & partner marks (both left & right)
  for (const dir of [-1, 1]) {
    const sy = cy + dir * 138;
    ctx.save();
    ctx.fillStyle = 'rgba(10, 14, 22, 0.52)';
    for (let i = 0; i < 7; i++) {
      ctx.fillRect(545 + i * 18, sy - 16, 8, 32);
    }
    ctx.fillStyle = '#ffffff';
    ctx.shadowColor = 'rgba(0,0,0,0.55)';
    ctx.shadowBlur = 3;
    ctx.font = 'italic 900 22px "Arial Black", Impact, sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('SOLARIS', 620, sy + (dir > 0 ? 42 : -26));
    ctx.restore();
  }

  // 3. Engine cover spine tricolor stripe
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(720, cy - 12, 200, 7);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(720, cy - 4, 200, 8);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(720, cy + 5, 200, 7);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  return tex;
}

/**
 * Seamless automotive metallic micro-flake roughness & bump texture pair.
 * Breaks up flat CGI/plastic specular highlights into realistic multi-coat F1 paint.
 */
export function createAutoPaintMicroTexture(): {
  roughnessMap: THREE.CanvasTexture;
  bumpMap: THREE.CanvasTexture;
} {
  const size = 256;
  const rCanvas = document.createElement('canvas');
  rCanvas.width = size;
  rCanvas.height = size;
  const rCtx = rCanvas.getContext('2d')!;

  const bCanvas = document.createElement('canvas');
  bCanvas.width = size;
  bCanvas.height = size;
  const bCtx = bCanvas.getContext('2d')!;

  const rImg = rCtx.createImageData(size, size);
  const bImg = bCtx.createImageData(size, size);

  let seed = 133791;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 4294967296;
  };

  for (let i = 0; i < size * size; i++) {
    const idx = i * 4;
    const flake = rand();
    // Subtle metallic flake variation (roughness centered around ~215-248)
    const rVal = Math.floor(210 + flake * 44);
    rImg.data[idx] = rVal;
    rImg.data[idx + 1] = rVal;
    rImg.data[idx + 2] = rVal;
    rImg.data[idx + 3] = 255;

    // Very fine orange-peel / flake micro-bump
    const bVal = Math.floor(116 + flake * 24);
    bImg.data[idx] = bVal;
    bImg.data[idx + 1] = bVal;
    bImg.data[idx + 2] = bVal;
    bImg.data[idx + 3] = 255;
  }

  rCtx.putImageData(rImg, 0, 0);
  bCtx.putImageData(bImg, 0, 0);

  const roughnessMap = new THREE.CanvasTexture(rCanvas);
  roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;
  roughnessMap.repeat.set(14, 14);

  const bumpMap = new THREE.CanvasTexture(bCanvas);
  bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;
  bumpMap.repeat.set(14, 14);

  return { roughnessMap, bumpMap };
}

/**
 * High-contrast sponsor wordmark texture for rear-wing flap & endplates.
 */
export function createWingBrandTexture(text = 'APEX GP'): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, w, h);

  const label = (text || 'APEX GP').toUpperCase().trim().slice(0, 18);
  const maxTextW = w - 96;
  let fontSize = 54;
  ctx.font = `italic 900 ${fontSize}px "Arial Black", Impact, sans-serif`;
  while (fontSize > 22 && ctx.measureText(label).width > maxTextW) {
    fontSize -= 2;
    ctx.font = `italic 900 ${fontSize}px "Arial Black", Impact, sans-serif`;
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.miterLimit = 2;
  ctx.strokeStyle = 'rgba(10, 14, 22, 0.85)';
  ctx.lineWidth = 7;
  ctx.strokeText(label, w * 0.5, h * 0.52, maxTextW);
  ctx.fillStyle = '#ffffff';
  ctx.fillText(label, w * 0.5, h * 0.52, maxTextW);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Curved F1 tire sidewall branding decal (transparent background).
 * Renders crisp yellow/gold car brand lettering along the top and bottom sidewall arcs,
 * matching real F1 slick tire sidewall typography without noisy patterns.
 */
export function createWheelBrandTexture(brandName = 'APEX GP'): THREE.CanvasTexture {
  const size = 512;
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, size, size);

  const cx = size * 0.5;
  const cy = size * 0.5;
  const textRadius = size * 0.405;
  const label = (brandName || 'APEX GP').toUpperCase().slice(0, 12);

  const drawArcText = (text: string, centerAngle: number, flipBottom: boolean) => {
    ctx.save();
    ctx.font = 'italic 900 32px "Arial Black", Impact, sans-serif';
    ctx.fillStyle = '#facc15';
    ctx.strokeStyle = 'rgba(10, 14, 22, 0.75)';
    ctx.lineWidth = 3;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    const charStep = 0.135;
    const totalSpan = (text.length - 1) * charStep;
    for (let i = 0; i < text.length; i++) {
      const offset = -totalSpan * 0.5 + i * charStep;
      const angle = flipBottom ? centerAngle - offset : centerAngle + offset;
      const x = cx + Math.cos(angle) * textRadius;
      const y = cy + Math.sin(angle) * textRadius;
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate(angle + (flipBottom ? -Math.PI / 2 : Math.PI / 2));
      ctx.strokeText(text[i], 0, 0);
      ctx.fillText(text[i], 0, 0);
      ctx.restore();
    }
    ctx.restore();
  };

  // Top & bottom curved car brand lettering on tire sidewall
  drawArcText(label, -Math.PI / 2, false);
  drawArcText(label, Math.PI / 2, true);

  // Clean subtle F1 sidewall arc brackets flanking the brand marks
  ctx.strokeStyle = '#facc15';
  ctx.lineWidth = 6;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.arc(cx, cy, textRadius, -0.34, 0.34);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy, textRadius, Math.PI - 0.34, Math.PI + 0.34);
  ctx.stroke();

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Painted concrete pit-bay floor marking for trackside Repair Stops.
 */
export function createRepairBayFloorTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 256;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  // Dark brushed concrete pit apron
  ctx.fillStyle = '#1f2530';
  ctx.fillRect(0, 0, w, h);

  // Subtle concrete expansion seams
  ctx.strokeStyle = 'rgba(255,255,255,0.06)';
  ctx.lineWidth = 2;
  for (let x = 128; x < w; x += 128) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x, h);
    ctx.stroke();
  }

  // Hazard yellow & green pit-box frame
  ctx.strokeStyle = '#22c55e';
  ctx.lineWidth = 10;
  ctx.strokeRect(20, 22, w - 40, h - 44);

  ctx.strokeStyle = '#facc15';
  ctx.setLineDash([22, 16]);
  ctx.lineWidth = 6;
  ctx.strokeRect(38, 40, w - 76, h - 80);
  ctx.setLineDash([]);

  // Center car alignment box + stop arrow
  ctx.fillStyle = '#facc15';
  ctx.font = '900 44px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPAIR PIT', w * 0.5, h * 0.44);

  ctx.fillStyle = '#4ade80';
  ctx.font = '800 22px "Segoe UI", Arial, sans-serif';
  ctx.fillText('AUTO REPAIR  •  3 SEC', w * 0.5, h * 0.68);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Overhead high-visibility illuminated gantry sign for trackside Repair Stops.
 */
export function createRepairBaySignTexture(): THREE.CanvasTexture {
  const w = 512;
  const h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#0c111b';
  ctx.fillRect(0, 0, w, h);

  ctx.fillStyle = '#22c55e';
  ctx.fillRect(0, 0, w, 12);
  ctx.fillRect(0, h - 12, w, 12);

  // Diagonal hazard corner stripes
  ctx.fillStyle = '#facc15';
  for (let i = 0; i < 4; i++) {
    ctx.fillRect(14 + i * 16, 26, 8, h - 52);
    ctx.fillRect(w - 22 - i * 16, 26, 8, h - 52);
  }

  ctx.fillStyle = '#f8fafc';
  ctx.font = '900 46px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('REPAIR STOP', w * 0.5, h * 0.52);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * High-contrast F1 braking distance marker board (150m / 100m / 50m).
 */
export function createBrakeMarkerTexture(meters: 150 | 100 | 50): THREE.CanvasTexture {
  const w = 256;
  const h = 192;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = '#f4f6f8';
  ctx.fillRect(0, 0, w, h);

  // Subtle weather grime specks
  for (let i = 0; i < 450; i++) {
    ctx.fillStyle = i % 2 === 0 ? 'rgba(15,23,42,0.04)' : 'rgba(120,113,108,0.04)';
    ctx.fillRect(Math.random() * w, Math.random() * h, 2, 2);
  }

  // Crisp motorsport frame border
  ctx.strokeStyle = '#0f172a';
  ctx.lineWidth = 10;
  ctx.strokeRect(8, 8, w - 16, h - 16);

  // Red corner accent bar at top
  ctx.fillStyle = meters === 50 ? '#dc2626' : meters === 100 ? '#ea580c' : '#0f172a';
  ctx.fillRect(13, 13, w - 26, 20);

  ctx.fillStyle = '#0b0f19';
  ctx.font = '900 104px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(String(meters), w * 0.5, h * 0.60);

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * Trackside barrier sponsor banner texture for straightaways.
 */
export function createSponsorBannerTexture(
  brand: string,
  sub: string,
  bg: string,
  accent: string,
  fg: string
): THREE.CanvasTexture {
  const w = 512;
  const h = 112;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d')!;

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  // Diagonal motorsport stripe accent
  ctx.fillStyle = accent;
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(54, 0);
  ctx.lineTo(28, h);
  ctx.lineTo(0, h);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(w - 28, 0);
  ctx.lineTo(w, 0);
  ctx.lineTo(w, h);
  ctx.lineTo(w - 54, h);
  ctx.closePath();
  ctx.fill();

  // Subtle horizontal seam & sheen
  ctx.fillStyle = 'rgba(255,255,255,0.06)';
  ctx.fillRect(0, 0, w, h * 0.36);

  ctx.fillStyle = fg;
  ctx.font = '900 44px "Arial Black", Impact, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(brand, w * 0.5, sub ? h * 0.43 : h * 0.52);

  if (sub) {
    ctx.fillStyle = accent;
    ctx.font = '700 18px "Segoe UI", Arial, sans-serif';
    ctx.fillText(sub, w * 0.5, h * 0.78);
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  return tex;
}

/**
 * 4x4 (16-frame) animated turbulent flame flipbook sprite sheet.
 * Produces organic curling flame tongues instead of soft round radial dots.
 */
export function createFireFlipbookTexture(): THREE.CanvasTexture {
  const cols = 4;
  const rows = 4;
  const cell = 128;
  const c = document.createElement('canvas');
  c.width = cols * cell;
  c.height = rows * cell;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  for (let frame = 0; frame < cols * rows; frame++) {
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    const ox = col * cell;
    const oy = row * cell;
    const cx = ox + cell * 0.5;
    const t = frame / (cols * rows);
    const sway = Math.sin(t * Math.PI * 2) * 14;

    // 10 fuller overlapping curling flame lobes centered radially so fire looks great from both chase AND top view
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + t * Math.PI * 1.5;
      const spread = i < 4 ? cell * 0.08 : cell * 0.16;
      const lx = cx + Math.cos(ang) * spread + sway * (i > 5 ? 0.35 : 0.15);
      const ly = oy + cell * 0.54 + Math.sin(ang) * spread * 0.85 - (i > 6 ? cell * 0.10 : 0);
      const rx = cell * (i < 4 ? 0.28 : 0.21 + Math.sin(i * 1.9 + frame) * 0.03);
      const ry = cell * (i < 4 ? 0.26 : 0.20 + Math.cos(i * 2.1 + frame) * 0.03);

      ctx.save();
      ctx.translate(lx, ly);
      ctx.scale(rx, ry);
      const grad = ctx.createRadialGradient(0, 0, 0.05, 0, 0, 1.0);
      if (i < 4) {
        grad.addColorStop(0.0, 'rgba(255, 250, 210, 0.85)');
        grad.addColorStop(0.45, 'rgba(255, 178, 52, 0.58)');
        grad.addColorStop(1.0, 'rgba(255, 72, 12, 0.0)');
      } else if (i < 7) {
        grad.addColorStop(0.0, 'rgba(255, 148, 34, 0.72)');
        grad.addColorStop(0.55, 'rgba(225, 62, 14, 0.40)');
        grad.addColorStop(1.0, 'rgba(130, 18, 0, 0.0)');
      } else {
        grad.addColorStop(0.0, 'rgba(245, 86, 18, 0.48)');
        grad.addColorStop(0.55, 'rgba(155, 24, 8, 0.22)');
        grad.addColorStop(1.0, 'rgba(55, 8, 4, 0.0)');
      }
      ctx.fillStyle = grad;
      ctx.beginPath();
      ctx.arc(0, 0, 1.0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  return tex;
}

/**
 * 4x4 (16-frame) animated billowing smoke flipbook sprite sheet.
 * Creates wispy layered smoke curls rather than flat circular puffs.
 */
export function createSmokeFlipbookTexture(): THREE.CanvasTexture {
  const cols = 4;
  const rows = 4;
  const cell = 128;
  const c = document.createElement('canvas');
  c.width = cols * cell;
  c.height = rows * cell;
  const ctx = c.getContext('2d')!;
  ctx.clearRect(0, 0, c.width, c.height);

  for (let frame = 0; frame < cols * rows; frame++) {
    const col = frame % cols;
    const row = Math.floor(frame / cols);
    const ox = col * cell;
    const oy = row * cell;
    const phase = (frame / (cols * rows)) * Math.PI * 2;

    // 10 asymmetric turbulent lobes per frame for realistic curling smoke silhouettes
    for (let i = 0; i < 10; i++) {
      const ang = (i / 10) * Math.PI * 2 + phase * 0.4;
      const dist = cell * (0.10 + 0.12 * (0.5 + 0.5 * Math.sin(phase + i * 1.7)));
      const px = ox + cell * 0.5 + Math.cos(ang) * dist;
      const py = oy + cell * 0.5 + Math.sin(ang) * dist;
      const rad = cell * (0.20 + 0.08 * (0.5 + 0.5 * Math.cos(phase * 2 + i * 2.3)));
      const lit = i % 3 === 0 ? 245 : i % 3 === 1 ? 215 : 185;
      const alpha = 0.28 + 0.10 * (1.0 - Math.abs(Math.sin(phase + i)));

      const g = ctx.createRadialGradient(px, py, rad * 0.08, px, py, rad);
      g.addColorStop(0.0, `rgba(${lit}, ${lit}, ${lit}, ${alpha})`);
      g.addColorStop(0.55, `rgba(${lit - 24}, ${lit - 24}, ${lit - 22}, ${alpha * 0.52})`);
      g.addColorStop(1.0, `rgba(${lit - 40}, ${lit - 40}, ${lit - 38}, 0.0)`);
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(px, py, rad, 0, Math.PI * 2);
      ctx.fill();
    }
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.flipY = false;
  return tex;
}
