// Mercusuar Babylon.js scene, Android copy of public/scene3d.js adapted
// for portrait phones: tighter world framing, fog range that never washes
// out, adaptive DPR tiers, thin-instance town lights, cached sea vertices.
// Mercusuar 3D scene, Babylon.js 9.40.0 (pinned, served locally by the
// Node server from node_modules, no CDN at runtime).
//
// Honesty contract, same as the 2D version it replaces: this module only
// renders game state. It never invents a signal. Before a live breathing
// signal arrives the sea is empty, the clock is stopped by the game rules,
// and the page overlay says the fog is waiting. Ambient water and starlight
// are environment, not gameplay, and no boat exists until the rules spawn
// one from a real signal.
//
// Performance budget for a mid range Android phone: render resolution is
// capped at 1.5x CSS pixels, water is one 64 by 40 vertex grid displaced on
// the CPU, particles stay under 500 total, there is one directional light,
// one hemispheric light, and one spotlight for the lamp. No shadow maps and
// no post processing. If the frame rate stays low, resolution steps down.

function fogDensity(fog) {
  // v3: capped much lower and paired with a dark fog colour. On Yusron's
  // phone at 87% kabut the old density plus light mist sheets washed the
  // whole scene pale and boats were unreadable. Mist is now conveyed by
  // dark translucent sheets + horizon fog; gameplay objects are fog-exempt.
  if (fog == null) return 0.005;
  return 0.0007 + fog * 0.0062; // max 0.0069 at 100% kabut
}

function boatX(progress) {
  return -9 + progress * 23; // progress 0 at the channel mouth, 1 at the reef
}

function waveAmplitude(sea) {
  return sea ? 0.12 + sea.height * 0.55 : 0.18;
}

const LAMP_ZONE_X = { min: boatX(0.55), max: boatX(0.92) };

const BEAM_VERTEX = `
attribute vec3 position;
attribute vec3 normal;
attribute vec2 uv;
uniform mat4 world;
uniform mat4 worldViewProjection;
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPositionW;
void main() {
  vUv = uv;
  vec4 wp = world * vec4(position, 1.0);
  vPositionW = wp.xyz;
  vNormalW = normalize(mat3(world) * normal);
  gl_Position = worldViewProjection * vec4(position, 1.0);
}`;

const BEAM_FRAGMENT = `
varying vec2 vUv;
varying vec3 vNormalW;
varying vec3 vPositionW;
uniform vec3 cameraPosition;
uniform float intensity;
void main() {
  vec3 viewDir = normalize(cameraPosition - vPositionW);
  float rim = abs(dot(normalize(vNormalW), viewDir));
  float along = pow(vUv.y, 1.5); // v=1 at lamp end of cone
  float bands = 0.82 + 0.18 * sin(vUv.y * 46.0);
  float core = pow(rim, 3.2) * 0.9;
  float alpha = along * (pow(rim, 1.4) * 0.75 + core) * bands * intensity;
  vec3 col = mix(vec3(1.0, 0.72, 0.34), vec3(1.0, 0.92, 0.68), rim);
  gl_FragColor = vec4(col, alpha);
}`;

