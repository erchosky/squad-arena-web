import * as THREE from 'three';

/** Shared by every animated surface; the engine moves them once per frame. */
const uTime = { value: 0 };
const uWalker = { value: new THREE.Vector2(1e4, 1e4) };

/** Advances water and wind, and says where the player's squad is so the tall grass opens up around it. */
export function updateAmbient(dt: number, walker: { x: number; z: number } | null): void {
  uTime.value = (uTime.value + dt) % 3600;
  if (walker) uWalker.value.set(walker.x, walker.z);
  else uWalker.value.set(1e4, 1e4);
}

/** One texel per tile, smoothed: 0.5 is exactly the shoreline. */
export function waterMask(water: boolean[][]): THREE.DataTexture {
  const height = water.length;
  const width = water[0].length;
  const data = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data[y * width + x] = water[y][x] ? 255 : 0;
  const texture = new THREE.DataTexture(data, width, height, THREE.RedFormat);
  texture.magFilter = texture.minFilter = THREE.LinearFilter;
  texture.unpackAlignment = 1;
  texture.needsUpdate = true;
  return texture;
}

/**
 * Cartoon ripples and foam rolling onto the shore, drawn by the ground's own material: no extra draw call.
 * Without a mask the whole surface is water.
 */
export function animateWater(
  material: THREE.MeshStandardMaterial, opts: { worldSize?: number; mask?: THREE.DataTexture; lava?: boolean } = {},
): void {
  const { mask, lava = false, worldSize = 1 } = opts;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, {
      uTime, uMask: { value: mask ?? null }, uWorldSize: { value: worldSize },
      uGlint: { value: new THREE.Color(lava ? '#ffe27a' : '#d6fbff') },
    });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vGround;')
      .replace('#include <project_vertex>', '#include <project_vertex>\nvGround = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
        varying vec2 vGround;
        uniform float uTime;
        uniform float uWorldSize;
        uniform vec3 uGlint;
        ${mask ? 'uniform sampler2D uMask;' : ''}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
        {
          float depth = ${mask ? 'texture2D(uMask, vGround / uWorldSize + 0.5).r' : '1.0'};
          if (depth > 0.5) {
            float t = uTime * ${lava ? '0.45' : '1.0'};
            vec2 p = vGround;
            vec2 q = p * 0.95 + 0.75 * vec2(sin(p.y * 0.83 + t * 0.7), cos(p.x * 0.71 - t * 0.6));
            q += 0.35 * vec2(sin(q.y * 1.9 - t * 0.9), cos(q.x * 1.7 + t * 0.8));
            // Thin bright cells, thicker in some places than in others.
            float cell = abs(sin(q.x) * sin(q.y));
            float width = 0.05 + 0.045 * sin(p.x * 0.31 + p.y * 0.27 + t * 0.3);
            float soft = max(fwidth(cell), 0.012);
            float ripple = 1.0 - smoothstep(width, width + soft * 2.0, cell);
            float shore = 1.0 - smoothstep(0.5, 0.95, depth);
            // A line of foam that rolls in, breaks and starts again.
            float wobble = 0.05 * sin(p.x * 1.7 + p.y * 1.3 + t);
            float front = fract(t * 0.22 + sin(p.x * 0.23 + p.y * 0.19) * 0.35);
            float foam = 1.0 - smoothstep(0.025, 0.055, abs(depth - 0.5 - (1.0 - front) * 0.34 + wobble));
            foam *= smoothstep(0.0, 0.25, front) * (1.0 - smoothstep(0.75, 1.0, front));
            float inside = smoothstep(0.5, 0.56, depth);
            diffuseColor.rgb = mix(diffuseColor.rgb, uGlint, inside * (ripple * (0.2 + 0.12 * shore) + foam * ${mask ? '0.55' : '0.0'}));
          }
        }`);
  };
  material.customProgramCacheKey = () => `water-${mask ? 1 : 0}-${lava ? 1 : 0}`;
}

const windy = new Map<THREE.Material, THREE.Material>();

/** A copy of a foliage material that sways in the breeze and bends away from the player's squad. */
export function inTheWind(source: THREE.Material): THREE.Material {
  const known = windy.get(source);
  if (known) return known;
  const material = source.clone();
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, { uTime, uWalker });
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uTime;\nuniform vec2 uWalker;')
      .replace('#include <begin_vertex>', `#include <begin_vertex>
        #ifdef USE_INSTANCING
        {
          vec2 root = instanceMatrix[3].xz;
          float h = clamp(position.y, 0.0, 1.2); // models are baked one unit tall
          float gust = sin(uTime * 1.5 + root.x * 0.32 + root.y * 0.24) * 0.7 + sin(uTime * 3.1 + root.x * 1.1) * 0.3;
          vec2 away = root - uWalker;
          float near = 1.0 - smoothstep(0.7, 2.7, length(away));
          transformed.xz += h * h * (vec2(0.1, 0.04) * gust * (1.0 - near) + normalize(away + 0.001) * near * 0.42);
          transformed.y *= 1.0 - 0.28 * near;
        }
        #endif`);
  };
  material.customProgramCacheKey = () => 'wind';
  windy.set(source, material);
  return material;
}

/** One annulus for the storm. Both the gameplay boundary and the moving trim use
 * the same world-space radius. The transparent interior is never shaded. */
export function stormRing(outer: number) {
  const uRadius = { value: outer * .52 };
  const geometry = new THREE.RingGeometry(1, 2, 128);
  geometry.boundingSphere = new THREE.Sphere(new THREE.Vector3(), outer);
  const material = new THREE.ShaderMaterial({
    uniforms: { uRadius, uTime, uOuter: { value: outer } },
    transparent: true,
    depthWrite: false,
    vertexShader: `
      uniform float uRadius, uOuter;
      varying vec2 vGround;
      void main() {
        vec2 p = position.xy;
        vGround = normalize(p) * (length(p) < 1.5 ? uRadius - .22 : uOuter);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(vGround, 0., 1.);
      }`,
    fragmentShader: `
      uniform float uRadius, uTime;
      varying vec2 vGround;
      void main() {
        float d = length(vGround) - uRadius;
        vec4 tint = vec4(.19, .024, .37, .44);
        if (d < 1.65) {
          float a = atan(vGround.y, vGround.x);
          float wave = sin(48. * a + uTime * 2.4);
          float braid = 1. - smoothstep(.042, .105, abs(abs(d - .39) - abs(wave) * .17));
          float edge = 1. - smoothstep(.045, .12, abs(d));
          float pulse = .5 + .5 * sin(a * 12. - uTime * 2.4);
          vec3 purple = mix(vec3(.22,.009,.39), vec3(.79,.055,.86), braid);
          purple = mix(purple, vec3(1.,.55 + pulse*.38,1.), edge);
          float opacity = smoothstep(-.12, -.04, d) * (.8 + .17 * edge);
          tint = mix(vec4(purple, opacity), tint, smoothstep(.59, 1.64, d));
        }
        gl_FragColor = tint;
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const vineWall = new THREE.Mesh(geometry, material);
  vineWall.rotation.x = -Math.PI / 2;
  return { vineWall, setVineRadius: (r: number) => { uRadius.value = Math.max(9, r); } };
}
