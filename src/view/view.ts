import * as THREE from 'three';
import { BASE_Y, H, MINI_R, PEG_R, pocketPos, type Body, type World } from '../core/physics';
import type { AimTrace } from '../core/aim';
import type { Prediction } from '../core/run';
import type { Skin } from '../core/content';
import { ACT_LOOKS, BOARD_LOOKS, RANI, type ActLook } from './theme';
import { COIN_H, FRAME_PROFILE, FRAME_W, canvas, coinGeometry, coinMaterial, frameGeometry, lidTexture, netTexture, strikerGeometry, strikerMaterial, type CoinLook } from './pieces';
import { rainTexture, Ink, Particles, Post, Powder } from './fx';

export type Quality = 'high' | 'medium' | 'low';
export type Pose = 'title' | 'play' | 'shop';
export interface AimView { x: number; /** the line it sits on */ y?: number; r: number; dx: number; dy: number; power: number; drawing: boolean; trace: AimTrace | null; oracle: Prediction | null; follow: number }
export interface Insets { top: number; right: number; bottom: number; left: number }

interface Vis { look: CoinLook | 'peg'; r: number; x: number; y: number; h: number; a: number; px: number; py: number; pa: number; tween: { x0: number; y0: number; x1: number; y1: number; t: number; d: number } | null; fall: { t: number; from: number; landed: boolean } | null }
interface Sink { look: CoinLook | 'striker' | 'mini'; x: number; y: number; ux: number; uy: number; px: number; py: number; pr: number; r: number; a: number; t: number }

const LOOKS: CoinLook[] = ['white', 'black', 'queen', 'gold'];
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);
const lookOf = (b: { kind: string; gold: boolean }): Vis['look'] => (b.kind === 'peg' ? 'peg' : b.gold ? 'gold' : (b.kind as CoinLook));
const C = { white: new THREE.Color(0xfff1d6), yellow: new THREE.Color(0xffc21f), pink: new THREE.Color(RANI), red: new THREE.Color(0xff3b22), blue: new THREE.Color(0x7fb4ff), lamp: new THREE.Color(0xffc56b), gold: new THREE.Color(0xffc944), coal: new THREE.Color(0x120c0a) };

export class View {
  readonly gl: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(30, 1, 5, 900);
  readonly fx: Particles;
  readonly ink = new Ink();
  onLand: (() => void) | null = null;
  readonly palette = C;
  quality: Quality;
  time = 0;

