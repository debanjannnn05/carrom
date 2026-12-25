import * as THREE from 'three';
import { Rng } from '../core/rng';
import { H } from '../core/physics';

/** Soft round particles: powder puffs, sparks, embers. One draw call. */
export class Particles {
  readonly points: THREE.Points;
  private n: number;
  private i = 0;
  private live = 0;
  private pos: Float32Array; private vel: Float32Array; private col: Float32Array; private data: Float32Array; private life: Float32Array;
  constructor(n: number) {
    this.n = n;
    this.pos = new Float32Array(n * 3); this.vel = new Float32Array(n * 4); this.col = new Float32Array(n * 3); this.data = new Float32Array(n * 2); this.life = new Float32Array(n * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(this.col, 3));
    g.setAttribute('data', new THREE.BufferAttribute(this.data, 2));
    const m = new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, blending: THREE.CustomBlending, blendSrc: THREE.OneFactor, blendDst: THREE.OneMinusSrcAlphaFactor,
      uniforms: { uScale: { value: 1 } }, vertexColors: true,
      vertexShader: `attribute vec2 data; uniform float uScale; varying vec3 vC; varying float vA;
        void main(){ vC = color; vA = data.y; vec4 p = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * p; gl_PointSize = max(1., data.x * uScale / -p.z); }`,
      // vC.. above 1 means light, below means dust: dust covers, light adds
      fragmentShader: `varying vec3 vC; varying float vA;
        void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; float a = pow(1. - d, 1.6) * abs(vA); float add = step(vA, 0.);
          gl_FragColor = vec4(vC * a, a * (1. - add)); #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`.replace('; #include', ';\n#include'),
    });
    this.points = new THREE.Points(g, m);
    this.points.frustumCulled = false;
    this.points.renderOrder = 8;
  }
  set scale(v: number) { (this.points.material as THREE.ShaderMaterial).uniforms.uScale!.value = v; }
  /** light=true glows, otherwise it is dust */
  emit(x: number, y: number, h: number, vx: number, vy: number, vh: number, size: number, life: number, r: number, g: number, b: number, light: boolean, drag = 3): void {
    const i = this.i; this.i = (i + 1) % this.n;
    this.pos.set([x, h, -y], i * 3); this.vel.set([vx, vh, -vy, drag], i * 4); this.col.set([r, g, b], i * 3);
    this.data[i * 2] = size; this.data[i * 2 + 1] = 0; this.life[i * 2] = life; this.life[i * 2 + 1] = light ? -life : life;
    this.live = Math.max(this.live, life);
  }
  dust(x: number, y: number, v: number, n: number, warm = 1): void {
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, s = v * (0.3 + Math.random()); this.emit(x, y, 0.5, Math.cos(a) * s, Math.sin(a) * s, 2 + Math.random() * 5, 2.2 + Math.random() * 3.4, 0.45 + Math.random() * 0.6, 0.62 * warm, 0.54 * warm, 0.42 * warm, false, 4.5); }
  }
  sparks(x: number, y: number, h: number, n: number, v: number, color: THREE.Color, power = 3): void {
    for (let k = 0; k < n; k++) { const a = Math.random() * 6.283, s = v * (0.25 + Math.random()); this.emit(x, y, h, Math.cos(a) * s, Math.sin(a) * s, 10 + Math.random() * v * 0.7, 0.7 + Math.random() * 1.1, 0.4 + Math.random() * 0.7, color.r * power, color.g * power, color.b * power, true, 2.2); }
  }
  update(dt: number): void {
    if (this.live <= 0) { this.points.visible = false; return; }
    this.points.visible = true;
    this.live -= dt;
    for (let i = 0; i < this.n; i++) {
      let left = this.life[i * 2]!;
      if (left <= 0) { this.data[i * 2 + 1] = 0; this.data[i * 2] = 0; continue; }
      left -= dt; this.life[i * 2] = left;
      const full = this.life[i * 2 + 1]!, light = full < 0, k = Math.max(0, left / Math.abs(full)), d = Math.exp(-this.vel[i * 4 + 3]! * dt);
      for (let c = 0; c < 3; c++) this.vel[i * 4 + c]! *= d;
      if (light) this.vel[i * 4 + 1]! -= 60 * dt;
      this.pos[i * 3]! += this.vel[i * 4]! * dt;
      this.pos[i * 3 + 1] = Math.max(0.15, this.pos[i * 3 + 1]! + this.vel[i * 4 + 1]! * dt);
      this.pos[i * 3 + 2]! += this.vel[i * 4 + 2]! * dt;
      if (!light) this.data[i * 2]! += dt * 3.2;
      this.data[i * 2 + 1] = light ? -k : k * 0.34;
    }
    for (const a of ['position', 'color', 'data']) (this.points.geometry.attributes[a] as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** Flat lines and arcs drawn on the board: the aim guide, power ring and predicted paths. */
export class Ink {
  readonly mesh: THREE.Mesh;
  private pos: Float32Array; private col: Float32Array; private uv: Float32Array;
  private n = 0;
  constructor(private cap = 6000) {
    this.pos = new Float32Array(cap * 3); this.col = new Float32Array(cap * 4); this.uv = new Float32Array(cap * 2);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('tint', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('uv', new THREE.BufferAttribute(this.uv, 2).setUsage(THREE.DynamicDrawUsage));
    this.mesh = new THREE.Mesh(g, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, side: THREE.DoubleSide, uniforms: { uTime: { value: 0 } },
      vertexShader: `attribute vec4 tint; varying vec4 vT; varying vec2 vUv; void main(){ vT = tint; vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }`,
      fragmentShader: `varying vec4 vT; varying vec2 vUv; uniform float uTime;
        void main(){ float edge = smoothstep(0., .22, vUv.y) * smoothstep(1., .78, vUv.y); float dash = vUv.x < -1000. ? 1. : smoothstep(.30, .36, abs(fract(vUv.x * .22 - uTime * 1.4) - .5)); dash = 1. - dash * step(-1000., vUv.x);
          float a = vT.a * edge * dash; if (a < .004) discard; gl_FragColor = vec4(vT.rgb, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
  }
  begin(t: number): void { this.n = 0; (this.mesh.material as THREE.ShaderMaterial).uniforms.uTime!.value = t; }
  private v(x: number, y: number, h: number, u: number, w: number, c: THREE.Color, a: number): void {
    const i = this.n++; this.pos[i * 3] = x; this.pos[i * 3 + 1] = h; this.pos[i * 3 + 2] = -y; this.uv[i * 2] = u; this.uv[i * 2 + 1] = w;
    this.col[i * 4] = c.r; this.col[i * 4 + 1] = c.g; this.col[i * 4 + 2] = c.b; this.col[i * 4 + 3] = a;
  }
  /** pts is x,y,x,y… alpha fades from a0 to a1 along the line */
  line(pts: number[], w: number, c: THREE.Color, a0: number, a1 = a0, dash = false, h = 0.09): void {
    let run = 0, total = 0;
    for (let i = 2; i < pts.length; i += 2) total += Math.hypot(pts[i]! - pts[i - 2]!, pts[i + 1]! - pts[i - 1]!);
    for (let i = 2; i < pts.length && this.n + 6 < this.cap; i += 2) {
      const x0 = pts[i - 2]!, y0 = pts[i - 1]!, x1 = pts[i]!, y1 = pts[i + 1]!, d = Math.hypot(x1 - x0, y1 - y0);
      if (d < 1e-4) continue;
      const nx = (-(y1 - y0) / d) * w * 0.5, ny = ((x1 - x0) / d) * w * 0.5, u0 = dash ? run : -2000, u1 = dash ? run + d : -2000, A = a0 + (a1 - a0) * (run / total), B = a0 + (a1 - a0) * ((run + d) / total);
      this.v(x0 + nx, y0 + ny, h, u0, 0, c, A); this.v(x0 - nx, y0 - ny, h, u0, 1, c, A); this.v(x1 + nx, y1 + ny, h, u1, 0, c, B);
      this.v(x1 + nx, y1 + ny, h, u1, 0, c, B); this.v(x0 - nx, y0 - ny, h, u0, 1, c, A); this.v(x1 - nx, y1 - ny, h, u1, 1, c, B);
      run += d;
    }
  }
  arc(x: number, y: number, r: number, w: number, c: THREE.Color, a: number, from = 0, to = 6.2832, h = 0.09, dash = false): void {
    const n = Math.max(6, Math.ceil(Math.abs(to - from) * 9)), pts: number[] = [];
    for (let i = 0; i <= n; i++) { const t = from + ((to - from) * i) / n; pts.push(x + Math.cos(t) * r, y + Math.sin(t) * r); }
    this.line(pts, w, c, a, a, dash, h);
  }
  arrow(x: number, y: number, dx: number, dy: number, s: number, c: THREE.Color, a: number, h = 0.09): void {
    if (this.n + 3 >= this.cap) return;
    this.v(x + dx * s, y + dy * s, h, -2000, 0.5, c, a); this.v(x - dy * s * 0.62, y + dx * s * 0.62, h, -2000, 0.5, c, a); this.v(x + dy * s * 0.62, y - dx * s * 0.62, h, -2000, 0.5, c, a);
  }
  end(): void {
    const g = this.mesh.geometry;
    g.setDrawRange(0, this.n);
    this.mesh.visible = this.n > 0;
    if (this.n) for (const a of ['position', 'tint', 'uv']) (g.attributes[a] as THREE.BufferAttribute).needsUpdate = true;
  }
}

/** The film of boric powder. Sliding coins plough tracks through it, and it stays that way until the next board. */
export class Powder {
  readonly rt: THREE.WebGLRenderTarget;
  private scene = new THREE.Scene();
  private cam = new THREE.OrthographicCamera(-H, H, H, -H, -1, 1);
  private brush: THREE.InstancedMesh;
  private fill: THREE.Mesh;
  private fillScene = new THREE.Scene();
  private n = 0;
  private data: Float32Array;
  private want = 0;
  constructor(size: number, cloud: THREE.Texture) {
    this.rt = new THREE.WebGLRenderTarget(size, size, { depthBuffer: false, format: THREE.RedFormat, type: THREE.UnsignedByteType, generateMipmaps: false, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter });
    const max = 320, g = new THREE.PlaneGeometry(2, 2);
    this.data = new Float32Array(max * 4);
    g.setAttribute('seg', new THREE.InstancedBufferAttribute(this.data, 4).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('rad', new THREE.InstancedBufferAttribute(new Float32Array(max), 1).setUsage(THREE.DynamicDrawUsage));
    this.brush = new THREE.InstancedMesh(g, new THREE.ShaderMaterial({
      transparent: true, depthTest: false, depthWrite: false, toneMapped: false, uniforms: { uH: { value: H }, tC: { value: cloud } },
      vertexShader: `attribute vec4 seg; attribute float rad; uniform float uH; varying vec2 vP, vB; varying float vL;
        void main(){ vec2 d = seg.zw - seg.xy; float l = length(d); vec2 u = l > .0001 ? d / l : vec2(1., 0.); vec2 n = vec2(-u.y, u.x); float R = 1.35;
          vL = l / rad; vP = vec2(position.x * (vL * .5 + R) + vL * .5, position.y * R); vec2 p = seg.xy + u * vP.x * rad + n * vP.y * rad; vB = p / uH * .5 + .5; gl_Position = vec4(p / uH, 0., 1.); }`,
      // brushed streaks inside, a broken crumb line at the edges, and the same strength however fast the coin went
      fragmentShader: `varying vec2 vP, vB; varying float vL; uniform sampler2D tC;
        void main(){ if (vP.x < 0. && vL > .35) discard; vec2 q = vec2(vP.x - clamp(vP.x, 0., vL), vP.y); float d = length(q), y = abs(vP.y), grain = texture2D(tC, vB * 3.3).r;
          float hair = fract(sin(floor(vP.y * 7. + 40.) * 91.17) * 43758.5453), inside = smoothstep(1., .3, d) * (.45 + .55 * hair) * (.45 + grain) * .42;
          float side = smoothstep(.72, .92, y) * smoothstep(1.25, .98, y) * step(0., vP.x) * step(vP.x, vL) * smoothstep(.42, .8, grain) * .2;
          gl_FragColor = vec4(vec3(side > inside ? 1. : 0.), max(inside, side) * min(1., vL * 1.3 + .015)); }`,
    }), max);
    this.brush.frustumCulled = false;
    this.scene.add(this.brush);
    this.fill = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, toneMapped: false, transparent: true, uniforms: { tC: { value: cloud }, uO: { value: new THREE.Vector2() }, uA: { value: 1 } },
      vertexShader: `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`,
      fragmentShader: `varying vec2 vUv; uniform sampler2D tC; uniform vec2 uO; uniform float uA; void main(){ float a = texture2D(tC, vUv * .9 + uO).r, b = texture2D(tC, vUv * 2.7 + uO.yx).r; vec2 c = abs(vUv - .5) * 2.; float e = smoothstep(.55, 1., max(c.x, c.y)); gl_FragColor = vec4(vec3(clamp(a * .75 + b * .35 - .12 + e * .25, 0., 1.)), uA); }`,
    }));
    this.fill.frustumCulled = false;
    this.fillScene.add(this.fill);
  }
  refresh(): void { this.want = 1; const u = (this.fill.material as THREE.ShaderMaterial).uniforms; (u.uO!.value as THREE.Vector2).set(Math.random(), Math.random()); }
  track(x0: number, y0: number, x1: number, y1: number, r: number): void {
    if (this.n >= 320) return;
    this.data.set([x0, y0, x1, y1], this.n * 4);
    (this.brush.geometry.attributes.rad as THREE.InstancedBufferAttribute).setX(this.n, r);
    this.n++;
  }
  update(gl: THREE.WebGLRenderer): void {
    if (!this.want && !this.n) return;
    const old = gl.getRenderTarget(), auto = gl.autoClear;
    gl.autoClear = false;
    gl.setRenderTarget(this.rt);
    if (this.want) { gl.render(this.fillScene, this.cam); this.want = 0; }
    if (this.n) {
      this.brush.count = this.n;
      (this.brush.geometry.attributes.seg as THREE.BufferAttribute).needsUpdate = true;
      (this.brush.geometry.attributes.rad as THREE.BufferAttribute).needsUpdate = true;
      gl.render(this.scene, this.cam);
      this.n = 0;
    }
    gl.setRenderTarget(old);
    gl.autoClear = auto;
  }
}

/** Glow around bright things, vignette and a little film grain. */
export class Post {
  readonly main: THREE.WebGLRenderTarget;
  private levels: THREE.WebGLRenderTarget[] = [];
  private quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  private scene = new THREE.Scene();
  private cam = new THREE.Camera();
  private down: THREE.ShaderMaterial; private up: THREE.ShaderMaterial; private out: THREE.ShaderMaterial;
  constructor(samples: number) {
    const opt = { type: THREE.HalfFloatType, depthBuffer: false };
    this.main = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType, samples });
    for (let i = 0; i < 5; i++) this.levels.push(new THREE.WebGLRenderTarget(4, 4, opt));
    const vs = `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`, base = { vertexShader: vs, depthTest: false, depthWrite: false };
    this.down = new THREE.ShaderMaterial({ ...base, toneMapped: false, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() }, first: { value: 0 } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; uniform float first;
        vec3 s(vec2 o){ vec3 c = min(texture2D(t, vUv + o * px).rgb, vec3(24.)); if (first > .5) { float l = max(c.r, max(c.g, c.b)); c *= smoothstep(.95, 2.1, l); } return c; }
        void main(){ gl_FragColor = vec4(s(vec2(0.)) * .5 + (s(vec2(1.)) + s(vec2(-1.)) + s(vec2(1., -1.)) + s(vec2(-1., 1.))) * .125, 1.); }` });
    this.up = new THREE.ShaderMaterial({ ...base, toneMapped: false, transparent: true, blending: THREE.AdditiveBlending, uniforms: { t: { value: null }, px: { value: new THREE.Vector2() } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D t; uniform vec2 px; vec3 s(float x, float y){ return texture2D(t, vUv + vec2(x, y) * px).rgb; }
        void main(){ gl_FragColor = vec4((s(-1.,0.) + s(1.,0.) + s(0.,-1.) + s(0.,1.)) * .167 + (s(-.7,-.7) + s(.7,-.7) + s(-.7,.7) + s(.7,.7)) * .083, 1.); }` });
    this.out = new THREE.ShaderMaterial({ ...base, uniforms: { t: { value: null }, b: { value: null }, glow: { value: 0.11 }, time: { value: 0 }, vig: { value: 1 }, hit: { value: 0 } },
      fragmentShader: `varying vec2 vUv; uniform sampler2D t, b; uniform float glow, time, vig, hit;
        void main(){ vec2 c = vUv - .5; float r = dot(c, c); vec2 o = c * hit * .012; vec3 h = hit > .01 ? vec3(texture2D(t, vUv + o).r, texture2D(t, vUv).g, texture2D(t, vUv - o).b) : texture2D(t, vUv).rgb;
          h += texture2D(b, vUv).rgb * glow; h *= 1. - vig * smoothstep(.12, .75, r) * .62; gl_FragColor = vec4(h, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
          float g = fract(sin(dot(gl_FragCoord.xy + time * 61., vec2(12.9898, 78.233))) * 43758.5453) - .5; gl_FragColor.rgb += g * .018; }` });
    this.quad.frustumCulled = false;
    this.scene.add(this.quad);
  }
  resize(w: number, h: number): void {
    this.main.setSize(w, h);
    this.levels.forEach((l, i) => l.setSize(Math.max(2, w >> (i + 1)), Math.max(2, h >> (i + 1))));
  }
  private pass(gl: THREE.WebGLRenderer, m: THREE.ShaderMaterial, to: THREE.WebGLRenderTarget | null): void { this.quad.material = m; gl.setRenderTarget(to); gl.render(this.scene, this.cam); }
  finish(gl: THREE.WebGLRenderer, time: number, hit: number, vig: number): void {
    const auto = gl.autoClear;
    gl.autoClear = false;
    let from = this.main;
    this.levels.forEach((l, i) => { const u = this.down.uniforms; u.t!.value = from.texture; (u.px!.value as THREE.Vector2).set(0.75 / from.width, 0.75 / from.height); u.first!.value = i ? 0 : 1; this.pass(gl, this.down, l); from = l; });
    for (let i = this.levels.length - 1; i > 0; i--) { const u = this.up.uniforms, l = this.levels[i]!; u.t!.value = l.texture; (u.px!.value as THREE.Vector2).set(1.4 / l.width, 1.4 / l.height); this.pass(gl, this.up, this.levels[i - 1]!); }
    const u = this.out.uniforms; u.t!.value = this.main.texture; u.b!.value = this.levels[0]!.texture; u.time!.value = time % 10; u.hit!.value = hit; u.vig!.value = vig;
    this.pass(gl, this.out, null);
    gl.autoClear = auto;
  }
  dispose(): void { this.main.dispose(); this.levels.forEach((l) => l.dispose()); }
}

/** Drops of water lying on the board: slope in red and green, wetness in blue. Tiles without a seam. */
export function rainTexture(N = 512): THREE.DataTexture {
  const h = new Float32Array(N * N), rng = new Rng('rain'), px = new Uint8Array(N * N * 4);
  for (let i = 0; i < 620; i++) {
    const R = i < 34 ? 11 + rng.next() * 15 : 2 + rng.next() ** 3 * 8, cx = rng.next() * N, cy = rng.next() * N, s = 0.8 + rng.next() * 0.45, tall = i < 34 ? 0.2 : 0.42, m = Math.ceil(R * 1.4);
    for (let y = -m; y <= m; y++) for (let x = -m; x <= m; x++) {
      const d = (x / R / s) ** 2 + ((y * s) / R) ** 2; if (d >= 1) continue;
      const at = ((Math.floor(cy) + y + N) % N) * N + ((Math.floor(cx) + x + N) % N); h[at] = Math.max(h[at]!, Math.sqrt(1 - d) * R * tall);
    }
  }
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const at = y * N + x, dx = h[y * N + ((x + 1) % N)]! - h[y * N + ((x + N - 1) % N)]!, dy = h[((y + 1) % N) * N + x]! - h[((y + N - 1) % N) * N + x]!;
    const c = (v: number) => Math.max(0, Math.min(255, 127.5 - v * 60));
    px[at * 4] = c(dx); px[at * 4 + 1] = c(dy); px[at * 4 + 2] = Math.min(255, h[at]! * 110); px[at * 4 + 3] = 255;
  }
  const t = new THREE.DataTexture(px, N, N); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.magFilter = THREE.LinearFilter; t.minFilter = THREE.LinearMipmapLinearFilter; t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
  return t;
}
