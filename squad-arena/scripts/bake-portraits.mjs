// Renders the hero pictures used in cards and menus (public/portraits/*.webp) from the 3D models.
// Needs the dev server: npm run dev, then npm run bake-portraits. Run it again after changing a model.
import { chromium } from '@playwright/test';
import { mkdirSync, writeFileSync } from 'node:fs';

const HEROES = {
  shelly: '#38bdf8',
  archer: '#38bdf8',
  mavis: '#38bdf8',
  trader: '#38bdf8',
  wizard: '#fb923c',
  icewizard: '#fb923c',
  bandit: '#fb923c',
  bea: '#fb923c',
  battlehealer: '#c084fc',
  max: '#c084fc',
  ruffs: '#c084fc',
  leon: '#c084fc',
  bo: '#38bdf8',
  heavy: '#38bdf8',
  poco: '#38bdf8',
  nita: '#fb923c',
  jessie: '#fb923c',
  penny: '#fb923c',
  tank: '#fb923c',
  mortis: '#c084fc',
  miner: '#fb923c',
  pam: '#fb923c',
  frank: '#fb923c',
  royaleking: '#c084fc',
  drt: '#c084fc',
  optimus: '#c084fc',
  elita: '#c084fc',
};

const base = process.env.URL ?? 'http://127.0.0.1:5173';
const browser = await chromium.launch({ channel: 'chrome' });
const page = await browser.newPage();
await page.goto(base);
const pictures = await page.evaluate(async (heroes) => {
  const { AssetLibrary } = await import('/src/world/AssetLibrary.ts');
  const source = await (await fetch('/src/world/AssetLibrary.ts')).text();
  const THREE = await import(source.match(/from "(\/node_modules\/\.vite\/deps\/three\.js[^"]*)"/)[1]);
  const size = 256; // cards show them at up to 118 CSS px on 2x screens
  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
  renderer.setSize(size, size);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 30);
  camera.position.set(0, 1.45, 3.6);
  camera.lookAt(0, 1.15, 0);
  const out = {};
  for (const [id, background] of Object.entries(heroes)) {
    await AssetLibrary.load(id);
    const hero = AssetLibrary.instantiate(id, 2.0);
    const scene = new THREE.Scene();
    scene.background = new THREE.Color(background);
    scene.add(new THREE.HemisphereLight('#ffffff', '#334155', 1.65));
    const key = new THREE.DirectionalLight('#fff8dc', 2.2);
    key.position.set(2.5, 4.5, 4);
    scene.add(key);
    const mixer = new THREE.AnimationMixer(hero.clonedScene);
    mixer.clipAction(AssetLibrary.getHeroAnimations(id).idle).play();
    mixer.update(0);
    hero.root.rotation.y = 0.25;
    scene.add(hero.root);
    renderer.render(scene, camera);
    out[id] = renderer.domElement.toDataURL('image/webp', 0.96).split(',')[1];
  }
  return out;
}, HEROES);
mkdirSync('public/portraits', { recursive: true });
for (const [id, data] of Object.entries(pictures)) writeFileSync(`public/portraits/${id}.webp`, Buffer.from(data, 'base64'));
console.log(`${Object.keys(pictures).length} portraits written`);
await browser.close();
