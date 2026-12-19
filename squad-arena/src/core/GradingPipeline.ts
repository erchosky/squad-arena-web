import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import type { WorldThemeId } from '../world/SceneMapLoader';

const LUT_FILE_BY_SCENE: Record<WorldThemeId | 'plaza', string> = {
  plaza: 'Squad_LUX_Plaza.png',
  grasslands: 'Squad_LUX_Grassland.png',
  desert: 'Squad_LUX_Desert.png',
  beach: 'Squad_LUX_Beach.png',
  citadel: 'Squad_LUX_Citadel.png',
  snowpeak: 'Squad_LUX_SnowPeak.png',
  lava: 'Squad_LUX_Lava.png',
  spooky: 'Squad_LUX_Spookytown.png',
};

const SupercellLUTShader = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    tLut: { value: null as THREE.Texture | null },
    uHasLut: { value: 0.0 },
    uIntensity: { value: 0.52 },
    uExposure: { value: 0.75 },
    // Hero showcase: plain three.js ACES over a flat backdrop, without the world LUT.
    uShowcase: { value: 0.0 },
    uBackdrop: { value: new THREE.Color() },
    uShowcaseExposure: { value: 1.12 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform sampler2D tLut;
    uniform float uHasLut;
    uniform float uIntensity;
    uniform float uExposure;
    uniform float uShowcase;
    uniform vec3 uBackdrop;
    uniform float uShowcaseExposure;
    varying vec2 vUv;

    vec3 acesFilm(vec3 x) {
      const float a = 2.51;
      const float b = 0.03;
      const float c = 2.43;
      const float d = 0.59;
      const float e = 0.14;
      return clamp((x * (a * x + b)) / (x * (c * x + d) + e), 0.0, 1.0);
    }

    // Same fit as three.js ACESFilmicToneMapping, which the showcase used when it drew straight to the canvas.
    vec3 acesThree(vec3 color) {
      const mat3 inputMat = mat3(0.59719, 0.07600, 0.02840, 0.35458, 0.90834, 0.13383, 0.04823, 0.01566, 0.83777);
      const mat3 outputMat = mat3(1.60475, -0.10208, -0.00327, -0.53108, 1.10813, -0.07276, -0.07367, -0.00605, 1.07602);
      color = inputMat * (color * uShowcaseExposure / 0.6);
      vec3 a = color * (color + 0.0245786) - 0.000090537;
      vec3 b = color * (0.983729 * color + 0.4329510) + 0.238081;
      return clamp(outputMat * (a / b), 0.0, 1.0);
    }

    vec3 linearToSrgb(vec3 c) {
      vec3 cl = clamp(c, 0.0, 1.0);
      return mix(cl * 12.92, pow(cl, vec3(1.0 / 2.4)) * 1.055 - 0.055, step(vec3(0.0031308), cl));
    }

    // Exact 256x16 horizontal 16x16x16 3D LUT strip lookup (Supercell Squad_LUX_*.png)
    vec3 sampleLut256x16(vec3 srgbColor) {
      vec3 c = clamp(srgbColor, 0.0, 1.0);
      float blueSlice = c.b * 15.0;
      float slice0 = floor(blueSlice);
      float slice1 = min(15.0, slice0 + 1.0);
      float frac = blueSlice - slice0;

      float uOff = (0.5 + c.r * 15.0) / 256.0;
      float v = 1.0 - (0.5 + c.g * 15.0) / 16.0;

      vec3 col0 = texture2D(tLut, vec2(slice0 / 16.0 + uOff, v)).rgb;
      vec3 col1 = texture2D(tLut, vec2(slice1 / 16.0 + uOff, v)).rgb;
      return mix(col0, col1, frac);
    }

    void main() {
      vec4 texel = texture2D(tDiffuse, vUv);
      if (uShowcase > 0.5) {
        vec3 lit = linearToSrgb(acesThree(max(texel.rgb, vec3(0.0)) / max(texel.a, 0.001)));
        gl_FragColor = vec4(mix(uBackdrop, lit, clamp(texel.a, 0.0, 1.0)), 1.0);
        return;
      }
      vec3 lin = max(texel.rgb, vec3(0.0)) * uExposure;
      // Smooth ACES Filmic roll-off -> accurate sRGB -> official Supercell LUT blend
      vec3 mapped = acesFilm(lin);
      vec3 srgb = linearToSrgb(mapped);
      if (uHasLut > 0.5) {
        vec3 graded = sampleLut256x16(srgb);
        srgb = mix(srgb, graded, uIntensity);
      }
      // Subtle Supercell toybox vibrancy lift (protects skin & highlights from clipping)
      float luma = dot(srgb, vec3(0.2126, 0.7152, 0.0722));
      srgb = clamp(mix(vec3(luma), srgb, 1.04), 0.0, 1.0);
      gl_FragColor = vec4(srgb, texel.a);
    }
  `,
};

export class GradingPipeline {
  private readonly composer: EffectComposer;
  private readonly lutPass: ShaderPass;
  private readonly scenePass: RenderPass;
  private readonly loader = new THREE.TextureLoader();
  private readonly lutCache = new Map<string, THREE.Texture>();
  private readonly pending = new Set<string>();
  private disposed = false;
  private activeKey = '';

  constructor(
    renderer: THREE.WebGLRenderer,
    scene: THREE.Scene,
    camera: THREE.Camera,
  ) {
    const rt = new THREE.WebGLRenderTarget(1, 1, {
      type: THREE.HalfFloatType,
      samples: 4,
    });
    this.composer = new EffectComposer(renderer, rt);
    this.scenePass = new RenderPass(scene, camera);
    this.composer.addPass(this.scenePass);
    this.lutPass = new ShaderPass(SupercellLUTShader);
    this.composer.addPass(this.lutPass);
  }

  setSceneGrading(key: WorldThemeId | 'plaza'): void {
    if (this.disposed || (this.activeKey === key && this.lutCache.has(key))) return;
    this.activeKey = key;
    this.lutPass.uniforms.uHasLut.value = 0;

    const cached = this.lutCache.get(key);
    if (cached) {
      this.lutPass.uniforms.tLut.value = cached;
      this.lutPass.uniforms.uHasLut.value = 1.0;
      return;
    }

    if (this.pending.has(key)) return;
    this.pending.add(key);
    const file = LUT_FILE_BY_SCENE[key] ?? LUT_FILE_BY_SCENE.grasslands;
    this.loader.load(
      `/local-assets/grading/${file}`,
      (tex) => {
        this.pending.delete(key);
        if (this.disposed) {
          tex.dispose();
          return;
        }
        tex.minFilter = THREE.LinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.generateMipmaps = false;
        // LUT samples already represent display values. GPU sRGB decoding would darken them twice.
        tex.colorSpace = THREE.NoColorSpace;
        tex.needsUpdate = true;
        this.lutCache.set(key, tex);
        if (this.activeKey === key) {
          this.lutPass.uniforms.tLut.value = tex;
          this.lutPass.uniforms.uHasLut.value = 1.0;
        }
      },
      undefined,
      () => {
        this.pending.delete(key);
        if (!this.disposed && this.activeKey === key) this.lutPass.uniforms.uHasLut.value = 0;
      },
    );
  }

  /** Flat backdrop colour (sRGB) for the hero showcase, or null for the graded 3D world. */
  setShowcase(backdrop: string | null): void {
    this.lutPass.uniforms.uShowcase.value = backdrop ? 1 : 0;
    this.scenePass.clearAlpha = backdrop ? 0 : null;
    if (backdrop) (this.lutPass.uniforms.uBackdrop.value as THREE.Color).setStyle(backdrop, THREE.LinearSRGBColorSpace);
  }

  resize(width: number, height: number, dpr: number): void {
    // PERF: on high-DPI buffers 4x MSAA cost ~40% of GPU frame time for little visible gain; 2x is plenty.
    const samples = dpr >= 1.75 ? 2 : 4;
    const rt1 = this.composer.renderTarget1;
    const rt2 = this.composer.renderTarget2;
    if (rt1.samples !== samples) {
      rt1.samples = samples;
      rt2.samples = samples;
      rt1.dispose();
      rt2.dispose();
    }
    this.composer.setPixelRatio(dpr);
    this.composer.setSize(width, height);
  }

  render(): void {
    this.composer.render();
  }

  dispose(): void {
    this.disposed = true;
    for (const tex of this.lutCache.values()) tex.dispose();
    this.lutCache.clear();
    this.lutPass.dispose();
    this.composer.dispose();
  }
}
