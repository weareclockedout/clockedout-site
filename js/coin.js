/* The 3D Clocked Out coin (Three.js, loaded only near the end of the
   10 minutes). Both faces carry the cream / black / red stamp logo,
   cropped to its ring; the back face is not mirrored. The rim is black
   lacquered metal with fine vertical ridges and a thin red lip. */
import * as THREE from "../vendor/three.module.min.js";

const FACE_URL = new URL("../assets/logo/coin-face-red-1024.jpg", import.meta.url).href;

// Where the stamp ring sits in coin-face-red-1024.jpg (fractions of the image).
const RING_RADIUS = 0.357;      // radius of the outer ring edge
const RING_CENTER = [0.5, 0.5005]; // centre, measured from the bottom-left (UV space)

let faceTexture = null;

export function prepare() {
  if (faceTexture) return Promise.resolve();
  return new Promise((resolve, reject) => {
    new THREE.TextureLoader().load(FACE_URL, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace;
      tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
      const k = RING_RADIUS * 2;
      tex.repeat.set(k, k);
      tex.offset.set(RING_CENTER[0] - RING_RADIUS, RING_CENTER[1] - RING_RADIUS);
      faceTexture = tex;
      resolve();
    }, undefined, reject);
  });
}

function ridgeNormalMap() {
  // A strip of fine vertical ridges, like the milled edge of a real coin.
  const w = 2048, h = 8, ridges = 220;
  const c = document.createElement("canvas");
  c.width = w; c.height = h;
  const ctx = c.getContext("2d");
  const img = ctx.createImageData(w, h);
  for (let x = 0; x < w; x++) {
    const a = (x / w) * ridges * Math.PI * 2;
    const nx = Math.sin(a) * 0.75;               // slope of the ridge
    const nz = Math.sqrt(1 - nx * nx);
    for (let y = 0; y < h; y++) {
      const i = (y * w + x) * 4;
      img.data[i] = Math.round((nx * 0.5 + 0.5) * 255);
      img.data[i + 1] = 128;
      img.data[i + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

function studioEnvironment(renderer) {
  // A soft "photo studio" for the metal to reflect: dark walls, a few warm panels.
  const env = new THREE.Scene();
  const room = new THREE.Mesh(new THREE.BoxGeometry(20, 20, 20), new THREE.MeshBasicMaterial({ color: 0x2a231c, side: THREE.BackSide }));
  env.add(room);
  const panel = (w, h, pos, intensity, tint = 0xfff3dc) => {
    const m = new THREE.MeshBasicMaterial({ color: new THREE.Color(tint).multiplyScalar(intensity), side: THREE.DoubleSide });
    const p = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
    p.position.set(...pos);
    p.lookAt(0, 0, 0);
    env.add(p);
  };
  panel(8, 3, [-5, 6, 5], 3.2);
  panel(3, 8, [7, 1, 4], 2.0);
  panel(10, 2, [0, -7, 3], 0.9, 0xb4281e);
  panel(6, 6, [0, 2, -9], 1.2);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const rt = pmrem.fromScene(env, 0.04);
  pmrem.dispose();
  return rt.texture;
}

export function mount(container, { reduced = false } = {}) {
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: "low-power" });
  } catch (e) {
    return false;
  }
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  scene.environment = studioEnvironment(renderer);

  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 100);
  camera.position.set(0, 0, 5.6);

  // ---- the coin ----
  const R = 1, T = 0.11, B = 0.04; // radius, thickness, edge rounding
  const profile = [];
  const arc = (cx, cy, r, a0, a1, n) => {
    for (let i = 0; i <= n; i++) {
      const a = a0 + (a1 - a0) * (i / n);
      profile.push(new THREE.Vector2(cx + Math.cos(a) * r, cy + Math.sin(a) * r));
    }
  };
  profile.push(new THREE.Vector2(R - B - 0.02, T / 2));
  arc(R - B, T / 2 - B, B, Math.PI / 2, 0, 10);
  arc(R - B, -T / 2 + B, B, 0, -Math.PI / 2, 10);
  profile.push(new THREE.Vector2(R - B - 0.02, -T / 2));
  const rimGeo = new THREE.LatheGeometry(profile, 256);
  rimGeo.rotateX(Math.PI / 2); // coin axis now points at the camera (z)

  const ridges = ridgeNormalMap();
  const gold = new THREE.MeshStandardMaterial({ // (kept the name: it's the rim metal, now black lacquer)
    color: 0x2a2421, metalness: 0.8, roughness: 0.3,
    normalMap: ridges, normalScale: new THREE.Vector2(1.1, 1.1)
  });
  const lipMat = new THREE.MeshStandardMaterial({ color: 0xb4281e, metalness: 0.55, roughness: 0.35 });
  const rim = new THREE.Mesh(rimGeo, gold);

  const faceR = R - B - 0.01;
  const faceMat = new THREE.MeshStandardMaterial({ map: faceTexture, metalness: 0.25, roughness: 0.38 });
  const front = new THREE.Mesh(new THREE.CircleGeometry(faceR, 128), faceMat);
  front.position.z = T / 2 + 0.0005;
  const back = new THREE.Mesh(new THREE.CircleGeometry(faceR, 128), faceMat);
  back.rotation.y = Math.PI;               // faces backwards, reads the right way round
  back.position.z = -T / 2 - 0.0005;

  // a thin red lip around each face
  const lipGeo = new THREE.RingGeometry(faceR - 0.012, R - B + 0.004, 128);
  const lipF = new THREE.Mesh(lipGeo, lipMat); lipF.position.z = T / 2 + 0.001;
  const lipB = new THREE.Mesh(lipGeo, lipMat); lipB.rotation.y = Math.PI; lipB.position.z = -T / 2 - 0.001;

  const coin = new THREE.Group();
  coin.add(rim, front, back, lipF, lipB);
  const spinner = new THREE.Group();
  spinner.add(coin);
  const tilt = new THREE.Group();
  tilt.rotation.x = 0.16;
  tilt.rotation.z = -0.05;
  tilt.add(spinner);
  scene.add(tilt);

  // ---- light ----
  scene.add(new THREE.AmbientLight(0xfff3dc, 0.35));
  const key = new THREE.DirectionalLight(0xfff3dc, 1.6);
  key.position.set(-2.5, 3, 4);
  scene.add(key);
  const sweep = new THREE.DirectionalLight(0xffffff, 1.2); // moves across the face
  scene.add(sweep);

  container.appendChild(canvas);

  function resize() {
    const r = canvas.getBoundingClientRect();
    const w = Math.max(1, Math.round(r.width)), h = Math.max(1, Math.round(r.height));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  }
  resize();
  if ("ResizeObserver" in window) new ResizeObserver(resize).observe(container);
  else window.addEventListener("resize", resize);

  const turnSeconds = reduced ? 40 : 6;
  const t0 = performance.now();
  canvas.style.opacity = "0";
  canvas.style.transition = "opacity 1.2s ease";
  let first = true;
  function frame(now) {
    const t = (now - t0) / 1000;
    spinner.rotation.y = (t / turnSeconds) * Math.PI * 2;
    sweep.position.set(Math.sin(t * 0.9) * 4, 1.5, 3);
    renderer.render(scene, camera);
    if (first) { first = false; requestAnimationFrame(() => { canvas.style.opacity = "1"; }); }
    requestAnimationFrame(frame);
  }
  try {
    renderer.render(scene, camera);
  } catch (e) {
    canvas.remove();
    return false;
  }
  requestAnimationFrame(frame);
  return true;
}
