// Post-processing (v8.9.2, flag `post`): the frame is drawn into an offscreen half-float target, then
//   bloom   bright parts (lamps, panes, beams, lit windows, glowing cores) are blurred down a mip chain and added back,
//           so light bleeds past its edges into soft halos instead of stopping at a hard flat edge
//   grade   the whole frame is pushed toward the art direction: teal-black shadows, amber-gold light, a gentle contrast
//           curve, slightly less saturated midtones, a vignette, and a little dither against banding
// Usage: const post = createPost(renderer); post.setSize(w, h) on resize; post.begin() before the scene renders
// (renders then land in the target), post.end() after them to draw the result to the canvas.
// No three.js add-ons: a handful of full-screen shader passes.
import * as THREE from 'three';

export const POST = {
  threshold: 0.85,     // luminance where bloom starts (soft knee below it): lamps, panes, windows, beams; not lit ground
  knee: 0.12,
  strength: 1.6,       // how much bloom is added back (it saturates in the composite)
  radius: 1.0,         // how far the wide levels reach (0..1: weight of the outer mips)
  levels: 6,
  shadowTint: [0.035, 0.075, 0.08],   // added in the shadows (teal)
  lightTint: [1.06, 0.97, 0.82],      // multiplied into the highlights (amber)
  contrast: 0.2,
  saturation: 0.84,
  vignette: 0.4,
  exposure: 1.0,
  encode: false,       // PTR harbour test only: encode the linear scene to sRGB before the grade (the game's own shaders
                       // are authored for linear-to-screen, so the game leaves this off)
};

const VERT = /* glsl */`
varying vec2 vUv;
void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uThreshold, uKnee;
varying vec2 vUv;
void main() {
  // 4-tap box downsample, then a soft-knee threshold on luminance
  vec3 c = 0.25 * (texture2D(tSrc, vUv + uTexel * vec2(-0.5, -0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, -0.5)).rgb
                 + texture2D(tSrc, vUv + uTexel * vec2(-0.5, 0.5)).rgb + texture2D(tSrc, vUv + uTexel * vec2(0.5, 0.5)).rgb);
  // one bad pixel (NaN / inf from any shader) would smear across the whole screen through the blur: drop it here
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  c = clamp(c, 0.0, 16.0);
  // luminance, not the brightest channel: saturated lit ground (deep yellow) stays under it, near-white sources go over
  float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}`;

const DOWN = /* glsl */`
uniform sampler2D tSrc; uniform vec2 uTexel;
varying vec2 vUv;
void main() {
  // 13-tap downsample (the usual "dual filter" pattern): smooth, no shimmer on small bright things
  vec2 t = uTexel;
  vec3 a = texture2D(tSrc, vUv + t * vec2(-2.0, -2.0)).rgb, b = texture2D(tSrc, vUv + t * vec2(0.0, -2.0)).rgb, c = texture2D(tSrc, vUv + t * vec2(2.0, -2.0)).rgb;
  vec3 d = texture2D(tSrc, vUv + t * vec2(-2.0, 0.0)).rgb, e = texture2D(tSrc, vUv).rgb, f = texture2D(tSrc, vUv + t * vec2(2.0, 0.0)).rgb;
  vec3 g = texture2D(tSrc, vUv + t * vec2(-2.0, 2.0)).rgb, h = texture2D(tSrc, vUv + t * vec2(0.0, 2.0)).rgb, i = texture2D(tSrc, vUv + t * vec2(2.0, 2.0)).rgb;
  vec3 j = texture2D(tSrc, vUv + t * vec2(-1.0, -1.0)).rgb, k = texture2D(tSrc, vUv + t * vec2(1.0, -1.0)).rgb;
  vec3 l = texture2D(tSrc, vUv + t * vec2(-1.0, 1.0)).rgb, m = texture2D(tSrc, vUv + t * vec2(1.0, 1.0)).rgb;
  vec3 o = e * 0.125 + (a + c + g + i) * 0.03125 + (b + d + f + h) * 0.0625 + (j + k + l + m) * 0.125;
  gl_FragColor = vec4(o, 1.0);
}`;

const UP = /* glsl */`
uniform sampler2D tSrc; uniform sampler2D tAdd; uniform vec2 uTexel; uniform float uMix;
varying vec2 vUv;
void main() {
  // 9-tap tent upsample of the smaller level, added onto this level
  vec2 t = uTexel;
  vec3 s = texture2D(tSrc, vUv).rgb * 4.0;
  s += (texture2D(tSrc, vUv + t * vec2(-1.0, 0.0)).rgb + texture2D(tSrc, vUv + t * vec2(1.0, 0.0)).rgb
      + texture2D(tSrc, vUv + t * vec2(0.0, -1.0)).rgb + texture2D(tSrc, vUv + t * vec2(0.0, 1.0)).rgb) * 2.0;
  s += texture2D(tSrc, vUv + t * vec2(-1.0, -1.0)).rgb + texture2D(tSrc, vUv + t * vec2(1.0, -1.0)).rgb
     + texture2D(tSrc, vUv + t * vec2(-1.0, 1.0)).rgb + texture2D(tSrc, vUv + t * vec2(1.0, 1.0)).rgb;
  gl_FragColor = vec4(texture2D(tAdd, vUv).rgb + s / 16.0 * uMix, 1.0);
}`;

