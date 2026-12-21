// ===== 軽量ポストプロセス（ブルーム／ビネット／粒子感）=====
// EffectComposer アドオンが無いので、レンダーターゲット往復で自前実装。
import * as THREE from 'three';

const QUAD_VS = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }`;

const BRIGHT_FS = `
varying vec2 vUv; uniform sampler2D tSrc; uniform float uThreshold; uniform float uKnee;
void main(){
  vec3 c = texture2D(tSrc, vUv).rgb;
  float l = max(c.r, max(c.g, c.b));
  float soft = clamp(l - uThreshold + uKnee, 0.0, 2.0 * uKnee);
  soft = soft * soft / (4.0 * uKnee + 1e-4);
  float w = max(soft, l - uThreshold) / max(l, 1e-4);
  gl_FragColor = vec4(c * w, 1.0);
}`;

const BLUR_FS = `
varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uDir;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb * 0.227;
  s += (texture2D(tSrc, vUv + uDir * 1.3846).rgb + texture2D(tSrc, vUv - uDir * 1.3846).rgb) * 0.316;
  s += (texture2D(tSrc, vUv + uDir * 3.2308).rgb + texture2D(tSrc, vUv - uDir * 3.2308).rgb) * 0.070;
  gl_FragColor = vec4(s, 1.0);
}`;

const FINAL_FS = `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tBloom;
uniform float uBloom; uniform float uVignette; uniform float uGrain; uniform float uTime;
uniform float uExposure; uniform float uAberr; uniform float uSat; uniform float uContrast;
void main(){
  vec2 uv = vUv;
  vec2 d = uv - 0.5;
  float r2 = dot(d, d);
  // 軽い色収差（画面端のみ）
  float ab = uAberr * r2 * 0.012;
  vec3 col;
  col.r = texture2D(tScene, uv + d * ab).r;
  col.g = texture2D(tScene, uv).g;
  col.b = texture2D(tScene, uv - d * ab).b;
  vec3 bloom = texture2D(tBloom, uv).rgb;
  col += bloom * uBloom;
  col *= uExposure;
  // 彩度・コントラスト（少し深みのある写りに）
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(vec3(lum), col, uSat);
  col = (col - 0.5) * uContrast + 0.5;
  // ビネット
  float v = smoothstep(0.95, 0.25, r2 * 1.7);
  col *= mix(1.0, v, uVignette);
  // 粒子（フィルムグレイン）
  float n = fract(sin(dot(uv * vec2(1.0, 1.3) + uTime * 0.37, vec2(12.9898, 78.233))) * 43758.5453);
  col += (n - 0.5) * uGrain;
  gl_FragColor = vec4(max(col, 0.0), 1.0);
  #include <colorspace_fragment>
}`;

export class PostFX {
  constructor(renderer) {
    this.renderer = renderer;
    this.enabled = true;
    // アニメ調の色のり（彩度・コントラストを上げ、トリオン発光のブルームを強めに）
    this.params = { bloom: 0.78, threshold: 0.66, knee: 0.28, vignette: 0.42, grain: 0.01, exposure: 1.0, aberr: 0.8, sat: 1.15, contrast: 1.07 };
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.quad.frustumCulled = false;
    this.qcam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.matBright = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uThreshold: { value: 0.72 }, uKnee: { value: 0.28 } },
      vertexShader: QUAD_VS, fragmentShader: BRIGHT_FS, depthTest: false, depthWrite: false,
    });
    this.matBlur = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
    });
    this.matFinal = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tBloom: { value: null },
        uBloom: { value: 0.55 }, uVignette: { value: 0.55 }, uGrain: { value: 0.02 }, uTime: { value: 0 },
        uExposure: { value: 1.0 }, uAberr: { value: 1.0 }, uSat: { value: 1.1 }, uContrast: { value: 1.06 },
      },
      vertexShader: QUAD_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
    });
    const rtOpt = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: true };
    this.rtScene = new THREE.WebGLRenderTarget(1, 1, { ...rtOpt, samples: 4 });
    const rtB = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, rtB);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, rtB);
    this.rtC = new THREE.WebGLRenderTarget(1, 1, rtB);
    this._w = 1; this._h = 1;
  }

  setSize(w, h, pr = 1) {
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    if (W === this._w && H === this._h) return;
    this._w = W; this._h = H;
    this.rtScene.setSize(W, H);
    const hw = Math.max(2, W >> 1), hh = Math.max(2, H >> 1);
    this.rtA.setSize(hw, hh); this.rtB.setSize(hw, hh); this.rtC.setSize(hw >> 1, hh >> 1);
  }

  setSamples(n) {
    if (this.rtScene.samples === n) return;
    const w = this.rtScene.width, h = this.rtScene.height;
    this.rtScene.dispose();
    this.rtScene = new THREE.WebGLRenderTarget(Math.max(2, w), Math.max(2, h), {
      minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: true, samples: n,
    });
  }

  _pass(mat, target) {
    const r = this.renderer;
    this.quad.material = mat;
    r.setRenderTarget(target);
    if (target === null) { r.autoClear = false; r.clear(); r.autoClear = true; }
    r.render(this.quad, this.qcam);
  }

  render(scene, camera, time = 0) {
    const r = this.renderer;
    if (!this.enabled) {
      r.setRenderTarget(null);
      r.render(scene, camera);
      return;
    }
    r.setRenderTarget(this.rtScene);
    r.render(scene, camera);

    // ブルーム
    if (this.params.bloom > 0.001) {
      this.matBright.uniforms.tSrc.value = this.rtScene.texture;
      this.matBright.uniforms.uThreshold.value = this.params.threshold;
      this.matBright.uniforms.uKnee.value = this.params.knee;
      this._pass(this.matBright, this.rtA);
      // 2段階ブラー
      this.matBlur.uniforms.tSrc.value = this.rtA.texture;
      this.matBlur.uniforms.uDir.value.set(1 / this.rtA.width, 0);
      this._pass(this.matBlur, this.rtB);
      this.matBlur.uniforms.tSrc.value = this.rtB.texture;
      this.matBlur.uniforms.uDir.value.set(0, 1 / this.rtA.height);
      this._pass(this.matBlur, this.rtC);
      this.matBlur.uniforms.tSrc.value = this.rtC.texture;
      this.matBlur.uniforms.uDir.value.set(1.6 / this.rtA.width, 0);
      this._pass(this.matBlur, this.rtB);
      this.matBlur.uniforms.tSrc.value = this.rtB.texture;
      this.matBlur.uniforms.uDir.value.set(0, 1.6 / this.rtA.height);
      this._pass(this.matBlur, this.rtC);
    }
    const f = this.matFinal.uniforms;
    f.tScene.value = this.rtScene.texture;
    f.tBloom.value = this.rtC.texture;
    f.uBloom.value = this.params.bloom;
    f.uVignette.value = this.params.vignette;
    f.uGrain.value = this.params.grain;
    f.uExposure.value = this.params.exposure;
    f.uAberr.value = this.params.aberr;
    f.uSat.value = this.params.sat === undefined ? 1.1 : this.params.sat;
    f.uContrast.value = this.params.contrast === undefined ? 1.06 : this.params.contrast;
    f.uTime.value = time;
    this._pass(this.matFinal, null);
  }

  dispose() {
    this.rtScene.dispose(); this.rtA.dispose(); this.rtB.dispose(); this.rtC.dispose();
    this.matBright.dispose(); this.matBlur.dispose(); this.matFinal.dispose();
  }
}
