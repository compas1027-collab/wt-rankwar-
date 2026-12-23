// ===== 軽量ポストプロセス（ブルーム／接地影SSAO／ビネット／粒子感）=====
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

// 深度バッファから作る簡易SSAO（接地影）。高画質・中画質のみ。
const AO_FS = `
varying vec2 vUv;
uniform sampler2D tDepth;
uniform float uNear; uniform float uFar; uniform float uTanHalf; uniform float uAspect;
uniform float uRadius; uniform vec2 uTexel;
float lin(float d){ float z = d * 2.0 - 1.0; return (2.0 * uNear * uFar) / (uFar + uNear - z * (uFar - uNear)); }
vec3 vpos(vec2 uv){ float d = lin(texture2D(tDepth, uv).x); vec2 n = uv * 2.0 - 1.0; return vec3(n.x * d * uTanHalf * uAspect, n.y * d * uTanHalf, -d); }
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  float raw = texture2D(tDepth, vUv).x;
  float d0 = lin(raw);
  if (d0 > uFar * 0.9) { gl_FragColor = vec4(1.0); return; }
  vec3 p = vpos(vUv);
  float ang = hash(floor(vUv * vec2(1280.0, 720.0))) * 6.2831853;
  float occ = 0.0;
  float r = uRadius;
  vec2 k = vec2(0.5 / (d0 * uTanHalf * uAspect), 0.5 / (d0 * uTanHalf));
  for (int i = 0; i < 12; i++) {
    float fi = float(i);
    float a = ang + fi * 2.39996323;
    float rad = sqrt((fi + 0.5) / 12.0) * r;
    vec2 uv2 = vUv + vec2(cos(a), sin(a)) * rad * k;
    if (uv2.x < 0.0 || uv2.x > 1.0 || uv2.y < 0.0 || uv2.y > 1.0) continue;
    float dn = lin(texture2D(tDepth, uv2).x);
    if (dn > uFar * 0.9) continue;
    vec3 q = vec3((uv2 * 2.0 - 1.0).x * dn * uTanHalf * uAspect, (uv2 * 2.0 - 1.0).y * dn * uTanHalf, -dn);
    vec3 dv = q - p;
    float dist = length(dv);
    if (dist > 0.002 && dist < r * 1.7) {
      float facing = dot(dv, -p) / max(dist * length(p), 1e-4);
      occ += smoothstep(0.10, 0.65, facing) * (1.0 - dist / (r * 1.7));
    }
  }
  float ao = 1.0 - clamp(occ / 12.0 * 2.1, 0.0, 0.82);
  gl_FragColor = vec4(ao, ao, ao, 1.0);
}`;