  private post: Post | null = null;
  private powder!: Powder;
  private tex: Record<string, THREE.Texture> = {};
  private surface!: THREE.Mesh; private surfaceMat!: THREE.MeshPhysicalMaterial; private surfaceKey = '';
  private uni = { uA: { value: new THREE.Color() }, uB: { value: new THREE.Color() }, uI1: { value: new THREE.Color() }, uI2: { value: new THREE.Color() }, uI3: { value: new THREE.Color() }, uPow: { value: 0.35 }, tPrint: { value: null as THREE.Texture | null }, tPowder: { value: null as THREE.Texture | null }, uWet: { value: 0 }, uTime: { value: 0 }, tRain: { value: null as THREE.Texture | null } };
  private frameMat!: THREE.MeshPhysicalMaterial; private trimMat!: THREE.MeshStandardMaterial;
  private coins = {} as Record<CoinLook, THREE.InstancedMesh>; private shade!: THREE.InstancedMesh; private shades = 0; private pegs!: THREE.InstancedMesh;
  private striker!: THREE.Mesh; private strikerMats = new Map<string, THREE.Material>(); private minis: THREE.Mesh[] = [];
  private pockets: { g: THREE.Group; lid: THREE.Mesh; glow: THREE.Mesh; heat: number; lidH: number }[] = [];
  private marks = { locked: -1, glow: -1, pocketR: 0, well: false };
  private lamp = new THREE.SpotLight(0xffd9a0, 1, 0, 0.86, 0.75, 2); private torch = new THREE.SpotLight(0xfff0d0, 0, 0, 0.3, 0.7, 2);
  private sky = new THREE.HemisphereLight(0xffffff, 0x000000, 0.5);
  private lampModel = new THREE.Group(); private bulbMat!: THREE.MeshBasicMaterial; private shadeMat!: THREE.MeshPhysicalMaterial; private beam!: THREE.Mesh; private motes!: THREE.Points; private bokeh!: THREE.Points;
  private props = new THREE.Group(); private floorMat!: THREE.MeshStandardMaterial;
  private envs: (THREE.WebGLRenderTarget | null)[] = [null, null, null, null]; private act = -1;
  private swing = { x: 0, y: 0, vx: 0, vy: 0 };
  private level = 0; private levelTo = 1; private flare = 0;
  private dark = { on: false, x: 0, y: 0 };
  private vis = new Map<number, Vis>(); private sinks: Sink[] = [];
  private aim: AimView | null = null; private rest = 0;
  private shakeAmt = 0; private hitAmt = 0; private punch = 0;
  private rings: { m: THREE.Mesh; t: number; d: number; r: number }[] = [];
  private insets: Insets = { top: 0, right: 0, bottom: 0, left: 0 };
  private pose: Pose = 'title'; private poseT = 1; private from = { p: new THREE.Vector3(0, 40, 100), t: new THREE.Vector3(), f: 30, ox: 0, oy: 0, lampH: 64 }; private cur = { p: new THREE.Vector3(0, 40, 100), t: new THREE.Vector3(), f: 30, ox: 0, oy: 0, lampH: 64 };
  private w = 1; private h = 1; private dpr = 1; calm = false;
  private tmp = { m: new THREE.Matrix4(), q: new THREE.Quaternion(), q2: new THREE.Quaternion(), p: new THREE.Vector3(), s: new THREE.Vector3(), v: new THREE.Vector3(), up: new THREE.Vector3(0, 1, 0) };
  private ray = new THREE.Raycaster(); private plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -0.4);

  constructor(readonly el: HTMLCanvasElement, quality: Quality) {
    this.quality = quality;
    this.gl = new THREE.WebGLRenderer({ canvas: el, antialias: quality !== 'high', powerPreference: 'high-performance', alpha: false });
    this.gl.toneMapping = THREE.ACESFilmicToneMapping;
    this.gl.toneMappingExposure = 1.06;
    this.gl.shadowMap.enabled = true;
    this.gl.shadowMap.type = THREE.PCFShadowMap;
    this.fx = new Particles(quality === 'low' ? 220 : 520);
  }

  async load(base: string, onProgress: (k: number) => void): Promise<void> {
    const names = ['wood', 'print', 'frame', 'powder', 'floor_stall', 'floor_club', 'floor_roof', 'floor_hall'];
    const loader = new THREE.TextureLoader();
    let done = 0;
    await Promise.all(names.map(async (n) => {
      const t = await loader.loadAsync(`${base}tex/${n}.webp`);
      t.anisotropy = Math.min(8, this.gl.capabilities.getMaxAnisotropy());
      t.wrapS = t.wrapT = THREE.RepeatWrapping;
      t.colorSpace = n === 'wood' || n === 'print' || n === 'powder' ? THREE.NoColorSpace : THREE.SRGBColorSpace;
      this.tex[n] = t;
      onProgress(++done / names.length);
    }));
    this.build();
  }

  // ------------------------------------------------------------------ building the set
  private build(): void {
    const S = this.scene, hi = this.quality !== 'low', seg = this.quality === 'high' ? 56 : hi ? 40 : 28;
    this.powder = new Powder(hi ? 1024 : 512, this.tex.powder!);
    this.uni.tPrint.value = this.tex.print!; this.uni.tPowder.value = this.powder.rt.texture; this.uni.tRain.value = rainTexture();

    this.surfaceMat = new THREE.MeshPhysicalMaterial({ map: this.tex.wood!, roughness: 0.46, clearcoat: hi ? 0.6 : 0, clearcoatRoughness: 0.34, envMapIntensity: 0.6, specularIntensity: 0.45 });
    this.surfaceMat.onBeforeCompile = (sh) => {
      Object.assign(sh.uniforms, this.uni);
      sh.fragmentShader = 'uniform sampler2D tPrint, tPowder, tRain; uniform vec3 uA, uB, uI1, uI2, uI3; uniform float uPow, uWet, uTime; float gPow; vec3 gRain;\n' + sh.fragmentShader
        .replace('#include <map_fragment>', `float wv = texture2D(map, vMapUv).r; vec3 ink = texture2D(tPrint, vMapUv).rgb; gPow = texture2D(tPowder, vMapUv).r * uPow;
          vec3 base = mix(uB, uA, smoothstep(.12, .92, wv)); base = mix(base, uI1, ink.r * .94); base = mix(base, uI2, ink.g * .94); base = mix(base, uI3, ink.b * .94);
          base = mix(base, vec3(.93, .88, .79), gPow * (1. - .35 * max(ink.r, ink.g))); gRain = uWet > 0. ? texture2D(tRain, vMapUv * 2.1 + .13).rgb : vec3(.5, .5, 0.); base *= 1. - (.12 + .2 * gRain.b) * uWet; diffuseColor.rgb *= base;`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n roughnessFactor = mix(roughnessFactor + (1. - wv) * .1, .86, gPow); roughnessFactor = mix(roughnessFactor, mix(.55, .1, gRain.b), uWet);')
        // a film of drops, and rings where the roof still drips
        .replace('#include <clearcoat_normal_fragment_maps>', `#include <clearcoat_normal_fragment_maps>
          if (uWet > 0.) {
            vec2 g = (gRain.rg * 2. - 1.) * 1.5;
            for (int i = 0; i < 3; i++) {
              float s = uTime * .5 + float(i) * .37, n = floor(s), t = fract(s); vec2 d = vMapUv - (fract(sin(vec2(n * 12.9 + float(i) * 7.1, n * 78.2 + float(i) * 3.3)) * 4375.85) * .8 + .1);
              float r = length(d), front = t * .3; g += d / max(r, 1e-4) * sin((r - front) * 230.) * exp(-abs(r - front) * 26.) * smoothstep(0., .012, r) * (1. - t) * (1. - t) * .55;
            }
            vec3 off = ((viewMatrix * vec4(1., 0., 0., 0.)).xyz * g.x - (viewMatrix * vec4(0., 0., 1., 0.)).xyz * g.y) * uWet;
            normal = normalize(normal + off * .5);
            #ifdef USE_CLEARCOAT
            clearcoatNormal = normalize(clearcoatNormal + off);
            #endif
          }`)
        .replace('#include <lights_physical_fragment>', '#include <lights_physical_fragment>\n #ifdef USE_CLEARCOAT\n material.clearcoat *= 1. - gPow * .9;\n #endif');
    };
    this.surface = new THREE.Mesh(new THREE.BufferGeometry(), this.surfaceMat);
    this.surface.receiveShadow = true;
    S.add(this.surface);

    this.frameMat = new THREE.MeshPhysicalMaterial({ map: this.tex.frame!, roughness: 0.42, clearcoat: hi ? 0.9 : 0, clearcoatRoughness: 0.3, envMapIntensity: 0.8 });
    this.trimMat = new THREE.MeshStandardMaterial({ metalness: 1, roughness: 0.3, envMapIntensity: 1.5 });
    const frame = new THREE.Mesh(frameGeometry(FRAME_PROFILE), this.frameMat);
    frame.castShadow = frame.receiveShadow = true;
    const trim = new THREE.Mesh(frameGeometry([[2.5, 2.38], [2.5, 2.46], [2.56, 2.5], [2.84, 2.5], [2.9, 2.46], [2.9, 2.38]]), this.trimMat);
    trim.receiveShadow = true;
    S.add(frame, trim);
    const stud = new THREE.InstancedMesh(new THREE.SphereGeometry(0.62, 18, 10, 0, 6.3, 0, 1.4), this.trimMat, 4), at = H + 2.7;
    [[1, 1], [1, -1], [-1, 1], [-1, -1]].forEach(([x, z], i) => stud.setMatrixAt(i, this.tmp.m.makeScale(1, 0.5, 1).setPosition(x! * at, 2.42, z! * at)));
    S.add(stud);

    const wall = new THREE.MeshStandardMaterial({ color: 0x3a2116, roughness: 0.9, side: THREE.BackSide, envMapIntensity: 0.3 });
    const net = new THREE.MeshStandardMaterial({ map: netTexture(), alphaTest: 0.4, side: THREE.DoubleSide, roughness: 0.9, color: 0xe9dcc0 });
    const rim = new THREE.MeshStandardMaterial({ color: 0x2a1610, roughness: 0.55, envMapIntensity: 0.8 });
    const lidM = new THREE.MeshPhysicalMaterial({ map: lidTexture(), roughness: 0.45, clearcoat: 0.6, envMapIntensity: 0.8 });
    for (let p = 0; p < 5; p++) {
      const g = new THREE.Group(), q = pocketPos(p, 3.15);
      g.position.set(q.x, 0, -q.y);
      const cup = new THREE.Mesh(new THREE.CylinderGeometry(1, 0.96, 4, 40, 1, true), wall); cup.position.y = -2;
      const bag = new THREE.Mesh(new THREE.CylinderGeometry(0.95, 0.5, 7, 24, 1, true), net); bag.position.y = -4.4;
      const base = new THREE.Mesh(new THREE.CircleGeometry(1, 24).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x050303 })); base.position.y = -7.6;
      const ring = new THREE.Mesh(new THREE.TorusGeometry(1.045, 0.05, 10, 56).rotateX(Math.PI / 2), rim); ring.position.y = 0.02; ring.receiveShadow = true;
      const glow = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 5.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: C.yellow.clone() }, k: { value: 0 }, t: { value: 0 } },
        vertexShader: 'varying vec2 vU; void main(){ vU = (uv - .5) * 5.4; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }',
        fragmentShader: `varying vec2 vU; uniform vec3 c; uniform float k, t; void main(){ float d = length(vU); float a = smoothstep(2.6, .9, d) * smoothstep(.6, 1.02, d) + smoothstep(.12, .0, abs(d - 1.08 - .05 * sin(t * 5.))) * 1.5 + smoothstep(1.02, .2, d) * .35; gl_FragColor = vec4(c * a * k, 1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }` }));
      glow.position.y = 0.12; glow.renderOrder = 4; glow.visible = false;
      const lid = new THREE.Mesh(new THREE.CylinderGeometry(1.16, 1.2, 0.18, 44), lidM); lid.castShadow = lid.receiveShadow = true; lid.visible = false; lid.rotation.y = Math.PI / 2;
      g.add(cup, bag, base, ring, glow, lid);
      S.add(g);
      this.pockets.push({ g, lid, glow, heat: 0, lidH: 0 });
    }

    const geo = coinGeometry(seg);
    for (const k of LOOKS) { const m = new THREE.InstancedMesh(geo, coinMaterial(k), 40); m.castShadow = m.receiveShadow = true; m.frustumCulled = false; m.count = 0; this.coins[k] = m; S.add(m); }
    this.shade = new THREE.InstancedMesh(new THREE.PlaneGeometry(3.4, 3.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      vertexShader: 'varying vec2 vU; varying float vK; void main(){ vU = (uv - .5) * 3.4; vK = instanceMatrix[1][1]; vec4 p = instanceMatrix * vec4(position, 1.); gl_Position = projectionMatrix * modelViewMatrix * p; }',
      fragmentShader: 'varying vec2 vU; varying float vK; void main(){ float d = length(vU); float a = smoothstep(1.62, .96, d); gl_FragColor = vec4(.05, .02, .01, a * a * .62 * vK); }' }), 48);
    this.shade.frustumCulled = false; this.shade.renderOrder = 2; S.add(this.shade);
    this.pegs = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.86, 1, 1.6, 26), new THREE.MeshStandardMaterial({ color: 0xe0ab43, metalness: 1, roughness: 0.25, envMapIntensity: 1.6 }), 8);
    this.pegs.castShadow = true; this.pegs.count = 0; this.pegs.frustumCulled = false; S.add(this.pegs);
    const sg = strikerGeometry(seg + 8);
    this.striker = new THREE.Mesh(sg, new THREE.MeshPhysicalMaterial()); this.striker.castShadow = this.striker.receiveShadow = true; this.striker.visible = false; S.add(this.striker);
    const mm = new THREE.MeshPhysicalMaterial({ color: 0xffe3a6, roughness: 0.25, clearcoat: 1, emissive: 0xffa63c, emissiveIntensity: 0.35 });
    for (let i = 0; i < 4; i++) { const m = new THREE.Mesh(sg, mm); m.castShadow = true; m.visible = false; this.minis.push(m); S.add(m); }

    this.lamp.castShadow = true;
    const sh = this.lamp.shadow, sz = this.quality === 'high' ? 2048 : hi ? 1024 : 512;
    sh.mapSize.set(sz, sz); sh.camera.near = 30; sh.camera.far = 170; sh.bias = -0.0006; sh.normalBias = 0.04; sh.radius = this.quality === 'high' ? 3.2 : 2;
    S.add(this.lamp, this.lamp.target, this.torch, this.torch.target, this.sky);
    this.buildLamp(); this.buildFloor(); this.buildProps();
    S.add(this.fx.points, this.ink.mesh);
    for (let i = 0; i < 6; i++) {
      const m = new THREE.Mesh(new THREE.RingGeometry(0.82, 1, 64).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, color: 0xffffff }));
      m.visible = false; m.renderOrder = 7; S.add(m); this.rings.push({ m, t: 1, d: 1, r: 1 });
    }
    if (this.quality === 'high') this.post = new Post(4);
    this.setSkin('birch'); this.setStriker('club'); this.setMarks({ locked: -1, glow: -1, pocketR: 3.15, well: false }); this.setAct(0); this.powder.refresh();
  }

  private buildLamp(): void {
    const g = this.lampModel;
    this.shadeMat = new THREE.MeshPhysicalMaterial({ color: 0x0f5b45, roughness: 0.35, clearcoat: 1, clearcoatRoughness: 0.15, side: THREE.FrontSide, envMapIntensity: 1 });
    const prof = [[15, 0], [14.7, 0.5], [12.6, 3.2], [8.6, 6], [4.2, 7.8], [2.8, 9], [2.6, 11.5], [0, 12]].map(([x, y]) => new THREE.Vector2(x, y));
    const outer = new THREE.Mesh(new THREE.LatheGeometry(prof, 56), this.shadeMat);
    const inner = new THREE.Mesh(new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x * 0.985, v.y - 0.12)), 56), new THREE.MeshBasicMaterial({ color: new THREE.Color(1.5, 1.05, 0.6), side: THREE.BackSide }));
    this.bulbMat = new THREE.MeshBasicMaterial({ color: new THREE.Color(9, 6.4, 3.4) });
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(2.5, 24, 16), this.bulbMat); bulb.position.y = 3.6;
    const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 160, 6), new THREE.MeshStandardMaterial({ color: 0x141010, roughness: 0.9 })); cord.position.y = 91;
    const beam = this.beam = new THREE.Mesh(new THREE.CylinderGeometry(14, 62, 1, 64, 1, true), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { k: { value: 1 }, c: { value: C.lamp.clone() } },
      vertexShader: 'varying float vY; varying vec3 vN, vV; void main(){ vY = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); vN = normalize(normalMatrix * normal); vV = normalize(-p.xyz); gl_Position = projectionMatrix * p; }',
      fragmentShader: `varying float vY; varying vec3 vN, vV; uniform float k; uniform vec3 c; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 1.7); gl_FragColor = vec4(c * f * (.035 * smoothstep(0., .3, vY) + .2 * pow(max(vY, 0.), 1.8)) * k, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    beam.renderOrder = 9;
    g.add(outer, inner, bulb, cord);
    this.scene.add(g, beam);
    const n = 150, pos = new Float32Array(n * 3), sd = new Float32Array(n);
    for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, y = Math.random(), r = Math.sqrt(Math.random()) * (16 + 40 * (1 - y)); pos.set([Math.cos(a) * r, 3 + y * 55, Math.sin(a) * r], i * 3); sd[i] = Math.random(); }
    const mg = new THREE.BufferGeometry(); mg.setAttribute('position', new THREE.BufferAttribute(pos, 3)); mg.setAttribute('sd', new THREE.BufferAttribute(sd, 1));
    this.motes = new THREE.Points(mg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { t: { value: 0 }, s: { value: 1 }, k: { value: 1 } },
      vertexShader: 'attribute float sd; uniform float t, s; varying float vA; void main(){ vec3 p = position; float q = t * (.12 + sd * .2) + sd * 40.; p += vec3(sin(q) * 4., sin(q * .7 + sd * 9.) * 3., cos(q * .8) * 4.); vA = .35 + .65 * sin(q * 2.3 + sd * 20.); vec4 m = modelViewMatrix * vec4(p, 1.); gl_Position = projectionMatrix * m; gl_PointSize = max(1., (.18 + sd * .32) * s / -m.z); }',
      fragmentShader: `varying float vA; uniform float k; void main(){ float d = length(gl_PointCoord - .5) * 2.; if (d > 1.) discard; gl_FragColor = vec4(vec3(1., .78, .45) * (1. - d) * max(0., vA) * k, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.motes.renderOrder = 9; this.motes.frustumCulled = false;
    this.scene.add(this.motes);
    const bp: number[] = [], bc: number[] = [], bs: number[] = [], pal = [[1, 0.62, 0.22], [1, 0.42, 0.16], [0.2, 0.75, 0.5], [0.95, 0.22, 0.5], [0.36, 0.5, 1], [1, 0.8, 0.45]];
    let sd2 = 5; const rnd = () => ((sd2 = (sd2 * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 110; i++) { const a = (i / 110) * 6.283 + rnd() * 0.12, r = 300 + rnd() * 130, c = pal[Math.floor(rnd() ** 1.5 * 6)]!, k = 0.03 + rnd() ** 2 * 0.2; bp.push(Math.sin(a) * r, 5 + rnd() ** 2.4 * 95, Math.cos(a) * r); bc.push(c[0]! * k, c[1]! * k, c[2]! * k); bs.push(6 + rnd() * 11); }
    const bg = new THREE.BufferGeometry(); bg.setAttribute('position', new THREE.Float32BufferAttribute(bp, 3)); bg.setAttribute('col', new THREE.Float32BufferAttribute(bc, 3)); bg.setAttribute('sz', new THREE.Float32BufferAttribute(bs, 1));
    this.bokeh = new THREE.Points(bg, new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { s: { value: 1 }, k: { value: 1 } },
      vertexShader: 'attribute vec3 col; attribute float sz; uniform float s; varying vec3 vC; void main(){ vC = col; vec4 m = modelViewMatrix * vec4(position, 1.); gl_Position = projectionMatrix * m; gl_PointSize = sz * s / -m.z; }',
      fragmentShader: `varying vec3 vC; uniform float k; void main(){ float d = length(gl_PointCoord - .5) * 2.; float a = smoothstep(1., .72, d) * (.75 + .25 * smoothstep(.4, .8, d)); if (a <= 0.) discard; gl_FragColor = vec4(vC * a * k, 1.);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }` }));
    this.bokeh.frustumCulled = false;
    this.scene.add(this.bokeh);
  }

  private buildFloor(): void {
    this.floorMat = new THREE.MeshStandardMaterial({ roughness: 0.6, envMapIntensity: 0.35 });
    const f = new THREE.Mesh(new THREE.PlaneGeometry(720, 720).rotateX(-Math.PI / 2), this.floorMat);
    f.position.y = -6.02; f.receiveShadow = true;
    this.scene.add(f);
  }

  private buildProps(): void {
    const g = this.props, lathe = (p: [number, number][], n = 40) => new THREE.LatheGeometry(p.map(([x, y]) => new THREE.Vector2(x, y)), n);
    const tea = (x: number, z: number, fill: number) => {
      const c = new THREE.Group();
      const glass = new THREE.Mesh(lathe([[0, 0], [2.7, 0], [2.9, 0.3], [3.05, 2], [3.3, 5], [3.75, 8.6], [3.85, 9], [3.7, 9], [3.55, 8.5], [3.1, 5], [2.8, 0.8], [0, 0.7]], 14), new THREE.MeshPhysicalMaterial({ color: 0xffffff, transparent: true, opacity: 0.2, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.03, envMapIntensity: 2, side: THREE.DoubleSide, depthWrite: false }));
      const liquid = new THREE.Mesh(lathe([[0, 0.8], [2.7, 0.8], [2.95, 5 * fill], [3.3, 7.6 * fill], [3.1, 7.7 * fill], [0, 7.6 * fill]], 32), new THREE.MeshPhysicalMaterial({ color: 0xb4571a, roughness: 0.35, emissive: 0x7a2f06, emissiveIntensity: 0.55, envMapIntensity: 0.25 }));
      liquid.castShadow = true; c.add(liquid, glass); c.position.set(x, -6, z); g.add(c);
    };
    tea(-56, 26, 1); tea(-63.5, 20, 0.45);
    const label = canvas(1024, 256, (c) => {
      c.fillStyle = '#f6b90f'; c.fillRect(0, 0, 1024, 256); c.fillStyle = '#21409a'; c.fillRect(0, 0, 1024, 34); c.fillRect(0, 222, 1024, 34);
      for (let i = 0; i < 2; i++) { c.save(); c.translate(256 + i * 512, 128); c.fillStyle = '#d92b1c'; c.beginPath(); c.ellipse(0, 0, 190, 80, 0, 0, 7); c.fill(); c.strokeStyle = '#fff6e4'; c.lineWidth = 6; c.beginPath(); c.ellipse(0, 0, 176, 68, 0, 0, 7); c.stroke(); c.fillStyle = '#fff6e4'; c.font = '78px Shrikhand, serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('Boric', 0, 6); c.restore(); }
    });
    const tin = new THREE.Mesh(new THREE.CylinderGeometry(5.4, 5.4, 8.5, 48), [new THREE.MeshStandardMaterial({ map: label, roughness: 0.4, metalness: 0.25 }), new THREE.MeshStandardMaterial({ color: 0xcfc7b8, metalness: 0.9, roughness: 0.35 }), new THREE.MeshStandardMaterial({ color: 0x222222 })]);
    tin.position.set(57, -1.7, 25); tin.rotation.y = 1.9; tin.castShadow = tin.receiveShadow = true; g.add(tin);
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(5.55, 5.55, 1.1, 48), new THREE.MeshStandardMaterial({ color: 0x9c1f14, metalness: 0.4, roughness: 0.3 })); cap.position.set(57, 2.9, 25); cap.castShadow = true; g.add(cap);
    const box = canvas(512, 330, (c) => {
      c.fillStyle = '#d92b1c'; c.fillRect(0, 0, 512, 330); c.strokeStyle = '#f6b90f'; c.lineWidth = 12; c.strokeRect(16, 16, 480, 298); c.fillStyle = '#f6b90f'; c.save(); c.translate(256, 178); for (let i = 0; i < 24; i++) { c.rotate(Math.PI / 12); c.beginPath(); c.moveTo(0, 0); c.lineTo(230, -14); c.lineTo(230, 14); c.fill(); } c.restore();
      c.fillStyle = '#21409a'; c.beginPath(); c.arc(256, 178, 92, 0, 7); c.fill(); c.fillStyle = '#fff6e4'; c.beginPath(); c.arc(256, 178, 66, 0, 7); c.fill(); c.fillStyle = '#e2368f'; c.beginPath(); c.arc(256, 178, 44, 0, 7); c.fill(); c.fillStyle = '#fff6e4'; c.font = '56px Shrikhand, serif'; c.textAlign = 'center'; c.fillText('Midnight', 256, 74);
    });
    const plain = new THREE.MeshStandardMaterial({ color: 0x5a2a1c, roughness: 0.9 }), top = new THREE.MeshStandardMaterial({ map: box, roughness: 0.65 });
    for (const [x, y, z, r] of [[-55, -4.4, 35, 0.35], [-56.5, -1.25, 36, -0.2]] as const) { const m = new THREE.Mesh(new THREE.BoxGeometry(10, 3.1, 6.6), [plain, plain, top, top, plain, plain]); m.position.set(x, y, z); m.rotation.y = r; m.castShadow = m.receiveShadow = true; g.add(m); }
    this.scene.add(g);
  }

  private makeEnv(a: ActLook): THREE.WebGLRenderTarget {
    const s = new THREE.Scene(), add = (geo: THREE.BufferGeometry, col: THREE.Color, x: number, y: number, z: number, look = true) => { const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: col, side: THREE.DoubleSide })); m.position.set(x, y, z); if (look) m.lookAt(0, 0, 0); s.add(m); };
    s.background = new THREE.Color(a.back).multiplyScalar(1.4);
    const lamp = new THREE.Color(a.lamp);
    add(new THREE.CircleGeometry(2.1, 40), lamp.clone().multiplyScalar(5), 0, 10, 0); add(new THREE.CircleGeometry(4.4, 40), lamp.clone().multiplyScalar(0.3), 0, 10.4, 0);
    add(new THREE.PlaneGeometry(5, 7), new THREE.Color(a.window).multiplyScalar(a.windowPower), -11, 6.5, -7); add(new THREE.PlaneGeometry(3, 6), new THREE.Color(a.window).multiplyScalar(a.windowPower * 0.5), 12, 5, 5);
    add(new THREE.PlaneGeometry(30, 7), new THREE.Color(a.ground).multiplyScalar(1.8), 0, 3, -14); add(new THREE.PlaneGeometry(40, 40).rotateX(-Math.PI / 2), new THREE.Color(a.ground).multiplyScalar(0.9), 0, -4, 0, false);
    if (a.bulbs) for (let i = 0; i < 14; i++) { const t = (i / 13) * Math.PI * 2; add(new THREE.SphereGeometry(0.34, 8, 6), lamp.clone().multiplyScalar(18), Math.cos(t) * 10, 8 + Math.sin(i * 1.7) * 1.2, Math.sin(t) * 10, false); }
    const pm = new THREE.PMREMGenerator(this.gl), rt = pm.fromScene(s, 0.012);
    pm.dispose();
    s.traverse((o) => { if (o instanceof THREE.Mesh) { o.geometry.dispose(); (o.material as THREE.Material).dispose(); } });
    return rt;
  }

  // ------------------------------------------------------------------ dressing
  setSkin(id: Skin): void {
    const k = BOARD_LOOKS[id], u = this.uni;
    u.uA.value.set(k.light); u.uB.value.set(k.dark); u.uI1.value.set(k.ink); u.uI2.value.set(k.accent); u.uI3.value.set(k.gold); u.uPow.value = k.powder;
    this.surfaceMat.clearcoat = this.quality === 'low' ? 0 : k.gloss * 0.62;
    this.frameMat.color.set(k.frame).multiplyScalar(1.7); this.trimMat.color.set(k.trim);
  }
  setAct(n: number): void {
    if (n === this.act) return;
    this.act = n;
    const a = ACT_LOOKS[n]!, t = this.tex[a.floor]!;
    t.repeat.set(720 / a.tile, 720 / a.tile); t.offset.set(0.13, 0.21);
    this.floorMat.map = t; this.floorMat.roughness = a.floorRough; this.floorMat.color.set(a.floorTint); this.floorMat.needsUpdate = true;
    this.envs[n] ??= this.makeEnv(a);
    this.scene.environment = this.envs[n]!.texture;
    this.scene.background = new THREE.Color(a.back); this.scene.fog = new THREE.Fog(a.back, 230, 470);
    this.lamp.color.set(a.lamp); this.sky.color.set(a.sky); this.sky.groundColor.set(a.ground); this.shadeMat.color.set(a.shade);
  }
  private artCache = new Map<string, string>();
  /** The top of a striker as a small picture, for the menus. */
  strikerArt(id: string): string {
    let s = this.artCache.get(id);
    if (!s) {
      let m = this.strikerMats.get(id) as THREE.MeshPhysicalMaterial | undefined; if (!m) { m = strikerMaterial(id); this.strikerMats.set(id, m); }
      const c = document.createElement('canvas'), g = c.getContext('2d')!; c.width = c.height = 200; g.drawImage(m.map!.image as HTMLCanvasElement, 0, 0, 200, 200);
      const l = g.createRadialGradient(72, 54, 6, 100, 100, 104); l.addColorStop(0, 'rgba(255,255,255,.55)'); l.addColorStop(0.34, 'rgba(255,255,255,.05)'); l.addColorStop(0.8, 'rgba(0,0,0,.08)'); l.addColorStop(1, 'rgba(0,0,0,.5)'); g.fillStyle = l; g.fillRect(0, 0, 200, 200);
      s = c.toDataURL('image/jpeg', 0.86); this.artCache.set(id, s);
    }
    return s;
  }
  empty(): void { this.vis.clear(); this.sinks.length = 0; }
  setStriker(id: string): void {
    let m = this.strikerMats.get(id);
    if (!m) { m = strikerMaterial(id); this.strikerMats.set(id, m); }
    this.striker.material = m;

  }
  setWet(on: boolean): void { this.uni.uWet.value = on ? 1 : 0; this.surfaceMat.envMapIntensity = on ? 1.1 : 0.6; }
  setMarks(m: { locked: number; glow: number; pocketR: number; well: boolean }): void {
    this.marks = { ...m };
    const key = m.pocketR.toFixed(3) + m.well;
    if (key !== this.surfaceKey) {
      this.surfaceKey = key;
      const s = new THREE.Shape(); const e = H + 0.6; s.moveTo(-e, -e); s.lineTo(e, -e); s.lineTo(e, e); s.lineTo(-e, e); s.closePath();
      for (let p = 0; p < (m.well ? 5 : 4); p++) { const q = pocketPos(p, m.pocketR), h = new THREE.Path(); h.absarc(q.x, q.y, p === 4 ? 2.62 : m.pocketR, 0, Math.PI * 2, true); s.holes.push(h); }
      const g = new THREE.ShapeGeometry(s, 30), pos = g.attributes.position!, uv = g.attributes.uv!;
      for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * H) + 0.5, pos.getY(i) / (2 * H) + 0.5);
      g.rotateX(-Math.PI / 2);
      this.surface.geometry.dispose();
      this.surface.geometry = g;
    }
    this.pockets.forEach((k, p) => { const q = pocketPos(p, m.pocketR), r = p === 4 ? 2.62 : m.pocketR; k.g.visible = p < 4 || m.well; k.g.position.set(q.x, 0, -q.y); k.g.scale.set(r, 1, r); });
  }
  freshPowder(): void { this.powder.refresh(); }

  // ------------------------------------------------------------------ pieces on the board
  private add(b: Body): Vis { const v: Vis = { look: lookOf(b), r: b.r, x: b.x, y: b.y, h: 0, a: b.a, px: b.x, py: b.y, pa: b.a, tween: null, fall: null }; this.vis.set(b.id, v); return v; }
  /** Shows a new rack. The coins drop in one after another; returns how long that takes. */
  deal(world: World, instant = false): number {
    this.vis.clear(); this.sinks.length = 0;
    const list = world.bodies.filter((b) => b.alive && b.kind !== 'striker' && b.kind !== 'mini').sort((p, q) => Math.hypot(p.x, p.y) - Math.hypot(q.x, q.y));
    list.forEach((b, i) => { const v = this.add(b); if (!instant && !this.calm) { v.fall = { t: -0.05 - i * 0.026, from: 26, landed: false }; v.h = 26; } });
    return instant || this.calm ? 0 : 0.42 + list.length * 0.026;
  }
  dropIn(bodies: Body[]): void { bodies.forEach((b, i) => { const v = this.add(b); v.fall = { t: -0.12 - i * 0.07, from: 18, landed: false }; v.h = 18; }); }
  slide(moves: { id: number; x0: number; y0: number; x1: number; y1: number }[]): void { for (const m of moves) { const v = this.vis.get(m.id); if (v) v.tween = { ...m, t: 0, d: 0.55 }; } }
  gild(ids: number[]): void { for (const id of ids) { const v = this.vis.get(id); if (v) { v.look = 'gold'; this.fx.sparks(v.x, v.y, 1, 12, 14, C.gold); } } }
  /** Call before each physics step, and `after` once it is done. */
  before(world: World): void { for (const b of world.bodies) { const v = this.vis.get(b.id); if (v) { v.px = b.x; v.py = b.y; v.pa = b.a; } else if (b.alive && b.kind !== 'striker' && b.kind !== 'mini') this.add(b); } if (world.striker) { this.sp.x = world.striker.x; this.sp.y = world.striker.y; } }
  private sp = { x: 0, y: 0 };
  after(world: World): void {
    for (const b of world.bodies) {
      if (!b.alive || (b.vx === 0 && b.vy === 0)) continue;
      const v = this.vis.get(b.id);
      if (v) this.powder.track(v.px, v.py, b.x, b.y, b.r); else if (b.kind === 'striker') this.powder.track(this.sp.x, this.sp.y, b.x, b.y, b.r);
    }
  }
  sinkInto(b: Body, p: number, v: number): void {
    const q = pocketPos(p, this.marks.pocketR), dx = q.x - b.x, dy = q.y - b.y, d = Math.hypot(dx, dy) || 1, look = b.kind === 'striker' || b.kind === 'mini' ? b.kind : (lookOf(b) as CoinLook);
    this.vis.delete(b.id);
    this.sinks.push({ look, x: b.x, y: b.y, ux: dx / d, uy: dy / d, px: q.x, py: q.y, pr: p === 4 ? 2.62 : this.marks.pocketR, r: b.r, a: b.a, t: 0 });
    const k = this.pockets[p]!; k.heat = Math.min(2.4, k.heat + 1.4);
    ((k.glow.material as THREE.ShaderMaterial).uniforms.c!.value as THREE.Color).copy(b.kind === 'striker' ? C.red : b.kind === 'queen' ? C.pink : C.yellow);
    if (b.kind !== 'striker' && b.kind !== 'mini') this.fx.sparks(q.x, q.y, 0.6, 14, 16 + v * 0.03, b.kind === 'queen' ? C.pink : b.gold ? C.gold : C.lamp);
  }
  clearShot(): void { this.minis.forEach((m) => { if (m.visible) this.fx.dust(m.position.x, -m.position.z, 8, 6); m.visible = false; }); }

  // ------------------------------------------------------------------ feedback
  hit(x: number, y: number, v: number): void {
    const k = Math.min(1, v / 420);
    if (v > 40) this.fx.dust(x, y, 5 + v * 0.05, Math.ceil(k * 5));
    if (v > 150) { this.shakeAmt = Math.min(1, this.shakeAmt + k * k * 0.42); this.bumpLamp(k * 1.6); }
  }
  bumpLamp(k: number): void { const a = Math.random() * 6.28; this.swing.vx += Math.cos(a) * k * 5; this.swing.vy += Math.sin(a) * k * 5; }
  shake(k: number): void { this.shakeAmt = Math.min(1.2, this.shakeAmt + k); }
  flash(k: number): void { this.flare = Math.min(2.5, this.flare + k); this.hitAmt = Math.min(1.4, this.hitAmt + k * 0.6); }
  zoom(k: number): void { this.punch = Math.min(1, this.punch + k); }
  ring(x: number, y: number, r: number, color: 'yellow' | 'pink' | 'white', d = 0.5): void {
    const k = this.rings.find((q) => q.t >= q.d); if (!k) return;
    k.t = 0; k.d = d; k.r = r; k.m.position.set(x, 0.3, -y); (k.m.material as THREE.MeshBasicMaterial).color.copy(C[color]).multiplyScalar(2.2);
  }
  confetti(): void { for (const p of [0, 1, 2, 3]) { const q = pocketPos(p, 3.15); for (const c of [C.yellow, C.pink, C.blue]) this.fx.sparks(q.x * 0.98, q.y * 0.98, 2, 16, 42, c, 3.4); } }
  setLight(v: number): void { this.levelTo = v; }
  setDark(on: boolean, x = 0, y = 0): void { this.dark.on = on; this.dark.x = x; this.dark.y = y; }
  setAim(a: AimView | null): void { this.aim = a; }

  // ------------------------------------------------------------------ camera
  resize(w: number, h: number, dpr: number): void {
    this.w = Math.max(2, w); this.h = Math.max(2, h); this.dpr = dpr;
    this.gl.setPixelRatio(dpr); this.gl.setSize(this.w, this.h, false);
    this.post?.resize(Math.round(this.w * dpr), Math.round(this.h * dpr));
    this.camera.aspect = this.w / this.h;
    if (this.poseT >= 1) this.place(1);
  }
  /** 0 looks from player one's chair, 1 from player two's. Returns the seconds it takes to walk round. */
  private spin = 0; private spinTo = 0;
  setSeat(k: 0 | 1, instant = false): number { const go = this.spinTo !== k; this.spinTo = k; if (instant || this.calm) { this.spin = k; return 0; } return go ? 0.95 : 0; }
  setInsets(i: Insets): void { this.insets = i; if (this.poseT >= 1 && this.surface) this.place(1); }
  /** seconds until the camera arrives */
  get travel(): number { return (1 - this.poseT) * 1.15; }
  setPose(p: Pose, instant = false): void {
    if (p === this.pose && !instant) return;
    this.from = { p: this.cur.p.clone(), t: this.cur.t.clone(), f: this.cur.f, ox: this.cur.ox, oy: this.cur.oy, lampH: this.cur.lampH };
    this.pose = p; this.poseT = instant || this.calm ? 1 : 0;
    if (this.poseT >= 1) this.place(1);
  }
  private goal(p: Pose): typeof this.cur {
    const wide = this.w / this.h;
    if (p === 'title') {
      const tall = wide < 0.9, low = tall && this.h < 760, flat = !tall && this.h < 540, a = Math.sin(this.time * 0.11) * 0.1 - 0.42, d = low ? 345 : tall ? 325 : 176;
      return { p: new THREE.Vector3(Math.sin(a) * d, tall ? d * 0.32 : 52, Math.cos(a) * d), t: new THREE.Vector3(0, tall ? 24 : 21, 0), f: 30, ox: tall ? 0 : flat ? 0.05 : wide > 1.25 ? 0.19 : 0, oy: low ? -0.06 : tall ? -0.045 : -0.015, lampH: 46 };
    }
    const tilt = (wide > 1 ? 20 : 13) * (Math.PI / 180), f = 28, k = this.h / 2 / Math.tan((f * Math.PI) / 360), B = H + FRAME_W, i = this.insets;
    const sw = Math.max(80, this.w - i.left - i.right), shh = Math.max(80, this.h - i.top - i.bottom), sn = Math.sin(tilt), cs = Math.cos(tilt);
    const box = (D: number) => { let x = 0, y0 = 1e9, y1 = -1e9; for (const z of [-B, B]) for (const y of [0, 2.4]) { const depth = D - (y * cs + z * sn), py = ((y * sn - z * cs) / depth) * k; x = Math.max(x, (B / depth) * k); y0 = Math.min(y0, py); y1 = Math.max(y1, py); } return { x, y0, y1 }; };
    let lo = 60, hi = 900;
    for (let n = 0; n < 26; n++) { const m = (lo + hi) / 2, b = box(m); if (b.x * 2 > sw || b.y1 - b.y0 > shh) lo = m; else hi = m; }
    const D = p === 'shop' ? hi * 1.12 : hi, b = box(D);
    const cx = i.left + sw / 2 - this.w / 2, cy = i.top + shh / 2 - this.h / 2 + (b.y0 + b.y1) / 2;
    const turn = ease(this.spin) * Math.PI;
    return { p: new THREE.Vector3(Math.sin(turn) * D * sn, D * cs, Math.cos(turn) * D * sn), t: new THREE.Vector3(), f, ox: cx / this.w, oy: cy / this.h, lampH: 98 };
  }
  private place(k: number): void {
    const g = this.goal(this.pose), a = this.from, c = this.cur, e = ease(Math.min(1, k)), mix = (x: number, y: number) => x + (y - x) * e;
    c.p.lerpVectors(a.p, g.p, e); if (k < 1) c.p.y += Math.sin(e * Math.PI) * 14;
    c.t.lerpVectors(a.t, g.t, e); c.f = mix(a.f, g.f); c.ox = mix(a.ox, g.ox); c.oy = mix(a.oy, g.oy); c.lampH = mix(a.lampH, g.lampH);
    const cam = this.camera, s = this.calm ? 0 : this.shakeAmt * this.shakeAmt, t = this.time * 47, fog = this.scene.fog as THREE.Fog | null;
    if (fog) { fog.near = Math.max(230, c.p.distanceTo(c.t) + 24); fog.far = fog.near + 240; }
    cam.fov = c.f * (1 - this.punch * 0.035);
    cam.position.copy(c.p); cam.position.x += Math.sin(t) * s * 1.5; cam.position.z += Math.cos(t * 1.3) * s * 1.5;
    cam.up.set(0, 1, Math.hypot(c.p.x, c.p.z) < 1 ? -1 : 0); cam.lookAt(c.t.x + Math.sin(t * 0.9) * s * 0.7, c.t.y, c.t.z + Math.cos(t * 1.1) * s * 0.7);
    cam.setViewOffset(this.w, this.h, -c.ox * this.w, -c.oy * this.h, this.w, this.h);
    cam.updateMatrixWorld();
  }
  project(x: number, y: number, h = 0.5): { x: number; y: number } { const v = this.tmp.v.set(x, h, -y).project(this.camera); return { x: (v.x * 0.5 + 0.5) * this.w, y: (0.5 - v.y * 0.5) * this.h }; }
  pick(px: number, py: number): { x: number; y: number } {
    this.ray.setFromCamera(new THREE.Vector2((px / this.w) * 2 - 1, 1 - (py / this.h) * 2), this.camera);
    const p = this.ray.ray.intersectPlane(this.plane, this.tmp.v);
    return p ? { x: p.x, y: -p.z } : { x: 0, y: 0 };
  }

  // ------------------------------------------------------------------ every frame
  frame(dt: number, world: World | null, alpha: number): void {
    this.time += dt;
    this.uni.uTime.value = this.time;
    if (this.spin !== this.spinTo) { const d = dt / 0.95; this.spin = this.spinTo > this.spin ? Math.min(1, this.spin + d) : Math.max(0, this.spin - d); }
    if (this.poseT < 1) this.poseT = Math.min(1, this.poseT + dt / 1.15);
    this.shakeAmt = Math.max(0, this.shakeAmt - dt * 2.6); this.hitAmt = Math.max(0, this.hitAmt - dt * 3); this.punch = Math.max(0, this.punch - dt * 2.4); this.flare = Math.max(0, this.flare - dt * 2.2);
    this.lights(dt);
    this.place(this.poseT);
    this.pieces(dt, world, alpha);
    this.guide();
    for (const [p, k] of this.pockets.entries()) {
      k.heat = Math.max(0, k.heat - dt * 2.4);
      const m = k.glow.material as THREE.ShaderMaterial, lucky = p === this.marks.glow ? 0.75 + 0.2 * Math.sin(this.time * 4) : 0;
      if (lucky && k.heat < 0.05) (m.uniforms.c!.value as THREE.Color).copy(C.yellow);
      m.uniforms.k!.value = Math.max(k.heat, lucky); m.uniforms.t!.value = this.time; k.glow.visible = k.heat > 0.01 || lucky > 0;
      const to = p === this.marks.locked ? 1 : 0; k.lidH += (to - k.lidH) * Math.min(1, dt * 9); k.lid.visible = k.lidH > 0.02; k.lid.position.y = 0.12 + (1 - k.lidH) * 9; k.lid.scale.setScalar(Math.min(1, 0.4 + k.lidH * 0.6));
    }
    for (const r of this.rings) { if (r.t >= r.d) { r.m.visible = false; continue; } r.t += dt; const u = Math.min(1, r.t / r.d), s = r.r * (1 - (1 - u) ** 3); r.m.visible = true; r.m.scale.set(s, 1, s); (r.m.material as THREE.MeshBasicMaterial).opacity = (1 - u) ** 1.6; }
    this.fx.scale = (this.h * this.dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360));
    this.fx.update(dt);
    this.powder.update(this.gl);
    if (this.post) { this.gl.setRenderTarget(this.post.main); this.gl.render(this.scene, this.camera); this.post.finish(this.gl, this.time, this.calm ? 0 : this.hitAmt, this.pose !== 'title' && this.w < this.h ? 0.42 : 1); }
    else { this.gl.setRenderTarget(null); this.gl.render(this.scene, this.camera); }
  }

  private lights(dt: number): void {
    const a = ACT_LOOKS[Math.max(0, this.act)]!, s = this.swing, d = Math.min(dt, 0.05);
    s.vx += (-11 * s.x - 0.55 * s.vx) * d; s.vy += (-11 * s.y - 0.55 * s.vy) * d; s.x += s.vx * d; s.y += s.vy * d;
    if (this.calm) { s.x = s.y = 0; }
    const want = this.dark.on ? 0.012 : this.levelTo;
    this.level += (want - this.level) * Math.min(1, d * (this.dark.on ? 14 : 6));
    const flick = this.act === 0 && !this.calm ? 1 + 0.018 * Math.sin(this.time * 23) * Math.sin(this.time * 3.1) : 1, L = this.level * flick + this.flare * 0.5, h = this.cur.lampH, title = Math.max(0, Math.min(1, (98 - h) / 48));
    const lx = s.x * 2.6, lz = s.y * 2.6 - 16 * (1 - title);
    this.lamp.position.set(lx, h, lz); this.lamp.target.position.set(lx * 0.35, 0, s.y * 0.9);
    this.lamp.intensity = a.lampPower * (3.4 + 1.9 * title) * h * h * L; this.lamp.angle = Math.atan2(66, h);
    this.sky.intensity = a.fill * (0.32 + 0.68 * Math.min(1, this.level)) * (this.dark.on ? 0.3 : 1);
    this.scene.environmentIntensity = 0.1 + (0.75 + 0.7 * title) * Math.min(1.2, L);
    this.lampModel.visible = title > 0.25; this.lampModel.position.set(lx, h, lz); this.lampModel.rotation.set(lz * 0.012, 0, -lx * 0.012);
    this.bulbMat.color.setRGB(9 * L, 6.4 * L, 3.4 * L);
    this.beam.visible = title > 0.02; this.beam.scale.set(1, h + 6, 1); this.beam.position.set(lx * 0.6, h / 2 - 3, lz * 0.6);
    (this.beam.material as THREE.ShaderMaterial).uniforms.k!.value = title * L;
    const m = (this.motes.material as THREE.ShaderMaterial).uniforms; m.t!.value = this.calm ? 0 : this.time; m.s!.value = (this.h * this.dpr) / (2 * Math.tan((this.camera.fov * Math.PI) / 360)); m.k!.value = (0.25 + title * 1.4) * Math.min(1, L);
    const B = (this.bokeh.material as THREE.ShaderMaterial).uniforms; B.s!.value = m.s!.value; B.k!.value = title; this.bokeh.visible = title > 0.02;
    const T = this.torch; if (this.dark.on) { T.position.set(this.dark.x, 44, -this.dark.y + 5); T.target.position.set(this.dark.x, 0, -this.dark.y); T.intensity += (11000 - T.intensity) * Math.min(1, d * 10); } else T.intensity *= 1 - Math.min(1, d * 10);
    this.props.visible = this.w > this.h * 0.95 || title > 0.02;
  }

  private stamp(mesh: THREE.InstancedMesh, i: number, x: number, y: number, h: number, r: number, a: number, tilt = 0, ux = 1, uy = 0): void {
    const t = this.tmp;
    t.q.setFromAxisAngle(t.up, a);
    if (tilt) { t.q2.setFromAxisAngle(t.v.set(-uy, 0, -ux).normalize(), tilt); t.q.premultiply(t.q2); }
    mesh.setMatrixAt(i, t.m.compose(t.p.set(x, h, -y), t.q, t.s.set(r, r, r)));
  }

  private under(x: number, y: number, r: number, h: number): void {
    const k = Math.max(0, 1 - h / 7); if (k <= 0 || this.shades >= 48) return;
    this.shade.setMatrixAt(this.shades++, this.tmp.m.makeScale(r * (1 + h * 0.05), k, r * (1 + h * 0.05)).setPosition(x, 0.03, -y));
  }

  private pieces(dt: number, world: World | null, alpha: number): void {
    this.shades = 0;
    const n: Record<CoinLook, number> = { white: 0, black: 0, queen: 0, gold: 0 };
    let pegs = 0;
    const byId = new Map<number, Body>();
    if (world) for (const b of world.bodies) byId.set(b.id, b);
    for (const [id, v] of this.vis) {
      const b = byId.get(id);
      if (b && !v.tween) { v.x = v.px + (b.x - v.px) * alpha; v.y = v.py + (b.y - v.py) * alpha; v.a = v.pa + (b.a - v.pa) * alpha; }
      if (v.tween) { const w = v.tween; w.t += dt; const u = ease(Math.min(1, w.t / w.d)); v.x = w.x0 + (w.x1 - w.x0) * u; v.y = w.y0 + (w.y1 - w.y0) * u; if (w.t >= w.d) { v.tween = null; v.px = v.x; v.py = v.y; } }
      if (v.fall) {
        const f = v.fall; f.t += dt;
        const T = 0.24, t = f.t;
        if (t < 0) v.h = f.from; else if (t < T) v.h = f.from * (1 - (t / T) ** 2); else {
          if (!f.landed) { f.landed = true; this.onLand?.(); this.fx.dust(v.x, v.y, 7, 3); }
          const u = (t - T) / 0.16; if (u < 1) v.h = 1.5 * 4 * u * (1 - u); else { v.h = 0; v.fall = null; }
        }
      }
      this.under(v.x, v.y, v.r, v.h);
      if (v.look === 'peg') { this.stamp(this.pegs, pegs++, v.x, v.y, 0.8, PEG_R, 0); continue; }
      if (v.fall && v.fall.t < 0) continue;
      this.stamp(this.coins[v.look], n[v.look]++, v.x, v.y, v.h + 0.01, v.r, v.a);
    }
    let strikerSink: Sink | null = null;
    for (let i = this.sinks.length - 1; i >= 0; i--) {
      const s = this.sinks[i]!; s.t += dt / 0.5;
      if (s.t >= 1) { this.sinks.splice(i, 1); continue; }
      const u = s.t, k = Math.min(1, u * 2.6), slack = Math.max(0, s.pr - s.r), x = s.x + (s.px + s.ux * slack * 0.5 - s.x) * k, y = s.y + (s.py + s.uy * slack * 0.5 - s.y) * k, h = -9 * u * u, tilt = Math.min(1, u * 2.4) * 0.85 * (1 - u * 0.4);
      if (s.look === 'striker') strikerSink = Object.assign(s, { x, y });
      if (s.look === 'striker' || s.look === 'mini') { const m = s.look === 'striker' ? this.striker : this.minis[3]!; m.visible = true; this.tmp.q.setFromAxisAngle(this.tmp.v.set(-s.uy, 0, -s.ux).normalize(), tilt); m.quaternion.copy(this.tmp.q); m.position.set(x, h, -y); m.scale.setScalar(s.r); continue; }
      this.stamp(this.coins[s.look], n[s.look]++, x, y, h, s.r * (1 - 0.06 * u), s.a, tilt, s.ux, s.uy);
    }
    for (const k of LOOKS) { this.coins[k].count = n[k]; this.coins[k].instanceMatrix.needsUpdate = true; }
    this.pegs.count = pegs; this.pegs.instanceMatrix.needsUpdate = true;
    const st = world?.striker;
    if (st && st.alive) {
      this.striker.visible = true; this.striker.position.set(this.sp.x + (st.x - this.sp.x) * alpha, 0.01, -(this.sp.y + (st.y - this.sp.y) * alpha)); this.striker.rotation.set(0, st.a, 0); this.striker.scale.setScalar(st.r); this.rest = st.a;
    } else if (!strikerSink) {
      this.striker.visible = !!this.aim;
      if (this.aim) { this.striker.position.set(this.aim.x, 0.01, -(this.aim.y ?? BASE_Y)); this.rest *= 1 - Math.min(1, dt * 6); this.striker.rotation.set(0, this.rest, 0); this.striker.scale.setScalar(this.aim.r); }
    }
    if (this.striker.visible && !strikerSink) this.under(this.striker.position.x, -this.striker.position.z, this.striker.scale.x, 0);
    let mi = 0;
    if (world) for (const b of world.bodies) if (b.kind === 'mini' && b.alive && mi < 3) { const m = this.minis[mi++]!; m.visible = true; m.position.set(b.x, 0.01, -b.y); m.rotation.set(0, b.a, 0); m.scale.setScalar(MINI_R); }
    for (; mi < 3; mi++) this.minis[mi]!.visible = false;
    if (!this.sinks.some((s) => s.look === 'mini')) this.minis[3]!.visible = false;
    this.shade.count = this.shades; this.shade.instanceMatrix.needsUpdate = true;
  }

  private guide(): void {
    const I = this.ink, a = this.aim;
    I.begin(this.time);
    if (a) {
      const y = a.y ?? BASE_Y, pulse = 0.5 + 0.5 * Math.sin(this.time * 3.4), top = COIN_H * a.r;
      if (!a.drawing) I.arc(a.x, y, a.r + 0.55 + pulse * 0.35, 0.28, C.yellow, 0.35 + 0.4 * pulse);
      else {
        const col = a.power < 0.5 ? C.white.clone().lerp(C.yellow, a.power * 2) : C.yellow.clone().lerp(C.pink, a.power * 2 - 1), dir = Math.atan2(a.dy, a.dx), sweep = a.power * Math.PI;
        I.arc(a.x, y, a.r + 0.95, 0.75, C.coal, 0.55); I.arc(a.x, y, a.r + 0.95, 0.6, col, 1, dir + Math.PI - sweep, dir + Math.PI + sweep, 0.1);
        const l = Math.hypot(a.dx, a.dy) || 1, ux = a.dx / l, uy = a.dy / l, t = a.trace;
        if (t) {
          const pts = t.path.flatMap((p) => [p.x, p.y]); pts[0] = a.x + ux * (a.r + 1.6); pts[1] = y + uy * (a.r + 1.6);
          if (Math.hypot(t.path[1]!.x - a.x, t.path[1]!.y - y) > a.r + 2) { I.line(pts, 0.85, C.coal, 0.62, 0.62); I.line(pts, 0.5, t.scratch >= 0 ? C.red : C.white, 0.95, 0.9, true, 0.1); }
          if (t.scratch >= 0) { const q = pocketPos(t.scratch, this.marks.pocketR); I.arc(q.x, q.y, this.marks.pocketR + 0.7, 0.5, C.red, 0.6 + 0.4 * pulse, 0, 6.2832, 0.12); }
          if (t.ghost) { I.arc(t.ghost.x, t.ghost.y, t.ghost.r, 0.62, C.coal, 0.6); I.arc(t.ghost.x, t.ghost.y, t.ghost.r - 0.02, 0.32, C.white, 1, 0, 6.2832, 0.1); }
          if (t.target && t.out) {
            const reach = 4.5 + 15 * t.out.full * (0.35 + 0.65 * a.power), r = t.target.r, x0 = t.target.x + t.out.x * (r + 0.35), y0 = t.target.y + t.out.y * (r + 0.35), x1 = x0 + t.out.x * reach, y1 = y0 + t.out.y * reach;
            I.line([x0, y0, x1, y1], 0.95, C.coal, 0.62, 0.35); I.line([x0, y0, x1, y1], 0.5, C.yellow, 1, 0.75, false, 0.1); I.arrow(x1, y1, t.out.x, t.out.y, 1.5, C.yellow, 0.95, 0.1);
            I.arc(t.target.x, t.target.y, r + 0.22, 0.3, C.yellow, 0.9, 0, 6.2832, top * 0.2);
            if (t.after && t.ghost) { const f = a.follow, w = f >= 0 ? C.red : C.white; I.line([t.ghost.x, t.ghost.y, t.ghost.x + t.after.x * 7, t.ghost.y + t.after.y * 7], 0.3, w, 0.7, 0, false, 0.1); if (f >= 0) { const q = pocketPos(f, this.marks.pocketR); I.arc(q.x, q.y, this.marks.pocketR + 0.7, 0.5, C.red, 0.5 + 0.5 * pulse, 0, 6.2832, 0.12); } }
          }
        } else if (a.power > 0) I.line([a.x + ux * (a.r + 1.6), y + uy * (a.r + 1.6), a.x + ux * (a.r + 7), y + uy * (a.r + 7)], 0.4, C.white, 0.9, 0);
        if (a.oracle) for (const p of a.oracle.paths) {
          const c = p.kind === 'striker' || p.kind === 'mini' ? C.white : p.kind === 'queen' ? C.pink : p.kind === 'white' ? C.yellow : C.blue;
          I.line(p.pts, 0.8, C.coal, 0.4, 0.2, false, 0.12); I.line(p.pts, 0.5, c, 1, 0.7, false, 0.13);
          const n = p.pts.length, ex = p.pts[n - 2]!, ey = p.pts[n - 1]!; if (p.sunk) I.arc(ex, ey, this.marks.pocketR + 0.5, 0.5, p.kind === 'striker' ? C.red : c, 0.95, 0, 6.2832, 0.13); else I.arc(ex, ey, 1.1, 0.3, c, 0.8, 0, 6.2832, 0.13);
        }
      }
    }
    I.end();
  }

  /** Steps the detail down when the machine cannot keep up. */
  cheaper(): boolean {
    if (this.post) { this.post.dispose(); this.post = null; this.quality = 'medium'; return true; }
    if (this.quality === 'medium') { this.quality = 'low'; this.surfaceMat.clearcoat = 0; this.frameMat.clearcoat = 0; this.surfaceMat.needsUpdate = this.frameMat.needsUpdate = true; this.lamp.shadow.mapSize.set(512, 512); this.lamp.shadow.map?.dispose(); this.lamp.shadow.map = null; return true; }
    return false;
  }
  async warm(): Promise<void> {
    this.pockets.forEach((k) => { k.glow.visible = k.lid.visible = true; });
    this.rings[0]!.m.visible = true; this.minis[0]!.visible = true; this.striker.visible = true; this.fx.points.visible = true; this.ink.mesh.visible = true;
    try { await this.gl.compileAsync(this.scene, this.camera); } catch { /* the first frame compiles instead */ }
  }
}
