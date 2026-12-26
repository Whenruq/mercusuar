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

export function fogDensity(fog) {
  if (fog == null) return 0.01; // waiting state, thick but see through enough to read the scene
  return 0.0015 + fog * 0.02;
}

export function boatX(progress) {
  return -6 + progress * 36; // progress 0 at the channel mouth, 1 at the reef
}

export function waveAmplitude(sea) {
  return sea ? 0.12 + sea.height * 0.55 : 0.18;
}

export const LAMP_ZONE_X = { min: boatX(0.55), max: boatX(0.92) };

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
  float along = pow(1.0 - vUv.y, 1.6);
  float alpha = along * pow(rim, 1.5) * intensity;
  gl_FragColor = vec4(vec3(1.0, 0.86, 0.52), alpha);
}`;

export function createScene(canvas, { reducedMotion = () => false } = {}) {
  const B = window.BABYLON;
  if (!B) throw new Error('Babylon.js did not load');

  const engine = new B.Engine(canvas, true, { powerPreference: 'high-performance' }, true);
  const dpr = window.devicePixelRatio || 1;
  let scaling = Math.max(1, dpr / 1.5);
  engine.setHardwareScalingLevel(scaling);

  const scene = new B.Scene(engine);
  scene.clearColor = new B.Color4(0.016, 0.055, 0.11, 1);
  scene.fogMode = B.Scene.FOGMODE_EXP2;
  scene.fogColor = new B.Color3(0.14, 0.23, 0.32);
  scene.fogDensity = fogDensity(null);
  scene.ambientColor = new B.Color3(0.25, 0.32, 0.42);

  const camera = new B.ArcRotateCamera('camera', -Math.PI / 2 + 0.2, 1.24, 60,
    new B.Vector3(2, 4.5, 0), scene);
  camera.lowerRadiusLimit = 26;
  camera.upperRadiusLimit = 85;
  camera.lowerBetaLimit = 0.7;
  camera.upperBetaLimit = 1.35;
  camera.attachControl(canvas, true);
  camera.panningSensibility = 0;

  const moonLight = new B.DirectionalLight('moon', new B.Vector3(-0.4, -1, -0.35), scene);
  moonLight.intensity = 1.25;
  moonLight.diffuse = new B.Color3(0.75, 0.85, 1);
  const hemi = new B.HemisphericLight('hemi', new B.Vector3(0, 1, 0), scene);
  hemi.intensity = 0.85;
  hemi.groundColor = new B.Color3(0.05, 0.12, 0.18);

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

  const moon = B.MeshBuilder.CreateDisc('moon', { radius: 4.2, tessellation: 32 }, scene);
  moon.position.set(38, 30, 82);
  moon.billboardMode = B.Mesh.BILLBOARDMODE_ALL;
  const moonMat = new B.StandardMaterial('moonMat', scene);
  moonMat.emissiveColor = new B.Color3(0.96, 0.94, 0.84);
  moonMat.disableLighting = true;
  moonMat.fogEnabled = false;
  moon.material = moonMat;

  // Sea. One displaced grid, bump from a procedural noise texture so the
  // moon glints move without a second render pass.
  const sea = B.MeshBuilder.CreateGround('sea',
    { width: 240, height: 150, subdivisionsX: 64, subdivisionsY: 40, updatable: true }, scene);
  const seaBase = sea.getVerticesData(B.VertexBuffer.PositionKind).slice();
  const seaMat = new B.StandardMaterial('seaMat', scene);
  seaMat.diffuseColor = new B.Color3(0.05, 0.28, 0.42);
  seaMat.specularColor = new B.Color3(0.65, 0.8, 0.95);
  seaMat.specularPower = 90;
  seaMat.emissiveColor = new B.Color3(0.008, 0.04, 0.07);
  const noise = new B.NoiseProceduralTexture('seaNoise', 256, scene);
  noise.octaves = 4;
  noise.persistence = 0.6;
  noise.animationSpeedFactor = 0.6;
  seaMat.bumpTexture = noise;
  seaMat.bumpTexture.uScale = 14;
  seaMat.bumpTexture.vScale = 9;
  sea.material = seaMat;

  // Rocky island and reef.
  const rockMat = new B.StandardMaterial('rockMat', scene);
  rockMat.diffuseColor = new B.Color3(0.13, 0.17, 0.2);
  rockMat.specularColor = new B.Color3(0.1, 0.12, 0.14);
  function rock(x, z, scale, seed) {
    const mesh = B.MeshBuilder.CreateIcoSphere(`rock${seed}`,
      { radius: 1, subdivisions: 1, flat: true }, scene);
    mesh.position.set(x, -0.4, z);
    mesh.scaling.set(scale, scale * 0.55, scale * 0.8);
    mesh.rotation.y = seed * 1.7;
    mesh.material = rockMat;
    return mesh;
  }
  rock(-16, 0, 6.5, 1); rock(-19, 3.5, 3.6, 2); rock(-13, -3.8, 3.2, 3);
  rock(33, -2, 5.2, 4); rock(36.5, 2.5, 3.8, 5); rock(30.5, 4.5, 2.6, 6);
  rock(24, -14, 2.4, 7); rock(-26, -12, 3, 8);

  // Lighthouse with painted bands.
  const lighthouse = new B.TransformNode('lighthouse', scene);
  lighthouse.position.set(-16, 0, 0);
  const stripeTex = new B.DynamicTexture('stripes', { width: 64, height: 256 }, scene, false);
  const sctx = stripeTex.getContext();
  const bands = ['#e8e3d3', '#c0392b', '#e8e3d3', '#c0392b', '#e8e3d3'];
  bands.forEach((color, i) => {
    sctx.fillStyle = color;
    sctx.fillRect(0, (256 / bands.length) * i, 64, 256 / bands.length + 1);
  });
  stripeTex.update();
  const towerMat = new B.StandardMaterial('towerMat', scene);
  towerMat.diffuseTexture = stripeTex;
  towerMat.specularColor = new B.Color3(0.08, 0.08, 0.08);
  const tower = B.MeshBuilder.CreateCylinder('tower',
    { height: 13, diameterTop: 2.6, diameterBottom: 4.4, tessellation: 20 }, scene);
  tower.position.y = 6.5;
  tower.material = towerMat;
  tower.parent = lighthouse;

  const darkMat = new B.StandardMaterial('darkMat', scene);
  darkMat.diffuseColor = new B.Color3(0.08, 0.13, 0.17);
  const gallery = B.MeshBuilder.CreateCylinder('gallery',
    { height: 0.5, diameter: 3.6, tessellation: 20 }, scene);
  gallery.position.y = 13.2;
  gallery.material = darkMat;
  gallery.parent = lighthouse;
  const lampGlass = B.MeshBuilder.CreateSphere('lampGlass', { diameter: 1.7, segments: 16 }, scene);
  lampGlass.position.y = 14.3;
  const lampMat = new B.StandardMaterial('lampMat', scene);
  lampMat.emissiveColor = new B.Color3(0.35, 0.3, 0.18);
  lampMat.disableLighting = true;
  lampGlass.material = lampMat;
  lampGlass.parent = lighthouse;
  const roof = B.MeshBuilder.CreateCylinder('roof',
    { height: 1.8, diameterTop: 0.1, diameterBottom: 3, tessellation: 20 }, scene);
  roof.position.y = 15.9;
  roof.material = darkMat;
  roof.parent = lighthouse;

  // Rotating beams. Two additive cones with a fresnel fade read as volume
  // without a volumetric pass. Intensity follows the game lamp value, so a
  // blink visibly flares the beam and then it decays.
  const beamGroup = new B.TransformNode('beams', scene);
  beamGroup.position.set(-16, 14.3, 0);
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
      { height: 46, diameterTop: 0.4, diameterBottom: 9, tessellation: 20, openEnded: true }, scene);
    beam.rotation.z = Math.PI / 2;
    const holder = new B.TransformNode(`beamHolder${flip}`, scene);
    holder.rotation.y = flip;
    beam.position.x = 23;
    beam.material = beamMat;
    beam.parent = holder;
    holder.parent = beamGroup;
    beam.isPickable = false;
  }
  const spot = new B.SpotLight('lampSpot', new B.Vector3(-16, 14.3, 0),
    new B.Vector3(1, -0.25, 0), 0.62, 2, scene);
  spot.diffuse = new B.Color3(1, 0.86, 0.52);
  spot.intensity = 0;
  spot.range = 70;

  // Lit zone on the water, where a flash can guide a boat home.
  const zone = B.MeshBuilder.CreateGround('zone',
    { width: LAMP_ZONE_X.max - LAMP_ZONE_X.min, height: 17 }, scene);
  zone.position.set((LAMP_ZONE_X.min + LAMP_ZONE_X.max) / 2, 0.06, 0);
  const zoneMat = new B.StandardMaterial('zoneMat', scene);
  zoneMat.emissiveColor = new B.Color3(1, 0.82, 0.4);
  zoneMat.alpha = 0.07;
  zoneMat.disableLighting = true;
  zoneMat.alphaMode = B.Engine.ALPHA_ADD;
  zone.renderingGroupId = 1;
  zone.material = zoneMat;
  zone.isPickable = false;

  // Harbor lights on the far shore, Semarang town glow.
  const townMat = new B.StandardMaterial('townMat', scene);
  townMat.emissiveColor = new B.Color3(1, 0.75, 0.42);
  townMat.disableLighting = true;
  for (let i = 0; i < 26; i += 1) {
    const dot = B.MeshBuilder.CreateSphere(`town${i}`, { diameter: 0.32, segments: 6 }, scene);
    dot.position.set(-58 + i * 4.6 + Math.sin(i * 7.3) * 1.6, 1 + (i % 4) * 0.55, 54 + (i % 3) * 3);
    dot.material = townMat;
    dot.isPickable = false;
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
  spray.emitter = new B.Vector3(33, 0.4, 0);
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
  const hullMat = new B.StandardMaterial('hullMat', scene);
  hullMat.diffuseColor = new B.Color3(0.55, 0.34, 0.14);
  const sailMat = new B.StandardMaterial('sailMat', scene);
  sailMat.diffuseColor = new B.Color3(0.93, 0.95, 0.97);
  sailMat.backFaceCulling = false;
  const lanternMat = new B.StandardMaterial('lanternMat', scene);
  lanternMat.emissiveColor = new B.Color3(1, 0.72, 0.3);
  lanternMat.disableLighting = true;

  function buildBoat(id) {
    const root = new B.TransformNode(`boat${id}`, scene);
    const hull = B.MeshBuilder.CreateBox('hull', { width: 3.4, height: 0.8, depth: 1.3 }, scene);
    hull.position.y = 0.45;
    hull.material = hullMat;
    hull.parent = root;
    const bow = B.MeshBuilder.CreateCylinder('bow',
      { height: 1.5, diameterTop: 0.05, diameterBottom: 1.25, tessellation: 4 }, scene);
    bow.rotation.z = -Math.PI / 2;
    bow.rotation.y = Math.PI / 4;
    bow.position.set(2.3, 0.45, 0);
    bow.scaling.y = 0.62;
    bow.material = hullMat;
    bow.parent = root;
    const mast = B.MeshBuilder.CreateCylinder('mast',
      { height: 3.4, diameter: 0.12, tessellation: 6 }, scene);
    mast.position.y = 2.3;
    mast.material = darkMat;
    mast.parent = root;
    const sail = B.MeshBuilder.CreatePlane('sail', { width: 1.9, height: 2.4 }, scene);
    sail.position.set(-0.75, 2.35, 0);
    sail.material = sailMat;
    sail.parent = root;
    const lantern = B.MeshBuilder.CreateSphere('lantern', { diameter: 0.34, segments: 8 }, scene);
    lantern.position.set(1.55, 1.15, 0);
    lantern.material = lanternMat;
    lantern.parent = root;
    return root;
  }

  const boatMeshes = new Map();
  const departing = []; // guided boats sailing home, visual only
  let prevGuided = 0;
  let elapsed = 0;
  let beamAngle = 0.6;
  let fpsTimer = 0;
  let slowFrames = 0;

  function update(state, dt) {
    const reduced = reducedMotion();
    if (!reduced) elapsed += dt;
    const t = elapsed;
    const amp = waveAmplitude(state.sea);
    const rough = state.sea ? state.sea.height : 0.3;

    // Fog density is the breathing signal made visible.
    const targetDensity = fogDensity(state.fog);
    scene.fogDensity += (targetDensity - scene.fogDensity) * Math.min(1, dt * 1.6);
    noise.animationSpeedFactor = reduced ? 0 : 0.35 + rough * 1.1;
    spray.emitRate = reduced ? 0 : 18 + rough * 70;

    // Water displacement.
    const positions = sea.getVerticesData(B.VertexBuffer.PositionKind);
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
    const flare = state.lamp;
    beamMat.setFloat('intensity', 0.22 + flare * 0.85);
    lampMat.emissiveColor.set(0.35 + flare * 0.65, 0.3 + flare * 0.55, 0.18 + flare * 0.25);
    spot.direction.set(Math.cos(-beamAngle), -0.25, Math.sin(-beamAngle)).normalize();
    spot.intensity = flare * 900;
    zoneMat.alpha = 0.028 + flare * 0.14;

    // Gentle camera sway, hands free. Dragging still orbits.
    if (!reduced) {
      camera.alpha = -Math.PI / 2 + 0.2 + Math.sin(t * 0.07) * 0.045;
      camera.beta = 1.24 + Math.sin(t * 0.05) * 0.02;
    }

    // Sync boat meshes with rule state.
    const seen = new Set();
    for (const boat of state.boats) {
      seen.add(boat.id);
      let mesh = boatMeshes.get(boat.id);
      if (!mesh) {
        mesh = buildBoat(boat.id);
        mesh.position.z = ((boat.id % 5) - 2) * 2.6;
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
      if (d.life > 3.2) {
        d.mesh.dispose(false, true);
        departing.splice(i, 1);
      }
    }

    // Dynamic resolution, one step down at a time, never below half.
    fpsTimer += dt;
    if (engine.getFps() < 24 && fpsTimer > 2) slowFrames += 1;
    else if (fpsTimer > 2) slowFrames = 0;
    if (fpsTimer > 2) fpsTimer = 0;
    if (slowFrames >= 2 && scaling < 2.6) {
      scaling = Math.min(2.6, scaling + 0.35);
      engine.setHardwareScalingLevel(scaling);
      slowFrames = 0;
    }

    scene.render();
  }

  function resize() {
    engine.resize();
  }
  window.addEventListener('resize', resize);

  return { update, engine, scene };
}