const FINAL_FS = `
varying vec2 vUv;
uniform sampler2D tScene; uniform sampler2D tBloom; uniform sampler2D tAO;
uniform float uBloom; uniform float uVignette; uniform float uGrain; uniform float uTime;
uniform float uExposure; uniform float uAberr; uniform float uSat; uniform float uContrast; uniform float uAO;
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
  // 接地影（SSAO）
  if (uAO > 0.001) {
    float ao = texture2D(tAO, uv).r;
    col *= mix(1.0, ao, uAO);
  }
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
    // 写実寄りの色のり（彩度・コントラストは控えめ、トリオン発光のブルームは残す）
    this.params = { bloom: 0.78, threshold: 0.66, knee: 0.28, vignette: 0.42, grain: 0.01, exposure: 1.0, aberr: 0.8, sat: 1.12, contrast: 1.06, ao: 0, aoRadius: 0.78 };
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
    this.matAO = new THREE.ShaderMaterial({
      uniforms: {
        tDepth: { value: null }, uNear: { value: 0.08 }, uFar: { value: 1100 }, uTanHalf: { value: 0.65 }, uAspect: { value: 1.777 },
        uRadius: { value: 0.78 }, uTexel: { value: new THREE.Vector2() },
      },
      vertexShader: QUAD_VS, fragmentShader: AO_FS, depthTest: false, depthWrite: false,
    });
    this.matAOb = new THREE.ShaderMaterial({
      uniforms: { tSrc: { value: null }, uDir: { value: new THREE.Vector2() } },
      vertexShader: QUAD_VS, fragmentShader: BLUR_FS, depthTest: false, depthWrite: false,
    });
    this.matFinal = new THREE.ShaderMaterial({
      uniforms: {
        tScene: { value: null }, tBloom: { value: null }, tAO: { value: null },
        uBloom: { value: 0.55 }, uVignette: { value: 0.55 }, uGrain: { value: 0.02 }, uTime: { value: 0 },
        uExposure: { value: 1.0 }, uAberr: { value: 1.0 }, uSat: { value: 1.1 }, uContrast: { value: 1.06 }, uAO: { value: 0 },
      },
      vertexShader: QUAD_VS, fragmentShader: FINAL_FS, depthTest: false, depthWrite: false,
    });
    this.rtScene = this._makeSceneRT(1, 1, 4);
    const rtB = { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: false };
    this.rtA = new THREE.WebGLRenderTarget(1, 1, rtB);
    this.rtB = new THREE.WebGLRenderTarget(1, 1, rtB);
    this.rtC = new THREE.WebGLRenderTarget(1, 1, rtB);
    // SSAO 用（深度はシーン側の DepthTexture を読む。AO 自体は半分の解像度）
    this.rtAO = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.UnsignedByteType, depthBuffer: false });
    this.rtAOb = new THREE.WebGLRenderTarget(1, 1, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.UnsignedByteType, depthBuffer: false });
    this._w = 1; this._h = 1;
  }

  _makeSceneRT(w, h, samples) {
    const depthTexture = new THREE.DepthTexture(w, h);
    depthTexture.type = THREE.UnsignedIntType;
    depthTexture.minFilter = THREE.NearestFilter; depthTexture.magFilter = THREE.NearestFilter;
    return new THREE.WebGLRenderTarget(w, h, { minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter, type: THREE.HalfFloatType, depthBuffer: true, samples, depthTexture });
  }

  setSize(w, h, pr = 1) {
    const W = Math.max(2, Math.floor(w * pr)), H = Math.max(2, Math.floor(h * pr));
    if (W === this._w && H === this._h) return;
    this._w = W; this._h = H;
    this.rtScene.setSize(W, H);
    if (this.rtScene.depthTexture) { this.rtScene.depthTexture.image.width = W; this.rtScene.depthTexture.image.height = H; }
    const hw = Math.max(2, W >> 1), hh = Math.max(2, H >> 1);
    this.rtA.setSize(hw, hh); this.rtB.setSize(hw, hh); this.rtC.setSize(hw >> 1, hh >> 1);
    this.rtAO.setSize(hw, hh); this.rtAOb.setSize(hw, hh);
    this._aspect = w / Math.max(1, h);
  }

  setSamples(n) {
    if (this.rtScene.samples === n) return;
    const w = this.rtScene.width, h = this.rtScene.height;
    if (this.rtScene.depthTexture) this.rtScene.depthTexture.dispose();
    this.rtScene.dispose();
    this.rtScene = this._makeSceneRT(Math.max(2, w), Math.max(2, h), n);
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

    // 接地影（SSAO）
    if (this.params.ao > 0.001 && this.rtScene.depthTexture) {
      const a = this.matAO.uniforms;
      a.tDepth.value = this.rtScene.depthTexture;
      a.uNear.value = camera.near; a.uFar.value = camera.far;
      a.uTanHalf.value = Math.tan((camera.fov * Math.PI / 180) / 2);
      a.uAspect.value = camera.aspect;
      a.uRadius.value = this.params.aoRadius || 0.78;
      const aw = this.rtAO.width, ah = this.rtAO.height;
      a.uTexel.value.set(1 / aw, 1 / ah);
      this._pass(this.matAO, this.rtAO);
      // ぼかし（横→縦）
      this.matAOb.uniforms.tSrc.value = this.rtAO.texture;
      this.matAOb.uniforms.uDir.value.set(1.5 / aw, 0);
      this._pass(this.matAOb, this.rtAOb);
      this.matAOb.uniforms.tSrc.value = this.rtAOb.texture;
      this.matAOb.uniforms.uDir.value.set(0, 1.5 / ah);
      this._pass(this.matAOb, this.rtAO);
    }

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
    f.tAO.value = this.rtAO.texture;
    f.uAO.value = this.params.ao || 0;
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
    this.rtAO.dispose(); this.rtAOb.dispose();
    this.matBright.dispose(); this.matBlur.dispose(); this.matFinal.dispose(); this.matAO.dispose(); this.matAOb.dispose();
  }
}