function createScene(canvas, { reducedMotion = () => false } = {}) {
  const B = window.BABYLON;
  if (!B) throw new Error('Babylon.js did not load');

  const engine = new B.Engine(canvas, true,
    { powerPreference: 'high-performance', antialias: true }, true);
  const dpr = window.devicePixelRatio || 1;
  const DPR_CAPS = [1.5, 1.25, 1.0];
  let qualityTier = 0;
  function applyQuality() {
    engine.setHardwareScalingLevel(Math.max(1, dpr / DPR_CAPS[qualityTier]));
  }
  applyQuality();

  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.008, 0.03, 0.07, 1);
  // ACES filmic tone mapping: highlights roll off like a camera instead
  // of clipping to flat white; exposure tuned so the night stays readable.
  const ipc = scene.imageProcessingConfiguration;
  ipc.toneMappingEnabled = true;
  ipc.toneMappingType = B.ImageProcessingConfiguration.TONEMAPPING_ACES;
  ipc.exposure = 1.22;
  ipc.contrast = 1.12;
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogColor = new B.Color3(0.045, 0.09, 0.15); // dark blue-grey, never light
  scene.fogDensity = fogDensity(null);
  scene.ambientColor = new B.Color3(0.34, 0.42, 0.54);

  const camera = new B.ArcRotateCamera('camera', -Math.PI / 2 + 0.14, 1.22, 54,
    new B.Vector3(1.5, 4.2, 0), scene);
  camera.fov = 1.02;
  camera.lowerRadiusLimit = 24;
  camera.upperRadiusLimit = 96;
  camera.lowerBetaLimit = 0.7;
  camera.upperBetaLimit = 1.35;
  // No attachControl: v3 zoom is custom pinch + buttons + double-tap reset,
  // eased in update(). Orbit stays the gentle hands-free sway.
  let baseRadius = 64;
  let baseFov = 1.08;
  let zoomTarget = 1;   // <1 closer, >1 wider
  let zoomCurrent = 1;
  const pinchPointers = new Map();
  let pinchStartDist = 0;
  let pinchStartZoom = 1;
  canvas.addEventListener('pointerdown', (e) => {
    pinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointers.size === 2) {
      const pts = [...pinchPointers.values()];
      pinchStartDist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStartZoom = zoomTarget;
    }
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pinchPointers.has(e.pointerId)) return;
    pinchPointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pinchPointers.size === 2 && pinchStartDist > 10) {
      const pts = [...pinchPointers.values()];
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      // Fingers spread = zoom in = smaller radius factor.
      zoomTarget = Math.min(1.55, Math.max(0.42, pinchStartZoom * (pinchStartDist / dist)));
    }
  });
  const endPinch = (e) => { pinchPointers.delete(e.pointerId); };
  canvas.addEventListener('pointerup', endPinch);
  canvas.addEventListener('pointercancel', endPinch);

  const moonLight = new B.DirectionalLight('moon', new B.Vector3(-0.4, -1, -0.35), scene);
  moonLight.intensity = 1.75;
  moonLight.diffuse = new B.Color3(0.75, 0.85, 1);
  const hemi = new B.HemisphericLight('hemi', new B.Vector3(0, 1, 0), scene);
  hemi.intensity = 1.25;
  hemi.groundColor = new B.Color3(0.05, 0.12, 0.18);


  // ---- procedural canvas textures (no external assets, offline) ----
  function seeded(seed) {
    let a = seed >>> 0;
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  function canvasTex(name, w, h, draw) {
    const tex = new B.DynamicTexture(name, { width: w, height: h }, scene, true);
    const ctx = tex.getContext();
    draw(ctx, w, h);
    tex.update();
    tex.wrapU = B.Texture.WRAP_ADDRESSMODE;
    tex.wrapV = B.Texture.WRAP_ADDRESSMODE;
    tex.anisotropicFilteringLevel = 4;
    return tex;
  }
  function speckle(ctx, w, h, rnd, count, alpha, dark) {
    for (let i = 0; i < count; i += 1) {
      const g = dark ? 0 : 255;
      ctx.fillStyle = `rgba(${g},${g},${g},${(rnd() * alpha).toFixed(3)})`;
      ctx.fillRect(rnd() * w, rnd() * h, 1 + rnd() * 3, 1 + rnd() * 3);
    }
  }
  const glowTex = canvasTex('glowTex', 128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.25, 'rgba(255,240,200,0.55)');
    g.addColorStop(1, 'rgba(255,220,150,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  glowTex.hasAlpha = true;
  // Additive glow billboard. (SpriteManager takes an image URL, not a
  // DynamicTexture, so glows are planes with the procedural glow texture.)
  function glowPlane(name, size, r, g, b, alpha) {
    const mesh = B.MeshBuilder.CreatePlane(name, { size }, scene);
    const mat = new B.StandardMaterial(`${name}Mat`, scene);
    mat.emissiveTexture = glowTex;
    mat.opacityTexture = glowTex;
    mat.emissiveColor = new B.Color3(r, g, b);
    mat.diffuseColor = new B.Color3(0, 0, 0); // v3: default white diffuse + disableLighting = white slabs
    mat.disableLighting = true;
    mat.alphaMode = B.Engine.ALPHA_ADD;
    mat.disableDepthWrite = true;
    mat.alpha = alpha;
    mat.fogEnabled = false;
    mesh.material = mat;
    mesh.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
    mesh.isPickable = false;
    mesh.renderingGroupId = 2;
    return mesh;
  }

  // Gradient night sky dome with a warm horizon band over Semarang.
  const sky = B.MeshBuilder.CreateSphere('sky', { diameter: 340, segments: 24 }, scene);
  const skyMat = new B.ShaderMaterial('skyMat', scene, {
    vertexSource: `
      attribute vec3 position;
      uniform mat4 worldViewProjection;
      varying vec3 vPos;
      void main(){ vPos = position; gl_Position = worldViewProjection * vec4(position,1.0); }`,
    fragmentSource: `
      varying vec3 vPos;
      void main(){
        float h = clamp(normalize(vPos).y, -0.12, 1.0);
        vec3 horizon = vec3(0.16, 0.23, 0.34);
        vec3 mid = vec3(0.035, 0.09, 0.19);
        vec3 zenith = vec3(0.004, 0.012, 0.045);
        vec3 col = mix(horizon, mid, smoothstep(0.0, 0.22, h));
        col = mix(col, zenith, smoothstep(0.2, 0.75, h));
        float warm = pow(clamp(1.0 - abs(h - 0.015) * 9.0, 0.0, 1.0), 2.0);
        col += vec3(0.20, 0.11, 0.035) * warm;
        gl_FragColor = vec4(col, 1.0);
      }`,
  }, { attributes: ['position'], uniforms: ['worldViewProjection'] });
  skyMat.backFaceCulling = false;
  sky.material = skyMat;
  sky.isPickable = false;
  sky.infiniteDistance = true;

  // Stars, one points cloud, no per star meshes.
  const starCount = 320;
  const starPositions = new Float32Array(starCount * 3);
  for (let i = 0; i < starCount; i += 1) {
    const theta = Math.random() * Math.PI * 2;
    const y = 18 + Math.random() * 55;
    const r = 95 + Math.random() * 30;
    starPositions.set([Math.cos(theta) * r, y, Math.sin(theta) * r - 30], i * 3);
  }
  const stars = new B.PointsCloudSystem('stars', 2, scene);
  stars.addPoints(starCount, (particle, i) => {
    particle.position = new B.Vector3(
      starPositions[i * 3], starPositions[i * 3 + 1], starPositions[i * 3 + 2] + 60);
    particle.color = new B.Color4(0.9, 0.95, 1, 0.55 + Math.random() * 0.45);
  });
  stars.buildMeshAsync();

  const moonTex = canvasTex('moonTex', 256, 256, (ctx) => {
    const rnd = seeded(77);
    const g = ctx.createRadialGradient(108, 100, 20, 128, 128, 126);
    g.addColorStop(0, '#fdf8e7');
    g.addColorStop(0.75, '#e9e2c8');
    g.addColorStop(1, '#cbbf9d');
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.arc(128, 128, 126, 0, Math.PI * 2); ctx.fill();
    for (let i = 0; i < 46; i += 1) { // maria + craters
      const x = 30 + rnd() * 196; const y = 30 + rnd() * 196;
      const r = 4 + rnd() * 26;
      if (Math.hypot(x - 128, y - 128) + r > 124) continue;
      ctx.fillStyle = `rgba(150,142,112,${0.10 + rnd() * 0.22})`;
      ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = 'rgba(255,252,235,0.35)';
      ctx.beginPath(); ctx.arc(x, y, r, Math.PI * 1.05, Math.PI * 1.65); ctx.stroke();
    }
  });
  moonTex.hasAlpha = true;
  const moon = B.MeshBuilder.CreatePlane('moon', { size: 9.5 }, scene);
  moon.position.set(25, 27, 72);
  moon.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
  const moonMat = new B.StandardMaterial('moonMat', scene);
  moonMat.emissiveTexture = moonTex;
  moonMat.opacityTexture = moonTex;
  moonMat.diffuseColor = new B.Color3(0, 0, 0);
  moonMat.disableLighting = true;
  moonMat.fogEnabled = false;
  moon.material = moonMat;
  moon.isPickable = false;
  const halo = glowPlane('moonHalo', 30, 0.55, 0.65, 0.95, 0.30);
  halo.position.set(25, 27, 70);

  // Sea. One displaced grid, bump from a procedural noise texture so the
  // moon glints move without a second render pass.
  const sea = B.MeshBuilder.CreateGround('sea',
    { width: 175, height: 115, subdivisionsX: 64, subdivisionsY: 40, updatable: true }, scene);
  const seaPositions = sea.getVerticesData(B.VertexBuffer.PositionKind);
  const seaBase = seaPositions.slice();
  const seaTex = canvasTex('seaTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(2468);
    ctx.fillStyle = '#0d3d5c'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 340; i += 1) {
      const x = rnd() * w; const y = rnd() * h; const r = 12 + rnd() * 52;
      const deep = rnd() > 0.5;
      ctx.fillStyle = deep
        ? `rgba(4,26,44,${0.10 + rnd() * 0.22})`
        : `rgba(38,110,150,${0.08 + rnd() * 0.18})`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.34, (rnd() - 0.5) * 0.5, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 500; i += 1) { // faint wave crest flecks
      ctx.fillStyle = `rgba(190,225,250,${0.04 + rnd() * 0.12})`;
      ctx.fillRect(rnd() * w, rnd() * h, 4 + rnd() * 14, 1.2);
    }
  });
  seaTex.uScale = 7;
  seaTex.vScale = 5;
  const seaMat = new B.PBRMaterial('seaMat', scene);
  seaMat.albedoTexture = seaTex;
  seaMat.albedoColor = new B.Color3(0.55, 0.78, 0.95);
  seaMat.metallic = 0.0;
  seaMat.roughness = 0.23; // wet mirror-ish night water, fresnel from PBR
  seaMat.emissiveColor = new B.Color3(0.004, 0.022, 0.04);
  const noise = new B.NoiseProceduralTexture('seaNoise', 256, scene);
  noise.octaves = 5;
  noise.persistence = 0.62;
  noise.animationSpeedFactor = 0.6;
  seaMat.bumpTexture = noise;
  seaMat.bumpTexture.uScale = 16;
  seaMat.bumpTexture.vScale = 10;
  seaMat.bumpTexture.level = 0.85;
  sea.material = seaMat;
  sea.isPickable = false;

  // Moon glitter path: additive sparkle strip on the water toward the moon.
  const glitterTex = canvasTex('glitterTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(1234);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 900; i += 1) {
      const x = w / 2 + (rnd() + rnd() - 1) * w * 0.46;
      const y = rnd() * h;
      const len = 2 + rnd() * 9 * (1 - Math.abs(x - w / 2) / (w / 2));
      ctx.fillStyle = `rgba(220,235,255,${0.05 + rnd() * 0.34})`;
      ctx.fillRect(x - len / 2, y, len, 1.4);
    }
    ctx.globalCompositeOperation = 'destination-in';
    const maskX = ctx.createLinearGradient(0, 0, w, 0);
    maskX.addColorStop(0, 'rgba(0,0,0,0)');
    maskX.addColorStop(0.3, 'rgba(0,0,0,1)');
    maskX.addColorStop(0.7, 'rgba(0,0,0,1)');
    maskX.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = maskX;
    ctx.fillRect(0, 0, w, h);
    const maskY = ctx.createLinearGradient(0, 0, 0, h);
    maskY.addColorStop(0, 'rgba(0,0,0,0)');
    maskY.addColorStop(0.25, 'rgba(0,0,0,1)');
    maskY.addColorStop(0.8, 'rgba(0,0,0,1)');
    maskY.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = maskY;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  });
  glitterTex.hasAlpha = true;
  const glitterMat = new B.StandardMaterial('glitterMat', scene);
  glitterMat.emissiveTexture = glitterTex;
  glitterMat.opacityTexture = glitterTex;
  glitterMat.diffuseColor = new B.Color3(0, 0, 0);
  glitterMat.disableLighting = true;
  glitterMat.fogEnabled = false;
  glitterMat.alphaMode = B.Engine.ALPHA_ADD;
  glitterMat.disableDepthWrite = true;
  const glitter = B.MeshBuilder.CreateGround('glitter',
    { width: 12, height: 95 }, scene);
  glitter.position.set(17, 0.14, 24);
  glitter.rotation.y = 0.30;
  glitter.material = glitterMat;
  glitter.isPickable = false;
  glitter.renderingGroupId = 1;

  // Rocky island and reef.
  const rockTex = canvasTex('rockTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(4242);
    ctx.fillStyle = '#4b5763'; ctx.fillRect(0, 0, w, h);
    for (let i = 0; i < 260; i += 1) { // mottled stone patches
      const x = rnd() * w; const y = rnd() * h; const r = 6 + rnd() * 34;
      const tone = 58 + Math.floor(rnd() * 52);
      ctx.fillStyle = `rgba(${tone},${tone + 7},${tone + 13},${0.25 + rnd() * 0.4})`;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * (0.5 + rnd() * 0.6), rnd() * 3, 0, Math.PI * 2); ctx.fill();
    }
    for (let i = 0; i < 90; i += 1) { // cracks
      ctx.strokeStyle = `rgba(12,16,20,${0.25 + rnd() * 0.4})`;
      ctx.lineWidth = 1;
      let x = rnd() * w; let y = rnd() * h;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 5; k += 1) { x += (rnd() - 0.5) * 36; y += rnd() * 22; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    speckle(ctx, w, h, rnd, 2600, 0.20, false);
    speckle(ctx, w, h, rnd, 2600, 0.28, true);
    const wet = ctx.createLinearGradient(0, h * 0.55, 0, h);
    wet.addColorStop(0, 'rgba(6,14,20,0)');
    wet.addColorStop(1, 'rgba(6,14,20,0.55)'); // dark wet band at waterline
    ctx.fillStyle = wet; ctx.fillRect(0, 0, w, h);
  });
  const rockMat = new B.PBRMaterial('rockMat', scene);
  rockMat.albedoTexture = rockTex;
  rockMat.albedoColor = new B.Color3(0.5, 0.56, 0.64); // dark grey even if texture fails
  rockMat.bumpTexture = rockTex;
  rockMat.bumpTexture.level = 0.6;
  rockMat.metallic = 0.0;
  rockMat.roughness = 0.5;
  rockMat.emissiveColor = new B.Color3(0.012, 0.018, 0.024); // wet rock sheen under moon + lamp
  function rock(x, z, scale, seed) {
    const mesh = B.MeshBuilder.CreateIcoSphere(`rock${seed}`,
      { radius: 1, subdivisions: 1, flat: true }, scene);
    mesh.position.set(x, -0.4, z);
    mesh.scaling.set(scale, scale * 0.55, scale * 0.8);
    mesh.rotation.y = seed * 1.7;
    mesh.material = rockMat;
    return mesh;
  }
  const rockSpots = [
    [-11, 0, 5.2], [-13.6, 3.2, 3.0], [-8.4, -3.6, 2.7],
    [16, -1.6, 4.4], [18.6, 2.2, 3.2], [14.8, 3.8, 2.3],
    [11, -11, 2.1], [-19, -10, 2.6],
  ];
  rockSpots.forEach(([x, z, sc], i) => rock(x, z, sc, i + 1));

  // Foam collars where waves meet rock: soft alpha rings, gently pulsing.
  const foamTex = canvasTex('foamTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(909);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 1500; i += 1) {
      const ang = rnd() * Math.PI * 2;
      const rad = 92 + (rnd() + rnd() - 1) * 26;
      const x = 128 + Math.cos(ang) * rad;
      const y = 128 + Math.sin(ang) * rad * 0.82;
      ctx.fillStyle = `rgba(235,246,255,${0.10 + rnd() * 0.5})`;
      ctx.beginPath(); ctx.arc(x, y, 1 + rnd() * 4.5, 0, Math.PI * 2); ctx.fill();
    }
  });
  foamTex.hasAlpha = true;
  const foamMat = new B.StandardMaterial('foamMat', scene);
  foamMat.emissiveTexture = foamTex;
  foamMat.opacityTexture = foamTex;
  foamMat.diffuseColor = new B.Color3(0, 0, 0); // v3 white-slab fix
  foamMat.emissiveColor = new B.Color3(0.55, 0.65, 0.75);
  foamMat.disableLighting = true;
  foamMat.alphaMode = B.Engine.ALPHA_ADD;
  foamMat.disableDepthWrite = true;
  foamMat.fogEnabled = false;
  foamMat.alpha = 0.2;
  const foamRings = rockSpots.slice(0, 6).map(([x, z, sc], i) => {
    const ring = B.MeshBuilder.CreateGround(`foam${i}`,
      { width: sc * 2.5, height: sc * 2.1 }, scene);
    ring.position.set(x, 0.16, z);
    ring.material = foamMat;
    ring.isPickable = false;
    ring.renderingGroupId = 1;
    return ring;
  });

  // Lighthouse with painted bands.
  const lighthouse = new B.TransformNode('lighthouse', scene);
  lighthouse.position.set(-11, 0, 0);
  // Weathered painted tower: sun-faded red/white bands, salt streaks
  // running down, grime at the base, lit windows up the stairwell.
  const stripeTex = canvasTex('stripes', 256, 512, (ctx, w, h) => {
    const rnd = seeded(2026);
    const bands = ['#ddd5bf', '#a93226', '#e3dcc6', '#b03a2a', '#ddd5bf'];
    bands.forEach((color, i) => {
      ctx.fillStyle = color;
      ctx.fillRect(0, (h / bands.length) * i, w, h / bands.length + 1);
      const shade = ctx.createLinearGradient(0, (h / bands.length) * i, 0, (h / bands.length) * (i + 1));
      shade.addColorStop(0, 'rgba(255,255,255,0.10)');
      shade.addColorStop(1, 'rgba(0,0,0,0.16)');
      ctx.fillStyle = shade;
      ctx.fillRect(0, (h / bands.length) * i, w, h / bands.length + 1);
    });
    for (let i = 0; i < 70; i += 1) { // rain/salt streaks
      const x = rnd() * w; const y = rnd() * h * 0.7; const len = 30 + rnd() * 150;
      ctx.fillStyle = `rgba(52,48,40,${0.05 + rnd() * 0.13})`;
      ctx.fillRect(x, y, 1 + rnd() * 3, len);
    }
    for (let i = 0; i < 26; i += 1) { // paint chips
      ctx.fillStyle = `rgba(96,90,76,${0.25 + rnd() * 0.4})`;
      ctx.beginPath();
      ctx.ellipse(rnd() * w, rnd() * h, 2 + rnd() * 7, 1 + rnd() * 4, rnd() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    speckle(ctx, w, h, rnd, 3200, 0.10, true);
    speckle(ctx, w, h, rnd, 1600, 0.08, false);
    const grime = ctx.createLinearGradient(0, h * 0.78, 0, h);
    grime.addColorStop(0, 'rgba(20,26,22,0)');
    grime.addColorStop(1, 'rgba(20,26,22,0.6)');
    ctx.fillStyle = grime; ctx.fillRect(0, 0, w, h);
    // Stairwell windows, warm lit, spiralling up the tower.
    for (let i = 0; i < 4; i += 1) {
      const x = 34 + i * 58; const y = h - 86 - i * 104;
      ctx.fillStyle = '#20262c'; ctx.fillRect(x - 3, y - 3, 20, 30);
      const wg = ctx.createLinearGradient(x, y, x, y + 24);
      wg.addColorStop(0, '#ffe9a8'); wg.addColorStop(1, '#e8a33d');
      ctx.fillStyle = wg; ctx.fillRect(x, y, 14, 24);
      ctx.fillStyle = 'rgba(32,38,44,0.9)';
      ctx.fillRect(x + 6, y, 2, 24); ctx.fillRect(x, y + 11, 14, 2);
    }
  });
  const towerMat = new B.PBRMaterial('towerMat', scene);
  towerMat.albedoTexture = stripeTex;
  towerMat.albedoColor = new B.Color3(0.94, 0.9, 0.84);
  towerMat.fogEnabled = false; // lighthouse always readable
  towerMat.bumpTexture = stripeTex;
  towerMat.bumpTexture.level = 0.25;
  towerMat.metallic = 0.0;
  towerMat.roughness = 0.62;
  const tower = B.MeshBuilder.CreateCylinder('tower',
    { height: 13, diameterTop: 2.6, diameterBottom: 4.4, tessellation: 28 }, scene);
  tower.position.y = 7.1;
  tower.material = towerMat;
  tower.parent = lighthouse;
  // Stone plinth the tower stands on.
  const plinth = B.MeshBuilder.CreateCylinder('plinth',
    { height: 1.6, diameterTop: 5.0, diameterBottom: 6.2, tessellation: 10 }, scene);
  plinth.position.y = 0.8;
  plinth.material = rockMat;
  plinth.parent = lighthouse;
  const door = B.MeshBuilder.CreateBox('door', { width: 0.95, height: 1.9, depth: 0.14 }, scene);
  door.position.set(0, 2.35, 2.14);
  door.material = new B.StandardMaterial('doorMat', scene);
  door.material.diffuseColor = new B.Color3(0.16, 0.09, 0.05);
  door.material.fogEnabled = false;
  door.parent = lighthouse;

  const darkMat = new B.StandardMaterial('darkMat', scene);
  darkMat.diffuseColor = new B.Color3(0.08, 0.13, 0.17);
  darkMat.fogEnabled = false;
  const gallery = B.MeshBuilder.CreateCylinder('gallery',
    { height: 0.5, diameter: 3.6, tessellation: 28 }, scene);
  gallery.position.y = 13.85;
  gallery.material = darkMat;
  gallery.parent = lighthouse;
  // Gallery railing: two thin torus rails on posts.
  for (const railY of [14.35, 14.75]) {
    const rail = B.MeshBuilder.CreateTorus('rail',
      { diameter: 3.45, thickness: 0.045, tessellation: 36 }, scene);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = railY;
    rail.material = darkMat;
    rail.parent = lighthouse;
  }
  for (let i = 0; i < 12; i += 1) {
    const post = B.MeshBuilder.CreateCylinder('post',
      { height: 0.72, diameter: 0.05, tessellation: 5 }, scene);
    const ang = (i / 12) * Math.PI * 2;
    post.position.set(Math.cos(ang) * 1.72, 14.45, Math.sin(ang) * 1.72);
    post.material = darkMat;
    post.parent = lighthouse;
  }
  const lampGlass = B.MeshBuilder.CreateCylinder('lampGlass',
    { height: 1.55, diameter: 1.85, tessellation: 12 }, scene);
  lampGlass.position.y = 14.95;
  const lampMat = new B.StandardMaterial('lampMat', scene);
  lampMat.emissiveColor = new B.Color3(0.35, 0.3, 0.18);
  lampMat.disableLighting = true;
  lampGlass.material = lampMat;
  lampGlass.parent = lighthouse;
  const roof = B.MeshBuilder.CreateCylinder('roof',
    { height: 1.9, diameterTop: 0.08, diameterBottom: 3.1, tessellation: 24 }, scene);
  roof.position.y = 16.65;
  roof.material = darkMat;
  roof.parent = lighthouse;

  // Rotating beams. Two additive cones with a fresnel fade read as volume
  // without a volumetric pass. Intensity follows the game lamp value, so a
  // blink visibly flares the beam and then it decays.
  const beamGroup = new B.TransformNode('beams', scene);
  beamGroup.position.set(-11, 14.95, 0);
  const beamMat = new B.ShaderMaterial('beamMat', scene,
    { vertexSource: BEAM_VERTEX, fragmentSource: BEAM_FRAGMENT },
    {
      attributes: ['position', 'normal', 'uv'],
      uniforms: ['world', 'worldViewProjection', 'cameraPosition', 'intensity'],
      needAlphaBlending: true,
    });
  beamMat.setFloat('intensity', 0.12);
  beamMat.backFaceCulling = false;
  beamMat.alphaMode = B.Engine.ALPHA_ADD;
  beamMat.disableDepthWrite = true;
  for (const flip of [0, Math.PI]) {
    const beam = B.MeshBuilder.CreateCylinder(`beam${flip}`,
      { height: 36, diameterTop: 0.4, diameterBottom: 7.6, tessellation: 20, openEnded: true }, scene);
    beam.rotation.z = Math.PI / 2;
    const holder = new B.TransformNode(`beamHolder${flip}`, scene);
    holder.rotation.y = flip;
    beam.position.x = 18;
    beam.material = beamMat;
    beam.parent = holder;
    holder.parent = beamGroup;
    beam.isPickable = false;
  }
  const spot = new B.SpotLight('lampSpot', new B.Vector3(-11, 14.95, 0),
    new B.Vector3(1, -0.25, 0), 0.62, 2, scene);
  spot.diffuse = new B.Color3(1, 0.86, 0.52);
  spot.intensity = 0;
  spot.range = 70;
  // Bright lens glow at the lamp, swells on a blink flare.
  const lensGlow = glowPlane('lensGlow', 4.2, 1, 0.85, 0.5, 0.35);
  lensGlow.position.set(-11, 14.95, 0);

  // Lit zone on the water, where a flash can guide a boat home.
  const zone = B.MeshBuilder.CreateGround('zone',
    { width: LAMP_ZONE_X.max - LAMP_ZONE_X.min, height: 15 }, scene);
  zone.position.set((LAMP_ZONE_X.min + LAMP_ZONE_X.max) / 2, 0.06, 0);
  const zoneMat = new B.StandardMaterial('zoneMat', scene);
  zoneMat.emissiveColor = new B.Color3(1, 0.82, 0.4);
  zoneMat.emissiveTexture = glowTex;
  zoneMat.opacityTexture = glowTex;
  zoneMat.diffuseColor = new B.Color3(0, 0, 0);
  zoneMat.alpha = 0.12;
  zoneMat.disableLighting = true;
  zoneMat.fogEnabled = false; // yellow zone always readable
  zoneMat.alphaMode = B.Engine.ALPHA_ADD;
  zone.renderingGroupId = 1;
  zone.material = zoneMat;
  zone.isPickable = false;

  // Harbor lights on the far shore: warm bokeh sprites, Semarang town
  // glow with a dark shore silhouette behind them.
  const shore = B.MeshBuilder.CreateBox('shore',
    { width: 150, height: 1.7, depth: 6 }, scene);
  shore.position.set(0, 0.15, 52);
  const shoreMat = new B.StandardMaterial('shoreMat', scene);
  shoreMat.diffuseColor = new B.Color3(0.035, 0.07, 0.10);
  shore.material = shoreMat;
  shore.isPickable = false;
  const townDot = B.MeshBuilder.CreateSphere('townLights',
    { diameter: 1, segments: 8 }, scene);
  const townMat = new B.StandardMaterial('townMat', scene);
  townMat.emissiveColor = new B.Color3(1, 0.62, 0.28);
  townMat.diffuseColor = new B.Color3(0, 0, 0);
  townMat.disableLighting = true;
  townMat.alphaMode = B.Engine.ALPHA_ADD;
  townMat.alpha = 0.55;
  townMat.disableDepthWrite = true;
  townDot.material = townMat;
  townDot.isPickable = false;
  const townRnd = seeded(555);
  const townMatrix = new B.Matrix();
  const townScale = new B.Vector3();
  const townPos = new B.Vector3();
  const townQuat = B.Quaternion.Identity();
  for (let i = 0; i < 52; i += 1) {
    const sc = 0.24 + townRnd() * 0.62;
    townScale.set(sc, sc, sc);
    townPos.set(
      -52 + i * 2.05 + (townRnd() - 0.5) * 2.4,
      0.65 + townRnd() * 1.9,
      45 + townRnd() * 8,
    );
    B.Matrix.ComposeToRef(townScale, townQuat, townPos, townMatrix);
    townDot.thinInstanceAdd(townMatrix);
  }
  townDot.freezeWorldMatrix();

  // Layered mist sheets drifting over the water; opacity follows the
  // breathing fog so thick fog visibly closes in.
  const mistTex = canvasTex('mistTex', 256, 128, (ctx, w, h) => {
    const rnd = seeded(31337);
    ctx.clearRect(0, 0, w, h);
    for (let i = 0; i < 90; i += 1) {
      const x = rnd() * w; const y = h * 0.25 + rnd() * h * 0.5;
      const r = 22 + rnd() * 58;
      const g = ctx.createRadialGradient(x, y, 1, x, y, r);
      g.addColorStop(0, `rgba(190,214,238,${0.05 + rnd() * 0.10})`);
      g.addColorStop(1, 'rgba(190,214,238,0)');
      ctx.fillStyle = g;
      ctx.beginPath(); ctx.ellipse(x, y, r, r * 0.32, 0, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = 'destination-in';
    const mask = ctx.createRadialGradient(w / 2, h / 2, 8, w / 2, h / 2, w / 2);
    mask.addColorStop(0, 'rgba(0,0,0,1)');
    mask.addColorStop(0.72, 'rgba(0,0,0,0.55)');
    mask.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = mask;
    ctx.fillRect(0, 0, w, h);
    ctx.globalCompositeOperation = 'source-over';
  });
  mistTex.hasAlpha = true;
  const mistMat = new B.StandardMaterial('mistMat', scene);
  mistMat.emissiveTexture = mistTex;
  mistMat.opacityTexture = mistTex;
  // v3 ROOT CAUSE of the white slabs on Yusron's phone: StandardMaterial
  // with disableLighting and default WHITE diffuseColor renders the whole
  // plane white at material alpha, whatever the texture says. Every
  // emissive/opacity material in this scene now sets diffuseColor black.
  mistMat.diffuseColor = new B.Color3(0, 0, 0);
  mistMat.emissiveColor = new B.Color3(0.30, 0.40, 0.54); // dark blue-grey mist
  mistMat.disableLighting = true;
  mistMat.disableDepthWrite = true;
  mistMat.fogEnabled = false;
  mistMat.alpha = 0.16;
  const mistSheets = [];
  for (let i = 0; i < 5; i += 1) {
    const sheet = B.MeshBuilder.CreatePlane(`mist${i}`,
      { width: 74 + i * 10, height: 3.6 + i * 0.7 }, scene);
    // Behind the boat lane (z~0), low over the water: depth test keeps
    // boats and lighthouse in front, mist only veils the background.
    sheet.position.set(-16 + i * 9, 1.5 + i * 0.45, 13 + i * 6.5);
    sheet.material = mistMat;
    sheet.isPickable = false;
    sheet.renderingGroupId = 2;
    mistSheets.push(sheet);
  }

  // Spray where waves hit the reef. Small count, recycled.
  const spray = new B.ParticleSystem('spray', 140, scene);
  const sprayTex = new B.DynamicTexture('sprayTex', { width: 64, height: 64 }, scene, false);
  const pctx = sprayTex.getContext();
  const grad = pctx.createRadialGradient(32, 32, 2, 32, 32, 30);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  pctx.fillStyle = grad;
  pctx.fillRect(0, 0, 64, 64);
  sprayTex.update();
  sprayTex.hasAlpha = true;
  spray.particleTexture = sprayTex;
  spray.emitter = new B.Vector3(16, 0.4, 0);
  spray.minEmitBox = new B.Vector3(-3, 0, -3);
  spray.maxEmitBox = new B.Vector3(3, 0.4, 3);
  spray.color1 = new B.Color4(0.8, 0.92, 1, 0.5);
  spray.color2 = new B.Color4(0.8, 0.92, 1, 0);
  spray.minSize = 0.25; spray.maxSize = 0.8;
  spray.minLifeTime = 0.5; spray.maxLifeTime = 1.1;
  spray.emitRate = 40;
  spray.direction1 = new B.Vector3(-0.6, 2.2, -0.6);
  spray.direction2 = new B.Vector3(0.6, 3.4, 0.6);
  spray.gravity = new B.Vector3(0, -4.5, 0);
  spray.start();

  // Boats. Built once per boat id, removed when the rules remove them.
  const woodTex = canvasTex('woodTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(808);
    ctx.fillStyle = '#6d4a26'; ctx.fillRect(0, 0, w, h);
    const plankH = h / 6;
    for (let i = 0; i < 6; i += 1) {
      const tone = 92 + Math.floor(rnd() * 34);
      ctx.fillStyle = `rgb(${tone + 26},${tone - 8},${Math.floor(tone * 0.52)})`;
      ctx.fillRect(0, i * plankH, w, plankH - 2);
      for (let gLine = 0; gLine < 26; gLine += 1) { // grain
        ctx.strokeStyle = `rgba(46,28,12,${0.12 + rnd() * 0.25})`;
        ctx.lineWidth = 1;
        const y = i * plankH + rnd() * plankH;
        ctx.beginPath(); ctx.moveTo(0, y);
        ctx.bezierCurveTo(w * 0.3, y + (rnd() - 0.5) * 5, w * 0.7, y + (rnd() - 0.5) * 5, w, y);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(20,12,5,0.85)';
      ctx.fillRect(0, (i + 1) * plankH - 2, w, 2);
    }
    speckle(ctx, w, h, rnd, 1400, 0.14, true);
    const wet = ctx.createLinearGradient(0, h * 0.6, 0, h);
    wet.addColorStop(0, 'rgba(8,18,22,0)');
    wet.addColorStop(1, 'rgba(8,18,22,0.5)');
    ctx.fillStyle = wet; ctx.fillRect(0, 0, w, h);
  });
  const hullMat = new B.PBRMaterial('hullMat', scene);
  hullMat.albedoTexture = woodTex;
  hullMat.albedoColor = new B.Color3(0.88, 0.72, 0.56); // brown wood even if texture fails
  hullMat.fogEnabled = false; // boats always readable
  hullMat.bumpTexture = woodTex;
  hullMat.bumpTexture.level = 0.35;
  hullMat.metallic = 0.0;
  hullMat.roughness = 0.58;
  // Triangular sail cloth with seams, patches and a soft belly shading,
  // alpha-cut so the sail is a real triangle, not a rectangle.
  const sailTex = canvasTex('sailTex', 256, 256, (ctx, w, h) => {
    const rnd = seeded(606);
    ctx.clearRect(0, 0, w, h);
    ctx.beginPath();
    ctx.moveTo(14, 8); ctx.lineTo(14, h - 10);
    ctx.quadraticCurveTo(w * 0.72, h * 0.62, w - 12, h - 16);
    ctx.closePath();
    const cloth = ctx.createLinearGradient(0, 0, w, h);
    cloth.addColorStop(0, '#f4ecd8');
    cloth.addColorStop(0.55, '#e2d7ba');
    cloth.addColorStop(1, '#b9ac8c');
    ctx.fillStyle = cloth; ctx.fill();
    ctx.save(); ctx.clip();
    for (let i = 1; i < 6; i += 1) { // horizontal seams
      ctx.strokeStyle = 'rgba(120,104,72,0.5)';
      ctx.lineWidth = 2;
      ctx.beginPath(); ctx.moveTo(0, (h / 6) * i); ctx.lineTo(w, (h / 6) * i - 14); ctx.stroke();
    }
    for (let i = 0; i < 4; i += 1) { // patches
      ctx.fillStyle = `rgba(168,150,110,${0.35 + rnd() * 0.3})`;
      ctx.fillRect(30 + rnd() * 130, 30 + rnd() * 170, 24 + rnd() * 30, 18 + rnd() * 24);
    }
    speckle(ctx, w, h, rnd, 1800, 0.10, true);
    ctx.restore();
    ctx.strokeStyle = 'rgba(90,76,50,0.9)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(14, 8); ctx.lineTo(14, h - 10);
    ctx.quadraticCurveTo(w * 0.72, h * 0.62, w - 12, h - 16);
    ctx.closePath(); ctx.stroke();
  });
  sailTex.hasAlpha = true;
  const sailMat = new B.StandardMaterial('sailMat', scene);
  sailMat.diffuseTexture = sailTex;
  sailMat.diffuseColor = new B.Color3(0.93, 0.87, 0.73); // warm cream cloth
  sailMat.useAlphaFromDiffuseTexture = true;
  sailMat.emissiveColor = new B.Color3(0.10, 0.09, 0.07);
  sailMat.backFaceCulling = false;
  sailMat.alphaMode = B.Engine.ALPHA_COMBINE;
  sailMat.fogEnabled = false;
  const lanternMat = new B.StandardMaterial('lanternMat', scene);
  lanternMat.emissiveColor = new B.Color3(1, 0.72, 0.3);
  lanternMat.diffuseColor = new B.Color3(0.2, 0.12, 0.03);
  lanternMat.disableLighting = true;
  lanternMat.fogEnabled = false;
  const cabinMat = new B.StandardMaterial('cabinMat', scene);
  cabinMat.diffuseColor = new B.Color3(0.36, 0.24, 0.13);
  cabinMat.fogEnabled = false;

  function buildBoat(id) {
    const root = new B.TransformNode(`boat${id}`, scene);
    root.scaling.set(1.42, 1.42, 1.42); // v3: bigger boats, readable at arm's length
    // Hull: planked box hull, tapered bow, raised stern, gunwale rails.
    const hull = B.MeshBuilder.CreateBox('hull', { width: 3.4, height: 0.85, depth: 1.35 }, scene);
    hull.position.y = 0.48;
    hull.material = hullMat;
    hull.parent = root;
    const bow = B.MeshBuilder.CreateCylinder('bow',
      { height: 1.6, diameterTop: 0.05, diameterBottom: 1.3, tessellation: 4 }, scene);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(2.35, 0.48, 0);
    bow.scaling.y = 0.64;
    bow.material = hullMat;
    bow.parent = root;
    const stern = B.MeshBuilder.CreateBox('stern', { width: 0.7, height: 1.15, depth: 1.25 }, scene);
    stern.position.set(-1.75, 0.72, 0);
    stern.material = hullMat;
    stern.parent = root;
    for (const side of [-0.68, 0.68]) {
      const railBar = B.MeshBuilder.CreateBox('gunwale',
        { width: 3.6, height: 0.09, depth: 0.1 }, scene);
      railBar.position.set(0.1, 0.94, side);
      railBar.material = cabinMat;
      railBar.parent = root;
    }
    const cabin = B.MeshBuilder.CreateBox('cabin', { width: 1.05, height: 0.72, depth: 0.95 }, scene);
    cabin.position.set(-1.05, 1.22, 0);
    cabin.material = cabinMat;
    cabin.parent = root;
    const cabinWindow = B.MeshBuilder.CreatePlane('cabinWindow', { width: 0.55, height: 0.34 }, scene);
    cabinWindow.position.set(-1.05, 1.3, 0.49);
    cabinWindow.material = lanternMat;
    cabinWindow.parent = root;
    const mast = B.MeshBuilder.CreateCylinder('mast',
      { height: 3.9, diameterTop: 0.07, diameterBottom: 0.14, tessellation: 8 }, scene);
    mast.position.set(0.35, 2.75, 0);
    mast.material = cabinMat;
    mast.parent = root;
    const boom = B.MeshBuilder.CreateCylinder('boom',
      { height: 2.5, diameter: 0.07, tessellation: 6 }, scene);
    boom.rotation.z = Math.PI / 2 - 0.10;
    boom.position.set(-0.75, 1.18, 0);
    boom.material = cabinMat;
    boom.parent = root;
    const sail = B.MeshBuilder.CreatePlane('sail', { width: 2.45, height: 3.1 }, scene);
    sail.position.set(-0.72, 2.85, 0.02);
    sail.material = sailMat;
    sail.parent = root;
    const jib = B.MeshBuilder.CreatePlane('jib', { width: 1.7, height: 2.5 }, scene);
    jib.position.set(1.35, 2.45, -0.02);
    jib.rotation.y = Math.PI;
    jib.scaling.x = 0.82;
    jib.material = sailMat;
    jib.parent = root;
    const lantern = B.MeshBuilder.CreateSphere('lantern', { diameter: 0.36, segments: 10 }, scene);
    lantern.position.set(1.9, 1.35, 0);
    lantern.material = lanternMat;
    lantern.parent = root;
    const post = B.MeshBuilder.CreateCylinder('lanternPost',
      { height: 0.85, diameter: 0.06, tessellation: 6 }, scene);
    post.position.set(1.9, 0.95, 0);
    post.material = cabinMat;
    post.parent = root;
    // Foam wake trailing behind the hull.
    const wake = B.MeshBuilder.CreateGround('wake', { width: 4.6, height: 1.7 }, scene);
    wake.position.set(-3.4, 0.10, 0);
    wake.material = foamMat;
    wake.isPickable = false;
    wake.renderingGroupId = 1;
    wake.parent = root;
    // Lantern halo billboard riding with the boat.
    const glow = glowPlane(`lanternGlow${id}`, 1.9, 1, 0.72, 0.34, 0.55);
    glow.position.set(1.9, 1.35, 0);
    glow.parent = root;
    root.metadata = { glow };
    return root;
  }

  // ---- v3 weather visuals: rain, snow, waterspout, lightning ----
  function streakTex() {
    const tex = new B.DynamicTexture('rainTex', { width: 16, height: 64 }, scene, false);
    const c = tex.getContext();
    const g = c.createLinearGradient(0, 0, 0, 64);
    g.addColorStop(0, 'rgba(200,225,255,0)');
    g.addColorStop(0.5, 'rgba(200,225,255,0.85)');
    g.addColorStop(1, 'rgba(200,225,255,0)');
    c.fillStyle = g;
    c.fillRect(6, 0, 4, 64);
    tex.update();
    tex.hasAlpha = true;
    return tex;
  }
  const rain = new B.ParticleSystem('rain', 650, scene);
  rain.particleTexture = streakTex();
  rain.emitter = new B.Vector3(0, 21, 8);
  rain.minEmitBox = new B.Vector3(-26, 0, -8);
  rain.maxEmitBox = new B.Vector3(26, 2, 14);
  rain.color1 = new B.Color4(0.78, 0.88, 1, 0.8);
  rain.color2 = new B.Color4(0.75, 0.86, 1, 0.05);
  rain.minSize = 1.2; rain.maxSize = 2.0;
  rain.minLifeTime = 0.55; rain.maxLifeTime = 0.8;
  rain.emitRate = 0;
  rain.direction1 = new B.Vector3(-3.5, -26, 0);
  rain.direction2 = new B.Vector3(-2.0, -32, 0);
  rain.gravity = new B.Vector3(0, 0, 0);
  rain.start();
  const snow = new B.ParticleSystem('snow', 420, scene);
  snow.particleTexture = sprayTex;
  snow.emitter = new B.Vector3(0, 22, 4);
  snow.minEmitBox = new B.Vector3(-30, 0, -12);
  snow.maxEmitBox = new B.Vector3(30, 2, 22);
  snow.color1 = new B.Color4(0.95, 0.97, 1, 0.85);
  snow.color2 = new B.Color4(0.95, 0.97, 1, 0.1);
  snow.minSize = 0.16; snow.maxSize = 0.42;
  snow.minLifeTime = 3.5; snow.maxLifeTime = 6;
  snow.emitRate = 0;
  snow.direction1 = new B.Vector3(-1.2, -3.2, 0);
  snow.direction2 = new B.Vector3(0.4, -4.6, 0);
  snow.gravity = new B.Vector3(0, -0.4, 0);
  snow.start();
  // Waterspout: rotating translucent funnel far right-back, never over the
  // boat lane or the yellow zone.
  const spoutMat = new B.StandardMaterial('spoutMat', scene);
  spoutMat.diffuseColor = new B.Color3(0.46, 0.56, 0.66);
  spoutMat.diffuseTexture = mistTex;
  spoutMat.opacityTexture = mistTex;
  spoutMat.emissiveColor = new B.Color3(0.13, 0.17, 0.22);
  spoutMat.alpha = 0.42;
  spoutMat.backFaceCulling = false;
  spoutMat.disableDepthWrite = true;
  spoutMat.fogEnabled = false;
  const spout = B.MeshBuilder.CreateCylinder('waterspout',
    { height: 27, diameterTop: 10.5, diameterBottom: 1.6, tessellation: 18, openEnded: true }, scene);
  spout.position.set(21, 13.5, 27);
  spout.material = spoutMat;
  spout.isPickable = false;
  spout.renderingGroupId = 2;
  spout.setEnabled(false);
  const spoutFoam = B.MeshBuilder.CreateGround('spoutFoam', { width: 9, height: 9 }, scene);
  spoutFoam.position.set(21, 0.2, 27);
  spoutFoam.material = foamMat;
  spoutFoam.isPickable = false;
  spoutFoam.renderingGroupId = 1;
  spoutFoam.setEnabled(false);
  let lightningAt = 0;   // elapsed time of next strike (petir only)
  let flashUntil = 0;
  let thunderAt = -1;

  moon.freezeWorldMatrix();
  lighthouse.getChildMeshes().forEach((m) => m.freezeWorldMatrix());
  const boatMeshes = new Map();
  const departing = []; // guided boats sailing home, visual only
  let prevGuided = 0;
  let lampSmooth = 0;
  let ampSmooth = 0.18;
  let elapsed = 0;
  let beamAngle = 0.6;
  let fpsTimer = 0;
  let slowFrames = 0;
  let goodFrames = 0;

  function update(state, dt) {
    const reduced = reducedMotion();
    if (!reduced) elapsed += dt;
    const t = elapsed;
    const weatherId = state.weather ? state.weather.id : 'cerah';
    const weatherAmp = { badai: 1.75, tornado: 1.5, hujan: 1.2, petir: 1.3, salju: 0.7 }[weatherId] || 1;
    const ampTarget = waveAmplitude(state.sea) * weatherAmp;
    ampSmooth += (ampTarget - ampSmooth) * (1 - Math.exp(-dt * 1.8));
    const amp = ampSmooth;
    const rough = state.sea ? state.sea.height : 0.3;

    // Fog density is the breathing signal made visible.
    const targetDensity = fogDensity(state.fog);
    scene.fogDensity += (targetDensity - scene.fogDensity) * Math.min(1, dt * 1.6);
    noise.animationSpeedFactor = reduced ? 0 : 0.35 + rough * 1.1;
    spray.emitRate = reduced ? 0 : (18 + rough * 70) * (weatherId === 'badai' ? 1.8 : 1);
    // Weather particles + light mood. Counts capped; emitRate 0 when off.
    rain.emitRate = reduced ? 0 : (weatherId === 'hujan' ? 520 : weatherId === 'badai' ? 850 : weatherId === 'petir' ? 420 : 0);
    snow.emitRate = reduced ? 0 : (weatherId === 'salju' ? 240 : 0);
    spout.setEnabled(weatherId === 'tornado');
    spoutFoam.setEnabled(weatherId === 'tornado');
    if (weatherId === 'tornado' && !reduced) {
      spout.rotation.y += dt * 2.6;
      mistTex.uOffset = (mistTex.uOffset + dt * 0.35) % 1;
      const sway = 1 + Math.sin(t * 0.9) * 0.06;
      spout.scaling.set(sway, 1, sway);
      spoutFoam.rotation.y -= dt * 1.4;
    }
    const mood = {
      cerah: [1.25, 1.75], berkabut: [1.05, 1.35], hujan: [0.95, 1.2],
      badai: [0.8, 1.0], petir: [0.75, 0.95], salju: [1.5, 1.45], tornado: [0.9, 1.1],
    }[weatherId] || [1.25, 1.75];
    const moodStep = Math.min(1, dt * 1.4);
    hemi.intensity += (mood[0] - hemi.intensity) * moodStep;
    moonLight.intensity += (mood[1] - moonLight.intensity) * moodStep;
    if (weatherId === 'petir' && !reduced) {
      if (lightningAt === 0) lightningAt = t + 1.2 + Math.random() * 3;
      if (t >= lightningAt) {
        flashUntil = t + 0.16;
        thunderAt = t + 0.45 + Math.random() * 0.6; // sound lags the flash
        lightningAt = t + 3.5 + Math.random() * 4;
      }
    } else {
      lightningAt = 0;
    }
    if (t < flashUntil) { hemi.intensity = 3.4; moonLight.intensity = 3.8; }
    if (thunderAt > 0 && t >= thunderAt) {
      thunderAt = -1;
      if (typeof window !== 'undefined' && window.MercusuarAudio) window.MercusuarAudio.thunder();
    }
    // Zoom easing: pinch/buttons set zoomTarget, radius follows smoothly.
    zoomCurrent += (zoomTarget - zoomCurrent) * (1 - Math.exp(-dt * 7));
    camera.radius = baseRadius * zoomCurrent;
    camera.fov = baseFov * (0.94 + 0.06 * zoomCurrent);

    // Water displacement.
    const positions = seaPositions;
    for (let i = 0; i < positions.length; i += 3) {
      const x = seaBase[i];
      const z = seaBase[i + 2];
      positions[i + 1] = Math.sin(x * 0.16 + t * (0.9 + rough)) * amp
        + Math.cos(z * 0.21 + t * 0.7) * amp * 0.7;
    }
    sea.updateVerticesData(B.VertexBuffer.PositionKind, positions);

    // Beam sweep plus lamp flare from a blink or tap.
    if (!reduced) beamAngle += dt * 0.22;
    beamGroup.rotation.y = beamAngle;
    const flareRate = state.lamp > lampSmooth ? 16 : 3.4;
    lampSmooth += (state.lamp - lampSmooth) * (1 - Math.exp(-dt * flareRate));
    const flare = lampSmooth;
    beamMat.setFloat('intensity', 0.22 + flare * 0.85);
    lampMat.emissiveColor.set(0.35 + flare * 0.65, 0.3 + flare * 0.55, 0.18 + flare * 0.25);
    spot.direction.set(Math.cos(-beamAngle), -0.25, Math.sin(-beamAngle)).normalize();
    spot.intensity = flare * 900;
    zoneMat.alpha = 0.16 + flare * 0.24;

    // Moon glitter shimmer, foam breathing, mist drift with the fog.
    if (!reduced) {
      glitterTex.vOffset = (t * 0.018) % 1;
      glitterTex.uOffset = Math.sin(t * 0.11) * 0.03;
    }
    glitterMat.alpha = 0.34 + Math.sin(t * 0.8) * 0.10;
    foamRings.forEach((ring, i) => {
      const pulse = 1 + Math.sin(t * (0.9 + rough * 0.7) + i * 1.7) * (0.05 + rough * 0.05);
      ring.scaling.set(pulse, 1, pulse);
    });
    let fogAmount = state.fog == null ? 0.35 : state.fog;
    if (weatherId === 'berkabut') fogAmount = Math.min(1, fogAmount + 0.3);
    if (weatherId === 'hujan' || weatherId === 'badai') fogAmount = Math.min(1, fogAmount + 0.12);
    // Dark sheets, capped low: mist veils the background, never the boats.
    mistMat.alpha = 0.04 + fogAmount * 0.17;
    mistSheets.forEach((sheet, i) => {
      if (!reduced) {
        sheet.position.x += dt * (0.35 + i * 0.12);
        if (sheet.position.x > 34) sheet.position.x = -38;
      }
    });
    const lensScale = (3.0 + flare * 6.0) / 4.2;
    lensGlow.scaling.set(lensScale, lensScale, 1);
    lensGlow.material.alpha = 0.22 + flare * 0.55;

    // Gentle camera sway, hands free. Dragging still orbits.
    if (!reduced) {
      camera.alpha = -Math.PI / 2 + 0.14 + Math.sin(t * 0.07) * 0.04;
      camera.beta = 1.27 + Math.sin(t * 0.05) * 0.016;
    }

    // Sync boat meshes with rule state.
    const seen = new Set();
    for (const boat of state.boats) {
      seen.add(boat.id);
      let mesh = boatMeshes.get(boat.id);
      if (!mesh) {
        mesh = buildBoat(boat.id);
        mesh.position.z = ((boat.id % 5) - 2) * 2.15;
        boatMeshes.set(boat.id, mesh);
      }
      mesh.position.x = boatX(boat.progress);
      mesh.position.y = Math.sin(t * (1.1 + rough) + boat.id) * amp * 0.55;
      mesh.rotation.z = Math.sin(t * 0.9 + boat.id * 2) * 0.05 * (0.4 + rough);
      mesh.rotation.x = Math.cos(t * 0.7 + boat.id) * 0.04 * (0.4 + rough);
    }
    for (const [id, mesh] of boatMeshes) {
      if (!seen.has(id)) {
        boatMeshes.delete(id);
        if (state.guided > prevGuided) {
          departing.push({ mesh, life: 0 });
        } else {
          mesh.dispose(false, true);
        }
      }
    }
    prevGuided = state.guided;
    for (let i = departing.length - 1; i >= 0; i -= 1) {
      const d = departing[i];
      d.life += dt;
      d.mesh.position.x -= dt * 5.5; // turn for home, toward the harbor
      d.mesh.position.z += dt * 2.2;
      d.mesh.rotation.y += dt * 0.9;
      d.mesh.position.y = Math.sin(t * 1.4) * amp * 0.4;
      if (d.mesh.metadata && d.mesh.metadata.glow) {
        d.mesh.metadata.glow.material.alpha = Math.max(0, 0.55 - d.life * 0.16);
      }
      if (d.life > 3.2) {
        d.mesh.dispose(false, true);
        departing.splice(i, 1);
      }
    }

    // Adaptive resolution: DPR cap 1.5 -> 1.25 -> 1.0 when FPS stays
    // under 24, back up after sustained headroom. Checked every 2 s.
    fpsTimer += dt;
    if (fpsTimer > 2) {
      fpsTimer = 0;
      const fps = engine.getFps();
      if (fps < 24) {
        slowFrames += 1;
        goodFrames = 0;
        if (slowFrames >= 2 && qualityTier < DPR_CAPS.length - 1) {
          qualityTier += 1;
          applyQuality();
          slowFrames = 0;
        }
      } else if (fps > 52 && qualityTier > 0) {
        goodFrames += 1;
        slowFrames = 0;
        if (goodFrames >= 3) {
          qualityTier -= 1;
          applyQuality();
          goodFrames = 0;
        }
      } else {
        slowFrames = 0;
        goodFrames = 0;
      }
    }

    scene.render();
  }

  function resize() {
    engine.resize();
    // Portrait framing by aspect: tall narrow phones pull back and widen
    // FOV so lighthouse, beam zone and boats all stay in frame; shorter
    // or wider screens move closer for a bigger, clearer scene.
    const aspect = canvas.clientWidth / Math.max(1, canvas.clientHeight);
    if (aspect < 0.52) {
      baseRadius = 74; baseFov = 1.16;
      camera.setTarget(new B.Vector3(0.8, 4.8, 0));
    } else if (aspect < 0.72) {
      baseRadius = 62; baseFov = 1.08;
      camera.setTarget(new B.Vector3(0.6, 4.6, 0));
    } else {
      baseRadius = 50; baseFov = 0.98;
      camera.setTarget(new B.Vector3(0.8, 4.0, 0));
    }
    camera.radius = baseRadius * zoomCurrent;
    camera.fov = baseFov;
  }
  window.addEventListener('resize', resize);
  resize();

  return {
    update, engine, scene,
    zoomBy(factor) {
      zoomTarget = Math.min(1.55, Math.max(0.42, zoomTarget * factor));
    },
    resetZoom() { zoomTarget = 1; },
  };
}