const COMPOSE = /* glsl */`
uniform sampler2D tScene; uniform sampler2D tBloom; uniform float uStrength, uContrast, uSat, uVignette, uExposure, uTime, uEncode;
uniform vec3 uShadow, uLight; uniform vec2 uRes;
varying vec2 vUv;
float hash(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233)) + uTime) * 43758.5453); }
void main() {
  vec3 c = texture2D(tScene, vUv).rgb * uExposure;
  if (any(isnan(c)) || any(isinf(c))) c = vec3(0.0);
  // bloom saturates: a big bright area (a beamed enemy, the Hearth flame) gets a halo, not a white-out over the thing itself
  vec3 b = texture2D(tBloom, vUv).rgb * uStrength;
  c += b / (1.0 + b * 1.4);
  if (uEncode > 0.5) c = mix(c * 12.92, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
  // soft shoulder so stacked bloom rolls off instead of clipping to flat white
  c = c / (1.0 + max(vec3(0.0), c - 0.85) * 0.6);
  float l = dot(c, vec3(0.299, 0.587, 0.114));
  // split tone: teal lifted into the shadows, amber pressed into the light
  float sh = 1.0 - smoothstep(0.0, 0.35, l), hi = smoothstep(0.25, 0.9, l);
  c += uShadow * sh;
  c *= mix(vec3(1.0), uLight, hi);
  // contrast S-curve round mid-grey, then midtone saturation
  c = mix(c, c * c * (3.0 - 2.0 * c), uContrast);
  l = dot(c, vec3(0.299, 0.587, 0.114));
  c = mix(vec3(l), c, mix(uSat, 1.0, hi * 0.35));
  // vignette (wider than tall)
  vec2 q = (vUv - 0.5) * vec2(uRes.x / uRes.y, 1.0) * 0.9;
  c *= 1.0 - uVignette * smoothstep(0.35, 1.05, dot(q, q) * 1.6);
  c += (hash(vUv * uRes) - 0.5) / 255.0;
  gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

function pass(frag, uniforms) {
  return new THREE.ShaderMaterial({ vertexShader: VERT, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });
}

export function createPost(renderer) {
  const type = THREE.HalfFloatType;
  const scene = new THREE.WebGLRenderTarget(1, 1, { type, samples: 4, depthBuffer: true });
  const down = [], up = [];
  for (let i = 0; i < POST.levels; i++) {
    down.push(new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
    up.push(new THREE.WebGLRenderTarget(1, 1, { type, depthBuffer: false }));
  }
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  const qScene = new THREE.Scene(); qScene.add(quad);
  const qCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const tex = () => ({ value: null }), v2 = () => ({ value: new THREE.Vector2() });
  const mBright = pass(BRIGHT, { tSrc: tex(), uTexel: v2(), uThreshold: { value: 0 }, uKnee: { value: 0 } });
  const mDown = pass(DOWN, { tSrc: tex(), uTexel: v2() });
  const mUp = pass(UP, { tSrc: tex(), tAdd: tex(), uTexel: v2(), uMix: { value: 1 } });
  const mComp = pass(COMPOSE, { tScene: tex(), tBloom: tex(), uStrength: { value: 0 }, uContrast: { value: 0 }, uSat: { value: 1 }, uVignette: { value: 0 },
    uExposure: { value: 1 }, uTime: { value: 0 }, uEncode: { value: 0 }, uShadow: { value: new THREE.Vector3() }, uLight: { value: new THREE.Vector3() }, uRes: v2() });
  let W = 1, Hh = 1, t = 0;

  function draw(mat, target) {
    quad.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(qScene, qCam);
  }

  return {
    target: scene,
    setSize(w, h) {
      const pr = renderer.getPixelRatio();
      W = Math.max(1, Math.round(w * pr)); Hh = Math.max(1, Math.round(h * pr));
      scene.setSize(W, Hh);
      let dw = W >> 1, dh = Hh >> 1;
      for (let i = 0; i < POST.levels; i++) { down[i].setSize(Math.max(1, dw), Math.max(1, dh)); up[i].setSize(Math.max(1, dw), Math.max(1, dh)); dw >>= 1; dh >>= 1; }
    },
    begin() {
      renderer.setRenderTarget(scene);
    },
    end() {
      t = (t + 1) % 1000;
      // bright pass at half size, then down the chain
      mBright.uniforms.tSrc.value = scene.texture; mBright.uniforms.uTexel.value.set(1 / W, 1 / Hh);
      mBright.uniforms.uThreshold.value = POST.threshold; mBright.uniforms.uKnee.value = POST.knee;
      draw(mBright, down[0]);
      for (let i = 1; i < POST.levels; i++) {
        mDown.uniforms.tSrc.value = down[i - 1].texture;
        mDown.uniforms.uTexel.value.set(1 / down[i - 1].width, 1 / down[i - 1].height);
        draw(mDown, down[i]);
      }
      // back up: each level gets the blurred smaller one added (the outer ones weighted by radius)
      let src = down[POST.levels - 1];
      for (let i = POST.levels - 2; i >= 0; i--) {
        mUp.uniforms.tSrc.value = src.texture; mUp.uniforms.tAdd.value = down[i].texture;
        mUp.uniforms.uTexel.value.set(1 / src.width, 1 / src.height);
        mUp.uniforms.uMix.value = 0.55 + 0.45 * POST.radius;
        draw(mUp, up[i]);
        src = up[i];
      }
      const u = mComp.uniforms;
      u.tScene.value = scene.texture; u.tBloom.value = src.texture;
      u.uStrength.value = POST.strength; u.uContrast.value = POST.contrast; u.uSat.value = POST.saturation;
      u.uVignette.value = POST.vignette; u.uExposure.value = POST.exposure; u.uTime.value = t; u.uEncode.value = POST.encode ? 1 : 0;
      u.uShadow.value.set(...POST.shadowTint); u.uLight.value.set(...POST.lightTint); u.uRes.value.set(W, Hh);
      draw(mComp, null);
    },
  };
}
