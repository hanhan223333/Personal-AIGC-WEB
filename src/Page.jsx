/*
 * Liquid fluid solver based on WebGL Fluid Simulation by Pavel Dobryakov:
 * https://github.com/PavelDoGreat/WebGL-Fluid-Simulation
 *
 * MIT License
 * Copyright (c) 2017 Pavel Dobryakov
 * ...
 */
import { lazy, Suspense, useEffect, useRef, useState } from 'react';

// Split the interactive carousel into a separate chunk; it is requested only near the showcase.
const FlexCarousel = lazy(() => import('./FlexCarousel'));

/* ============================================================
   1. 数据配置区
   ============================================================ */

const PROFILE = {
  name: '秋季廖AIGC',
  tagline: 'AIGC Visual Explorer',
  email: '@email.com',
  socials: [
    { label: 'Instagram', href: '#' },
    { label: '小红书', href: '#' },
    { label: 'X', href: '#' },
  ],

  statement: (
    <>
      期望值很高的人通常韧性很低。不幸的是，韧性在成功中很重要。我不知道如何教你们，除了我希望痛苦发生在你们身上。
      <span className="author">— Jensen Huang</span>
    </>
  ),
};

const imageItems = [
  { src: '/images/Krea2_turbo_00003_.png', title: '星空少女', subtitle: 'Krea2' },
  { src: '/images/Krea2_turbo_00007_.png', title: '风雷剑者', subtitle: 'Krea2' },
  { src: '/images/Krea2_turbo_00008_.png', title: '雷剑女神', subtitle: 'Krea2' },
  { src: '/images/moss_image_t2i_00001_.png', title: '月球漫步', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00012_.png', title: '框藏山海', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00015_.png', title: '且试新茶', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00017_.png', title: '英语海报', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00019_.png', title: '小猫骑士', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00020_.png', title: '宿命对决', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00021_.png', title: '远山近水', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00023_.png', title: '怪云奇采', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00025_.png', title: '色彩插画', subtitle: 'Moss' },
  { src: '/images/moss_image_t2i_00027_.png', title: '红色少女', subtitle: 'Moss' },
];

const backgroundVideo = '/videos/bg.mp4';
 
/* ============================================================
   2. Hooks
   ============================================================ */

function useIsMobile() {
  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(max-width: 767px)');
    const handler = () => setIsMobile(mq.matches);
    handler();
    mq.addEventListener('change', handler);
    return () => mq.removeEventListener('change', handler);
  }, []);
  return isMobile;
}

function useInView(options) {
  const ref = useRef(null);
  const [inView, setInView] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el || inView) return;
    const obs = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) {
          setInView(true);
          obs.disconnect();
        }
      },
      { rootMargin: '200px', ...options }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [inView, options]);
  return [ref, inView];
}

// Persistent visibility state: unlike useInView, this also becomes false on exit.
function useVisibility() {
  const ref = useRef(null);
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const el = ref.current;
    if (!el || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      ([entry]) => setVisible(entry.isIntersecting),
      { rootMargin: '0px', threshold: 0 }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return [ref, visible];
}

function usePrefersReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    typeof window !== 'undefined'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );

  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const update = () => setReduced(query.matches);
    update();
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  return reduced;
}

/* ============================================================
   3. 流体引擎 (彻底修复颜色)
   ============================================================ */

const FLUID_DEFAULTS = {
  SIM_RESOLUTION: 112, DYE_RESOLUTION: 720, DENSITY_DISSIPATION: 0.32, VELOCITY_DISSIPATION: 0.18, PRESSURE: 0.8, PRESSURE_ITERATIONS: 14,
  CURL: 32, SPLAT_RADIUS: 0.54, SHADING: true, BACK_COLOR: {r: 7, g: 9, b: 11},
  BLOOM: true, BLOOM_ITERATIONS: 4, BLOOM_RESOLUTION: 144, BLOOM_INTENSITY: 0.62, BLOOM_THRESHOLD: 0.24, BLOOM_SOFT_KNEE: 0.72,
  SUNRAYS: true, SUNRAYS_RESOLUTION: 128, SUNRAYS_WEIGHT: 0.72,
};

const BASE_VS = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  vL = vUv - vec2(texelSize.x, 0.0); vR = vUv + vec2(texelSize.x, 0.0);
  vT = vUv + vec2(0.0, texelSize.y); vB = vUv - vec2(0.0, texelSize.y);
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;
const COPY_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; uniform sampler2D uTexture;
void main () { gl_FragColor = texture2D(uTexture, vUv); }`;
const CLEAR_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; uniform sampler2D uTexture; uniform float value;
void main () { gl_FragColor = value * texture2D(uTexture, vUv); }`;
const COLOR_FS = `
precision mediump float;
uniform vec4 color;
void main () { gl_FragColor = color; }`;
const SPLAT_FS = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; uniform sampler2D uTarget; uniform float aspectRatio; uniform vec3 color; uniform vec2 point; uniform float radius;
void main () {
  vec2 p = vUv - point.xy; p.x *= aspectRatio;
  vec3 splat = exp(-dot(p, p) / radius) * color;
  vec3 base = texture2D(uTarget, vUv).xyz;
  gl_FragColor = vec4(base + splat, 1.0);
}`;
const ADVECTION_FS = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; uniform sampler2D uVelocity; uniform sampler2D uSource;
uniform vec2 texelSize; uniform vec2 dyeTexelSize; uniform float dt; uniform float dissipation;
vec4 bilerp (sampler2D sam, vec2 uv, vec2 tsize) {
  vec2 st = uv / tsize - 0.5;
  vec2 iuv = floor(st);
  vec2 fuv = fract(st);
  vec4 a = texture2D(sam, (iuv + vec2(0.5, 0.5)) * tsize);
  vec4 b = texture2D(sam, (iuv + vec2(1.5, 0.5)) * tsize);
  vec4 c = texture2D(sam, (iuv + vec2(0.5, 1.5)) * tsize);
  vec4 d = texture2D(sam, (iuv + vec2(1.5, 1.5)) * tsize);
  return mix(mix(a, b, fuv.x), mix(c, d, fuv.x), fuv.y);
}
void main () {
#ifdef MANUAL_FILTERING
  vec2 coord = vUv - dt * bilerp(uVelocity, vUv, texelSize).xy * texelSize;
  vec4 result = bilerp(uSource, coord, dyeTexelSize);
#else
  vec2 coord = vUv - dt * texture2D(uVelocity, vUv).xy * texelSize;
  vec4 result = texture2D(uSource, coord);
#endif
  float decay = 1.0 + dissipation * dt;
  gl_FragColor = result / decay;
}`;
const DIVERGENCE_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; varying highp vec2 vL; varying highp vec2 vR; varying highp vec2 vT; varying highp vec2 vB;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).x; float R = texture2D(uVelocity, vR).x;
  float T = texture2D(uVelocity, vT).y; float B = texture2D(uVelocity, vB).y;
  vec2 C = texture2D(uVelocity, vUv).xy;
  if (vL.x < 0.0) { L = -C.x; } if (vR.x > 1.0) { R = -C.x; }
  if (vT.y > 1.0) { T = -C.y; } if (vB.y < 0.0) { B = -C.y; }
  float div = 0.5 * (R - L + T - B);
  gl_FragColor = vec4(div, 0.0, 0.0, 1.0);
}`;
const CURL_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; varying highp vec2 vL; varying highp vec2 vR; varying highp vec2 vT; varying highp vec2 vB;
uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uVelocity, vL).y; float R = texture2D(uVelocity, vR).y;
  float T = texture2D(uVelocity, vT).x; float B = texture2D(uVelocity, vB).x;
  float vorticity = R - L - T + B;
  gl_FragColor = vec4(0.5 * vorticity, 0.0, 0.0, 1.0);
}`;
const VORTICITY_FS = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
uniform sampler2D uVelocity; uniform sampler2D uCurl; uniform float curl; uniform float dt;
void main () {
  float L = texture2D(uCurl, vL).x; float R = texture2D(uCurl, vR).x;
  float T = texture2D(uCurl, vT).x; float B = texture2D(uCurl, vB).x;
  float C = texture2D(uCurl, vUv).x;
  vec2 force = 0.5 * vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl * C;
  force.y *= -1.0;
  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity += force * dt;
  velocity = min(max(velocity, -1000.0), 1000.0);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`;
const PRESSURE_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; varying highp vec2 vL; varying highp vec2 vR; varying highp vec2 vT; varying highp vec2 vB;
uniform sampler2D uPressure; uniform sampler2D uDivergence;
void main () {
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  float divergence = texture2D(uDivergence, vUv).x;
  float pressure = (L + R + B + T - divergence) * 0.25;
  gl_FragColor = vec4(pressure, 0.0, 0.0, 1.0);
}`;
const GRADIENT_SUBTRACT_FS = `
precision mediump float; precision mediump sampler2D;
varying highp vec2 vUv; varying highp vec2 vL; varying highp vec2 vR; varying highp vec2 vT; varying highp vec2 vB;
uniform sampler2D uPressure; uniform sampler2D uVelocity;
void main () {
  float L = texture2D(uPressure, vL).x; float R = texture2D(uPressure, vR).x;
  float T = texture2D(uPressure, vT).x; float B = texture2D(uPressure, vB).x;
  vec2 velocity = texture2D(uVelocity, vUv).xy;
  velocity.xy -= vec2(R - L, T - B);
  gl_FragColor = vec4(velocity, 0.0, 1.0);
}`;
const BLUR_VS = `
precision highp float;
attribute vec2 aPosition;
varying vec2 vUv; varying vec2 vL; varying vec2 vR;
uniform vec2 texelSize;
void main () {
  vUv = aPosition * 0.5 + 0.5;
  float offset = 1.33333333;
  vL = vUv - texelSize * offset; vR = vUv + texelSize * offset;
  gl_Position = vec4(aPosition, 0.0, 1.0);
}`;
const BLUR_FS = `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; uniform sampler2D uTexture;
void main () {
  vec4 sum = texture2D(uTexture, vUv) * 0.29411764;
  sum += texture2D(uTexture, vL) * 0.35294117;
  sum += texture2D(uTexture, vR) * 0.35294117;
  gl_FragColor = sum;
}`;
const BLOOM_PREFILTER_FS = `
precision mediump float; precision mediump sampler2D;
varying vec2 vUv; uniform sampler2D uTexture; uniform vec3 curve; uniform float threshold;
void main () {
  vec3 c = texture2D(uTexture, vUv).rgb;
  float br = max(c.r, max(c.g, c.b));
  float rq = clamp(br - curve.x, 0.0, curve.y);
  rq = curve.z * rq * rq;
  c *= max(rq, br - threshold) / max(br, 0.0001);
  gl_FragColor = vec4(c, 0.0);
}`;
const BLOOM_BLUR_FS = `
precision mediump float; precision mediump sampler2D;
varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB; uniform sampler2D uTexture;
void main () {
  vec4 sum = vec4(0.0);
  sum += texture2D(uTexture, vL); sum += texture2D(uTexture, vR);
  sum += texture2D(uTexture, vT); sum += texture2D(uTexture, vB);
  gl_FragColor = sum * 0.25;
}`;
const BLOOM_FINAL_FS = `
precision mediump float; precision mediump sampler2D;
varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB; uniform sampler2D uTexture; uniform float intensity;
void main () {
  vec4 sum = vec4(0.0);
  sum += texture2D(uTexture, vL); sum += texture2D(uTexture, vR);
  sum += texture2D(uTexture, vT); sum += texture2D(uTexture, vB);
  gl_FragColor = sum * 0.25 * intensity;
}`;
const SUNRAYS_MASK_FS = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; uniform sampler2D uTexture;
void main () {
  vec4 c = texture2D(uTexture, vUv);
  float br = max(c.r, max(c.g, c.b));
  c.a = 1.0 - min(max(br * 20.0, 0.0), 0.8);
  gl_FragColor = c;
}`;
const SUNRAYS_FS = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; uniform sampler2D uTexture; uniform float weight;
#define ITERATIONS 16
void main () {
  float Density = 0.3; float Decay = 0.95; float Exposure = 0.7;
  vec2 coord = vUv; vec2 dir = vUv - 0.5;
  dir *= 1.0 / float(ITERATIONS) * Density;
  float illuminationDecay = 1.0;
  float color = texture2D(uTexture, vUv).a;
  for (int i = 0; i < ITERATIONS; i++) {
    coord -= dir;
    float col = texture2D(uTexture, coord).a;
    color += col * illuminationDecay * weight;
    illuminationDecay *= Decay;
  }
  gl_FragColor = vec4(color * Exposure, 0.0, 0.0, 1.0);
}`;

function createFluid(host, canvas, gl, o) {
  const config = {...FLUID_DEFAULTS, ...o.config};
  const frameInterval = o.frameInterval ?? 1000 / 30;
  const programs = new Set();
  const shaders = new Set();
  const allocatedFbos = new Set();
  const floatColorBuffer = gl.getExtension('EXT_color_buffer_float');
  if (!floatColorBuffer) {
    throw new Error('WebGL2 缺少 EXT_color_buffer_float：当前 GPU 无法创建流体所需的半浮点帧缓冲区。');
  }
  const supportLinearFiltering = Boolean(gl.getExtension('OES_texture_float_linear'));
  const textureFiltering = supportLinearFiltering ? gl.LINEAR : gl.NEAREST;
  gl.clearColor(0, 0, 0, 1);
  if (!supportLinearFiltering) {
    config.DYE_RESOLUTION = Math.min(config.DYE_RESOLUTION, 512);
    config.SHADING = false;
    config.BLOOM = false;
    config.SUNRAYS = false;
    console.warn('[LiquidFluid] OES_texture_float_linear unavailable: using manual bilinear advection and disabling optional post effects.');
  }

  const supports = (internalFormat, format) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, internalFormat, 4, 4, 0, format, gl.HALF_FLOAT, null);
    const f = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
    gl.deleteFramebuffer(f); gl.deleteTexture(t);
    return ok;
  };
  const pick = (list) => { const f = list.find(([i, fm]) => supports(i, fm)); if (!f) throw new Error('half float'); return {internalFormat: f[0], format: f[1]}; };
  const rgba = pick([[gl.RGBA16F, gl.RGBA]]);
  const rg = pick([[gl.RG16F, gl.RG], [gl.RGBA16F, gl.RGBA]]);
  const r1 = pick([[gl.R16F, gl.RED], [gl.RG16F, gl.RG], [gl.RGBA16F, gl.RGBA]]);

  const compile = (type, src, defines = []) => {
    const s = gl.createShader(type);
    gl.shaderSource(s, defines.map((d) => `#define ${d}\n`).join('') + src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) {
      throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    }
    shaders.add(s);
    return s;
  };
  const baseVS = compile(gl.VERTEX_SHADER, BASE_VS);
  const make = (fs, vs = baseVS, defines = []) => {
    const p = gl.createProgram();
    const fragmentShader = compile(gl.FRAGMENT_SHADER, fs, defines);
    gl.attachShader(p, vs);
    gl.attachShader(p, fragmentShader);
    gl.bindAttribLocation(p, 0, 'aPosition');
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
    const u = {};
    for (let i = 0, n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i < n; i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name] = gl.getUniformLocation(p, name);
    }
    programs.add(p);
    return {u, bind: () => gl.useProgram(p)};
  };
  const displayDefines = (o.defines || []).filter((name) => {
    if (name === 'SHADING') return config.SHADING;
    if (name === 'BLOOM') return config.BLOOM;
    if (name === 'SUNRAYS') return config.SUNRAYS;
    return true;
  });
  const copyP = make(COPY_FS);
  const clearP = make(CLEAR_FS), colorP = make(COLOR_FS), splatP = make(SPLAT_FS);
  const advectionP = make(ADVECTION_FS, baseVS, supportLinearFiltering ? [] : ['MANUAL_FILTERING']);
  const divergenceP = make(DIVERGENCE_FS), curlP = make(CURL_FS), vorticityP = make(VORTICITY_FS), pressureP = make(PRESSURE_FS), gradientP = make(GRADIENT_SUBTRACT_FS);
  const displayP = make(o.display, baseVS, displayDefines);
  const blurVS = config.SUNRAYS ? compile(gl.VERTEX_SHADER, BLUR_VS) : null;
  const blurP = config.SUNRAYS ? make(BLUR_FS, blurVS) : null;
  const prefilterP = config.BLOOM ? make(BLOOM_PREFILTER_FS) : null;
  const bloomBlurP = config.BLOOM ? make(BLOOM_BLUR_FS) : null;
  const bloomFinalP = config.BLOOM ? make(BLOOM_FINAL_FS) : null;
  const raysMaskP = config.SUNRAYS ? make(SUNRAYS_MASK_FS) : null;
  const raysP = config.SUNRAYS ? make(SUNRAYS_FS) : null;

  for (const shader of shaders) gl.deleteShader(shader);
  shaders.clear();
  
  const dither = config.BLOOM ? (() => {
    const N = 64, px = new Uint8Array(N * N * 4).map(() => Math.random() * 255);
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, N, N, 0, gl.RGBA, gl.UNSIGNED_BYTE, px);
    return {texture: t, width: N, height: N};
  })() : null;

  const quadBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, quadBuffer);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, -1, 1, 1, 1, 1, -1]), gl.STATIC_DRAW);
  const indexBuffer = gl.createBuffer();
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array([0, 1, 2, 0, 2, 3]), gl.STATIC_DRAW);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.enableVertexAttribArray(0);
  const blit = (target, clear = false) => {
    if (target == null) { gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight); gl.bindFramebuffer(gl.FRAMEBUFFER, null); }
    else { gl.viewport(0, 0, target.width, target.height); gl.bindFramebuffer(gl.FRAMEBUFFER, target.fbo); }
    if (clear) { gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); }
    gl.drawElements(gl.TRIANGLES, 6, gl.UNSIGNED_SHORT, 0);
  };

  const createFBO = (w, h, f, param) => {
    gl.activeTexture(gl.TEXTURE0);
    const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, param); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, param);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, f.internalFormat, w, h, 0, f.format, gl.HALF_FLOAT, null);
    const fbo = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    const status = gl.checkFramebufferStatus(gl.FRAMEBUFFER);
    if (status !== gl.FRAMEBUFFER_COMPLETE) {
      gl.deleteFramebuffer(fbo);
      gl.deleteTexture(texture);
      throw new Error(`Framebuffer 不完整（${w}×${h}，status=0x${status.toString(16)}）`);
    }
    gl.viewport(0, 0, w, h);
    gl.clear(gl.COLOR_BUFFER_BIT);
    const target = {texture, fbo, width: w, height: h, texelSizeX: 1 / w, texelSizeY: 1 / h, attach: (id) => { gl.activeTexture(gl.TEXTURE0 + id); gl.bindTexture(gl.TEXTURE_2D, texture); return id; }};
    allocatedFbos.add(target);
    return target;
  };
  const createDoubleFBO = (w, h, f, param) => {
    let a = createFBO(w, h, f, param), b = createFBO(w, h, f, param);
    return {
      width: w, height: h, texelSizeX: a.texelSizeX, texelSizeY: a.texelSizeY,
      get read() { return a; }, set read(v) { a = v; },
      get write() { return b; }, set write(v) { b = v; },
      swap() { const t = a; a = b; b = t; },
    };
  };
  const resolution = (res) => {
    let aspect = gl.drawingBufferWidth / gl.drawingBufferHeight;
    if (aspect < 1) aspect = 1 / aspect;
    const min = Math.round(res), max = Math.round(res * aspect);
    return gl.drawingBufferWidth > gl.drawingBufferHeight ? {width: max, height: min} : {width: min, height: max};
  };

  let dye, velocity, divergence, curl, pressure;
  let bloom, sunrays, sunraysTemp;
  const bloomFBOs = [];
  const disposeFramebuffers = () => {
    for (const target of allocatedFbos) {
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    }
    allocatedFbos.clear();
    bloomFBOs.length = 0;
  };

  const copyInto = (source, destination) => {
    if (!source || !destination) return;
    gl.disable(gl.BLEND);
    copyP.bind();
    gl.uniform1i(copyP.u.uTexture, source.attach(0));
    blit(destination);
  };

  const initFramebuffers = () => {
    const previousTargets = Array.from(allocatedFbos);
    const previousDye = dye;
    const previousVelocity = velocity;
    allocatedFbos.clear();
    bloomFBOs.length = 0;

    const sim = resolution(config.SIM_RESOLUTION);
    const dyeRes = resolution(config.DYE_RESOLUTION);
    gl.disable(gl.BLEND);
    dye = createDoubleFBO(dyeRes.width, dyeRes.height, rgba, textureFiltering);
    velocity = createDoubleFBO(sim.width, sim.height, rg, textureFiltering);
    divergence = createFBO(sim.width, sim.height, r1, gl.NEAREST);
    curl = createFBO(sim.width, sim.height, r1, gl.NEAREST);
    pressure = createDoubleFBO(sim.width, sim.height, r1, gl.NEAREST);

    if (config.BLOOM) {
      const b = resolution(config.BLOOM_RESOLUTION);
      bloom = createFBO(b.width, b.height, rgba, textureFiltering);
      for (let i = 0; i < config.BLOOM_ITERATIONS; i++) {
        const w = b.width >> (i + 1);
        const h = b.height >> (i + 1);
        if (w < 2 || h < 2) break;
        bloomFBOs.push(createFBO(w, h, rgba, textureFiltering));
      }
    }

    if (config.SUNRAYS) {
      const sunrayRes = resolution(config.SUNRAYS_RESOLUTION);
      sunrays = createFBO(sunrayRes.width, sunrayRes.height, r1, textureFiltering);
      sunraysTemp = createFBO(sunrayRes.width, sunrayRes.height, r1, textureFiltering);
    }

    copyInto(previousDye?.read, dye.read);
    copyInto(previousVelocity?.read, velocity.read);
    for (const target of previousTargets) {
      gl.deleteFramebuffer(target.fbo);
      gl.deleteTexture(target.texture);
    }
  };

  const resizeCanvas = () => {
    const r = host.getBoundingClientRect(), k = Math.min(devicePixelRatio || 1, o.dpr);
    const w = Math.max(64, Math.round(r.width * k)), h = Math.max(64, Math.round(r.height * k));
    if (canvas.width === w && canvas.height === h) return false;
    canvas.width = w; canvas.height = h;
    return true;
  };

  const splat = (x, y, dx, dy, color) => {
    splatP.bind();
    gl.uniform1i(splatP.u.uTarget, velocity.read.attach(0));
    gl.uniform1f(splatP.u.aspectRatio, canvas.width / canvas.height);
    gl.uniform2f(splatP.u.point, x, y);
    gl.uniform3f(splatP.u.color, dx, dy, 0);
    const aspect = canvas.width / canvas.height;
    gl.uniform1f(splatP.u.radius, (config.SPLAT_RADIUS / 100) * (aspect > 1 ? aspect : 1));
    blit(velocity.write); velocity.swap();
    gl.uniform1i(splatP.u.uTarget, dye.read.attach(0));
    gl.uniform3f(splatP.u.color, color.r, color.g, color.b);
    blit(dye.write); dye.swap();
  };
  const multipleSplats = (amount) => {
    for (let i = 0; i < amount; i++) {
      const c = o.color();
      splat(Math.random(), Math.random(), 1000 * (Math.random() - 0.5), 1000 * (Math.random() - 0.5), {r: c.r * o.burst, g: c.g * o.burst, b: c.b * o.burst});
    }
  };

  const step = (dt) => {
    gl.disable(gl.BLEND);
    curlP.bind();
    gl.uniform2f(curlP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(curlP.u.uVelocity, velocity.read.attach(0));
    blit(curl);

    vorticityP.bind();
    gl.uniform2f(vorticityP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(vorticityP.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(vorticityP.u.uCurl, curl.attach(1));
    gl.uniform1f(vorticityP.u.curl, config.CURL);
    gl.uniform1f(vorticityP.u.dt, dt);
    blit(velocity.write); velocity.swap();

    divergenceP.bind();
    gl.uniform2f(divergenceP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(divergenceP.u.uVelocity, velocity.read.attach(0));
    blit(divergence);

    clearP.bind();
    gl.uniform1i(clearP.u.uTexture, pressure.read.attach(0));
    gl.uniform1f(clearP.u.value, config.PRESSURE);
    blit(pressure.write); pressure.swap();

    pressureP.bind();
    gl.uniform2f(pressureP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(pressureP.u.uDivergence, divergence.attach(0));
    for (let i = 0; i < config.PRESSURE_ITERATIONS; i++) {
      gl.uniform1i(pressureP.u.uPressure, pressure.read.attach(1));
      blit(pressure.write); pressure.swap();
    }

    gradientP.bind();
    gl.uniform2f(gradientP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    gl.uniform1i(gradientP.u.uPressure, pressure.read.attach(0));
    gl.uniform1i(gradientP.u.uVelocity, velocity.read.attach(1));
    blit(velocity.write); velocity.swap();

    advectionP.bind();
    gl.uniform2f(advectionP.u.texelSize, velocity.texelSizeX, velocity.texelSizeY);
    const vid = velocity.read.attach(0);
    gl.uniform1i(advectionP.u.uVelocity, vid);
    gl.uniform1i(advectionP.u.uSource, vid);
    gl.uniform1f(advectionP.u.dt, dt);
    gl.uniform1f(advectionP.u.dissipation, config.VELOCITY_DISSIPATION);
    gl.uniform2f(advectionP.u.dyeTexelSize, velocity.texelSizeX, velocity.texelSizeY);
    blit(velocity.write); velocity.swap();

    gl.uniform1i(advectionP.u.uVelocity, velocity.read.attach(0));
    gl.uniform1i(advectionP.u.uSource, dye.read.attach(1));
    gl.uniform1f(advectionP.u.dissipation, config.DENSITY_DISSIPATION);
    gl.uniform2f(advectionP.u.dyeTexelSize, dye.texelSizeX, dye.texelSizeY);
    blit(dye.write); dye.swap();
  };

  const applyBloom = (source, destination) => {
    if (bloomFBOs.length < 2) return;
    let last = destination;
    gl.disable(gl.BLEND);
    prefilterP.bind();
    const knee = config.BLOOM_THRESHOLD * config.BLOOM_SOFT_KNEE + 0.0001;
    gl.uniform3f(prefilterP.u.curve, config.BLOOM_THRESHOLD - knee, knee * 2, 0.25 / knee);
    gl.uniform1f(prefilterP.u.threshold, config.BLOOM_THRESHOLD);
    gl.uniform1i(prefilterP.u.uTexture, source.attach(0));
    blit(last);
    bloomBlurP.bind();
    for (const dest of bloomFBOs) {
      gl.uniform2f(bloomBlurP.u.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(bloomBlurP.u.uTexture, last.attach(0));
      blit(dest); last = dest;
    }
    gl.blendFunc(gl.ONE, gl.ONE); gl.enable(gl.BLEND);
    for (let i = bloomFBOs.length - 2; i >= 0; i--) {
      const base = bloomFBOs[i];
      gl.uniform2f(bloomBlurP.u.texelSize, last.texelSizeX, last.texelSizeY);
      gl.uniform1i(bloomBlurP.u.uTexture, last.attach(0));
      gl.viewport(0, 0, base.width, base.height);
      blit(base); last = base;
    }
    gl.disable(gl.BLEND);
    bloomFinalP.bind();
    gl.uniform2f(bloomFinalP.u.texelSize, last.texelSizeX, last.texelSizeY);
    gl.uniform1i(bloomFinalP.u.uTexture, last.attach(0));
    gl.uniform1f(bloomFinalP.u.intensity, config.BLOOM_INTENSITY);
    blit(destination);
  };
  const applySunrays = (source, mask, destination) => {
    gl.disable(gl.BLEND);
    raysMaskP.bind(); gl.uniform1i(raysMaskP.u.uTexture, source.attach(0)); blit(mask);
    raysP.bind(); gl.uniform1f(raysP.u.weight, config.SUNRAYS_WEIGHT); gl.uniform1i(raysP.u.uTexture, mask.attach(0)); blit(destination);
  };
  const blur = (target, temp) => {
    blurP.bind();
    gl.uniform2f(blurP.u.texelSize, target.texelSizeX, 0); gl.uniform1i(blurP.u.uTexture, target.attach(0)); blit(temp);
    gl.uniform2f(blurP.u.texelSize, 0, target.texelSizeY); gl.uniform1i(blurP.u.uTexture, temp.attach(0)); blit(target);
  };

  const render = () => {
    if (config.BLOOM) applyBloom(dye.read, bloom);
    if (config.SUNRAYS) { applySunrays(dye.read, dye.write, sunrays); blur(sunrays, sunraysTemp); }
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.enable(gl.BLEND);
    const bc = config.BACK_COLOR;
    colorP.bind(); gl.uniform4f(colorP.u.color, bc.r / 255, bc.g / 255, bc.b / 255, 1); blit(null);
    displayP.bind();
    gl.uniform2f(displayP.u.texelSize, 1 / gl.drawingBufferWidth, 1 / gl.drawingBufferHeight);
    gl.uniform1i(displayP.u.uTexture, dye.read.attach(0));
    if (config.BLOOM) {
      gl.uniform1i(displayP.u.uBloom, bloom.attach(1));
      gl.activeTexture(gl.TEXTURE2); gl.bindTexture(gl.TEXTURE_2D, dither.texture); gl.uniform1i(displayP.u.uDithering, 2);
      gl.uniform2f(displayP.u.ditherScale, gl.drawingBufferWidth / dither.width, gl.drawingBufferHeight / dither.height);
    }
    if (config.SUNRAYS) gl.uniform1i(displayP.u.uSunrays, sunrays.attach(3));
    blit(null);
  };

  resizeCanvas();
  initFramebuffers();
  return {
    config,
    frameInterval,
    filteringMode: supportLinearFiltering ? 'hardware-linear' : 'manual-bilinear',
    splat,
    multipleSplats,
    render,
    step: (dt) => step(dt * o.timeScale),
    resize: () => { if (resizeCanvas()) initFramebuffers(); },
    dispose: () => {
      disposeFramebuffers();
      if (dither) gl.deleteTexture(dither.texture);
      gl.deleteBuffer(quadBuffer);
      gl.deleteBuffer(indexBuffer);
      for (const program of programs) gl.deleteProgram(program);
      programs.clear();
    },
  };
}

const CAP = 0.72;
const DISPLAY = `
precision highp float; precision highp sampler2D;
varying vec2 vUv; varying vec2 vL; varying vec2 vR; varying vec2 vT; varying vec2 vB;
uniform sampler2D uTexture; uniform sampler2D uBloom; uniform sampler2D uSunrays; uniform sampler2D uDithering;
uniform vec2 ditherScale; uniform vec2 texelSize;
vec3 linearToGamma (vec3 color) { color = max(color, vec3(0)); return max(1.055 * pow(color, vec3(0.416666667)) - 0.055, vec3(0)); }
void main () {
  vec3 c = texture2D(uTexture, vUv).rgb;
#ifdef SHADING
  vec3 lc = texture2D(uTexture, vL).rgb; vec3 rc = texture2D(uTexture, vR).rgb;
  vec3 tc = texture2D(uTexture, vT).rgb; vec3 bc = texture2D(uTexture, vB).rgb;
  float dx = length(rc) - length(lc); float dy = length(tc) - length(bc);
  vec3 n = normalize(vec3(dx, dy, length(texelSize)));
  float diffuse = clamp(dot(n, vec3(0.0, 0.0, 1.0)) + 0.7, 0.7, 1.0);
  c *= diffuse;
#endif
#ifdef BLOOM
  vec3 bloom = texture2D(uBloom, vUv).rgb;
#endif
#ifdef SUNRAYS
  float sunrays = texture2D(uSunrays, vUv).r;
  c *= sunrays;
#ifdef BLOOM
  bloom *= sunrays;
#endif
#endif
#ifdef BLOOM
  float bloomLevel = max(bloom.r, max(bloom.g, bloom.b));
  float noise = texture2D(uDithering, vUv * ditherScale).r * 2.0 - 1.0;
  // Apply dither only where bloom exists; otherwise it becomes visible grain over black.
  bloom += noise / 255.0 * smoothstep(0.02, 0.14, bloomLevel);
  bloom = linearToGamma(bloom);
  c += bloom;
#endif
  float m = max(c.r, max(c.g, c.b)), kn = ${(CAP * 0.6).toFixed(3)}, room = ${(CAP * 0.4).toFixed(3)};
  if (m > kn) c *= (kn + room * (1.0 - exp(-(m - kn) / room))) / m;
  gl_FragColor = vec4(c, max(c.r, max(c.g, c.b)));
}`;

const TONES = [
  [0.50, 0.48, 0.72], // 深石油青
  [0.99, 0.58, 0.68], // 酒红
  [0.96, 0.50, 0.72], // 暗绯红
  [0.92, 0.28, 0.72], // 灰粉
];

const hsv = (h, s, v) => {
  const f = (n) => { const k = (n + h * 6) % 6; return v - v * s * Math.max(0, Math.min(k, 4 - k, 1)); };
  return {r: f(5), g: f(3), b: f(1)};
};

function strokes(on, off, seed, margin = 0.15) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cache = [];
  return (t) => {
    const i = Math.floor(t / (on + off)), u = (t - i * (on + off)) / on;
    if (u > 1) return null;
    while (cache.length <= i) { const p = () => [margin + rnd() * (1 - 2 * margin), margin + rnd() * (1 - 2 * margin)]; const a = p(), b = p(), c = p(); cache.push([a, c, b]); }
    const [a, c, b] = cache[i], e = u * u * (3 - 2 * u);
    const q = (k) => (1 - e) * (1 - e) * a[k] + 2 * (1 - e) * e * c[k] + e * e * b[k];
    return [q(0), q(1)];
  };
}

export function LiquidFluid({className = ''}) {
  const ref = useRef(null);

  useEffect(() => {
    const host = ref.current;
    if (!host) return;

    const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

    const isMobile = window.matchMedia('(max-width: 767px)').matches;
    const connection = navigator.connection;
    const lowPower = isMobile
      || Boolean(connection?.saveData)
      || (navigator.deviceMemory != null && navigator.deviceMemory <= 4)
      || (navigator.hardwareConcurrency != null && navigator.hardwareConcurrency <= 4);

    let teardown = () => {};
    const initialize = () => {
      const canvas = document.createElement('canvas');
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:absolute;inset:0;width:100%;height:100%;display:block;pointer-events:none';
      host.dataset.fluidState = 'initializing';
      const gl = canvas.getContext('webgl2', {
        alpha: true,
        depth: false,
        stencil: false,
        antialias: false,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: false,
      });
      if (!gl) {
        host.dataset.fluidState = 'fallback-no-webgl2';
        console.warn('[LiquidFluid] WebGL2 is unavailable; showing the CSS fallback background.');
        return;
      }

      host.append(canvas);
      let n = 0;
      const color = () => {
        const [h, saturation, value] = TONES[Math.floor(n++ / 10) % TONES.length];
        const c = hsv(h, saturation, value);
        return {r: c.r * 0.88, g: c.g * 0.88, b: c.b * 0.88};
      };

      const bloomEnabled = true;
      const sunraysEnabled = !lowPower;
      let fluid;
      try {
        fluid = createFluid(host, canvas, gl, {
          config: {
            SIM_RESOLUTION: lowPower ? 64 : 112,
            DYE_RESOLUTION: lowPower ? 400 : 720,
            PRESSURE_ITERATIONS: lowPower ? 8 : 14,
            DENSITY_DISSIPATION: 0.32,
            VELOCITY_DISSIPATION: 0.18,
            CURL: 32,
            SPLAT_RADIUS: 0.48,
            BLOOM: bloomEnabled,
            BLOOM_ITERATIONS: lowPower ? 2 : 4,
            BLOOM_RESOLUTION: lowPower ? 96 : 144,
            BLOOM_INTENSITY: 0.62,
            BLOOM_THRESHOLD: 0.24,
            SUNRAYS: sunraysEnabled,
            SUNRAYS_RESOLUTION: lowPower ? 80 : 128,
            SUNRAYS_WEIGHT: 0.72,
          },
          display: DISPLAY,
          defines: ['SHADING', 'BLOOM', ...(sunraysEnabled ? ['SUNRAYS'] : [])],
          dpr: Math.min(window.devicePixelRatio || 1, lowPower ? 1 : 1.5),
          frameInterval: lowPower ? 1000 / 24 : 1000 / 30,
          timeScale: 0.5,
          color,
          burst: 2.8,
        });
      } catch (error) {
        host.dataset.fluidState = 'fallback-init-error';
        host.dataset.fluidError = String(error?.message || error);
        console.error('[LiquidFluid] WebGL initialization failed:', error);
        canvas.remove();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        return;
      }
      host.dataset.fluidState = `running-${fluid.filteringMode}`;

      const seedPlumes = [
        [0.70, 0.82, 420, -110, 0],
        [0.84, 0.68, -360, 230, 1],
        [0.66, 0.55, 300, 260, 2],
        [0.91, 0.42, -280, -170, 3],
        [0.78, 0.30, 220, 210, 0],
        [0.56, 0.76, 280, -210, 2],
      ];
      seedPlumes.forEach(([x, y, dx, dy, toneIndex]) => {
        const [h, saturation, value] = TONES[toneIndex];
        const c = hsv(h, saturation, value);
        fluid.splat(x, y, dx, dy, {r: c.r * 0.96, g: c.g * 0.96, b: c.b * 0.96});
      });
      fluid.multipleSplats(lowPower ? 3 : 5);

      if (reduceMotion.matches) {
        for (let i = 0; i < 120; i++) fluid.step(1 / 60);
        fluid.render();
      }

      const FORCE = 2200;
      let lastPoint = null;
      let lastReal = -1e9;
      const stir = (x, y) => {
        if (lastPoint && Math.hypot(x - lastPoint.x, y - lastPoint.y) > 0.002) {
          fluid.splat(
            x,
            y,
            (x - lastPoint.x) * FORCE,
            (y - lastPoint.y) * FORCE,
            color()
          );
        }
        lastPoint = {x, y};
      };

      const onMove = (event) => {
        if (event.target?.closest?.('button,input,select,textarea')) {
          lastPoint = null;
          return;
        }
        const rect = host.getBoundingClientRect();
        const x = (event.clientX - rect.left) / rect.width;
        const y = 1 - (event.clientY - rect.top) / rect.height;
        if (x < 0 || x > 1 || y < 0 || y > 1) {
          lastPoint = null;
          return;
        }
        lastReal = performance.now();
        stir(x, y);
      };
      const pointerTarget = host.parentElement || host;
      pointerTarget.addEventListener('pointermove', onMove, {passive: true});

      const path = strokes(1.1, 1.8, 11, 0.18);
      const frameInterval = fluid.frameInterval;
      let raf = 0;
      let lastFrame = 0;
      let seen = false;
      let auto = 0;
      let idle = 0;
      let wasIdle = false;

      const tick = (now) => {
        raf = requestAnimationFrame(tick);
        if (lastFrame && now - lastFrame < frameInterval) return;

        const dt = lastFrame
          ? Math.min((now - lastFrame) / 1000, 1 / 24)
          : frameInterval / 1000;
        lastFrame = now;

        if (performance.now() - lastReal > 3000) {
          if (!wasIdle) {
            wasIdle = true;
            lastPoint = null;
          }
          idle += dt;
          const point = path(idle);
          if (point) stir(point[0], point[1]);
          else lastPoint = null;
        } else {
          wasIdle = false;
        }

        fluid.step(dt);
        fluid.render();

        auto += dt * 0.5;
        if (auto > 5.0) {
          auto = 0;
          fluid.multipleSplats(1);
        }
      };

      const sync = () => {
        const shouldRun = seen && !document.hidden && !reduceMotion.matches;
        if (shouldRun && !raf) {
          lastFrame = 0;
          raf = requestAnimationFrame(tick);
        } else if (!shouldRun && raf) {
          cancelAnimationFrame(raf);
          raf = 0;
        }
      };

      fluid.render();
      const resizeObserver = new ResizeObserver(() => {
        fluid.resize();
        if (!raf) fluid.render();
      });
      resizeObserver.observe(host);

      const intersectionObserver = new IntersectionObserver(([entry]) => {
        seen = entry.isIntersecting;
        sync();
      });
      intersectionObserver.observe(host);

      document.addEventListener('visibilitychange', sync);
      reduceMotion.addEventListener('change', sync);

      return () => {
        cancelAnimationFrame(raf);
        resizeObserver.disconnect();
        intersectionObserver.disconnect();
        pointerTarget.removeEventListener('pointermove', onMove);
        document.removeEventListener('visibilitychange', sync);
        reduceMotion.removeEventListener('change', sync);
        fluid.dispose();
        gl.getExtension('WEBGL_lose_context')?.loseContext();
        canvas.remove();
      };
    };

    const start = () => {
      teardown = initialize() || (() => {});
    };
    const startFrame = window.requestAnimationFrame(start);

    return () => {
      window.cancelAnimationFrame(startFrame);
      teardown();
    };
  }, []);

  return (
    <div
      ref={ref}
      aria-hidden="true"
      className={`liquid-fluid-host absolute inset-0 overflow-hidden ${className}`}
    />
  );
}

/* ============================================================
   3. 页面组件
   ============================================================ */

function Hero() {
  return (
    <section className="hero">
      <LiquidFluid className="z-0" />
      
      <nav className="top-nav z-10">
        <div className="nav-logo">{PROFILE.name}</div>
        <div className="nav-links">
          <a href="#showcase">WORK</a>
          <a href="#showcase">STUDIO</a>
          <a href="#footer">CONTACT</a>
        </div>
      </nav>

      <div className="hero-title-wrap z-10">
        <p className="hero-kicker animate-sub" style={{ animationDelay: '0.2s' }}>AIGC / VISUAL ARTIST</p>
        <h1 className="animate-title">FROM TEXT<br />TO IMAGINATION</h1>
        <p className="hero-tagline animate-sub" style={{ animationDelay: '0.8s' }}>
          {PROFILE.tagline}<br />
          Based in AI ·2026
        </p>
      </div>

      <div className="hero-side-info z-10">
        <div className="info-item">
          <span>01</span>
          <p>ROLE<br/>Director & AI Artist</p>
        </div>
        <div className="info-item">
          <span>02</span>
          <p>BASED IN<br/>Artificial Intelligence</p>
        </div>
        <div className="info-item">
          <span>03</span>
          <p>SINCE<br/>2026 - 20+ works</p>
        </div>
      </div>
    </section>
  );
}

function ShowcaseSection() {
  const isMobile = useIsMobile();
  const [ref, inView] = useInView();
  const [videoRef, videoVisible] = useVisibility();
  const reducedMotion = usePrefersReducedMotion();

  return (
    <section id="showcase" className="showcase-section" ref={ref}>
      <div className="video-background" ref={videoRef}>
        {videoVisible && !reducedMotion && (
          <video
            src={backgroundVideo}
            autoPlay
            muted
            loop
            playsInline
            preload="none"
            disablePictureInPicture
            tabIndex={-1}
            className="bg-video"
          />
        )}
        <div className="video-overlay" />
      </div>

      <div className="showcase-content">
        <header className="section-head">
          <h2>WORKS</h2>
          <p>AIGC Visual Experiments / 2026</p>
        </header>

        <div className="carousel-wrap">
          {inView && (
            <Suspense fallback={<div className="carousel-loading" aria-hidden="true" />}>
              <FlexCarousel
                items={imageItems}
                preset="liquid"
                intro="rise"
                fit="natural"
                cardHeight={isMobile ? 0.55 : 0.65}
                gap={16}
                squeeze={0.2}
                focusOnClick
                captions
                radius={8}
                lensWidth={0.2}
                lensHeight={0.94}
                tilt={47}
                roundness={0}
                bend={0}
                reach={0.34}
                curl="rise"
                dispersion={0.4}
                liquid={0.2}
              />
            </Suspense>
          )}
        </div>
      </div>
    </section>
  );
}

function Statement() {
  return (
    <section className="statement">
      <p className="animate-statement">{PROFILE.statement}</p>
    </section>
  );
}

function Footer() {
  return (
    <footer id="footer" className="footer">
      <p>
        邮箱：<a href={`mailto:${PROFILE.email}`}>{PROFILE.email}</a>
      </p>
      <p>
        {PROFILE.socials.map((s, i) => (
          <span key={s.label}>
            <a href={s.href} target="_blank" rel="noreferrer">{s.label}</a>
            {i < PROFILE.socials.length - 1 && ' / '}
          </span>
        ))}
      </p>
      <p className="footer-note">
        © {new Date().getFullYear()} {PROFILE.name}。本站作品由生成式AI参与创作，并经人工筛选与后期处理。
      </p>
    </footer>
  );
}

export default function Page() {
  return (
    <>
      <style>{`
        @import url('https://fonts.googleapis.com/css2?family=Oswald:wght@500;700&family=Inter:wght@400;500&display=swap');

        html { scroll-behavior: smooth; }
        @media (prefers-reduced-motion: reduce) {
          html { scroll-behavior: auto; }
        }
        body {
          margin: 0;
          background: #050505;
          color: #fff;
          font-family: 'Inter', 'PingFang SC', sans-serif;
          -webkit-font-smoothing: antialiased;
          overflow-x: hidden;
        }
        * { box-sizing: border-box; }
        a { color: inherit; text-decoration: none; }
        a:hover { opacity: .6; }

        :root {
          --scene-bridge: #0b1112;
          --scene-shadow: #050607;
        }

        .hero {
          position: relative;
          height: 100vh;
          height: 100svh;
          min-height: 560px;
          width: 100%;
          overflow: hidden;
          isolation: isolate;
          background: var(--scene-bridge);
        }

        .hero::after {
          content: '';
          position: absolute;
          z-index: 2;
          inset: auto 0 -1px;
          height: clamp(170px, 25vh, 320px);
          pointer-events: none;
          background: linear-gradient(
            180deg,
            rgba(11, 17, 18, 0) 0%,
            rgba(11, 17, 18, .22) 28%,
            rgba(11, 17, 18, .72) 68%,
            var(--scene-bridge) 100%
          );
        }

        .top-nav {
          position: absolute;
          top: 0; left: 0; right: 0;
          padding: 40px 6vw;
          display: flex;
          justify-content: space-between;
          align-items: center;
          font-size: 13px;
          font-weight: 500;
          letter-spacing: .1em;
        }
        .nav-logo { font-weight: 700; font-size: 16px; }
        .nav-links { display: flex; gap: 32px; }

        .hero-title-wrap {
          position: absolute;
          left: 6vw;
          right: 6vw;
          bottom: clamp(42px, 8vh, 104px);
          display: flex;
          flex-direction: column;
          align-items: flex-start;
          gap: 16px;
          pointer-events: none;
        }
        .hero-kicker {
          margin: 0 0 2px;
          color: rgba(202, 205, 194, .68);
          font-size: 10px;
          font-weight: 500;
          letter-spacing: .24em;
          text-transform: uppercase;
        }
        .hero-title-wrap h1 {
          max-width: 100%;
          margin: 0;
          color: #e4e3dc;
          font-family: 'Oswald', 'Arial Narrow', sans-serif;
          font-size: clamp(2.45rem, 10.6vw, 10rem);
          font-weight: 700;
          line-height: .88;
          letter-spacing: -.035em;
          text-transform: uppercase;
          text-wrap: balance;
          text-shadow: 0 6px 30px rgba(0, 0, 0, .28);
        }
        .hero-tagline {
          margin: 8px 0 0;
          color: rgba(220, 220, 212, .72);
          font-size: 12px;
          line-height: 1.7;
          letter-spacing: .08em;
          text-shadow: 0 2px 14px rgba(0, 0, 0, .35);
        }

        .hero-side-info {
          position: absolute;
          right: 6vw;
          bottom: 8vh;
          display: flex;
          flex-direction: column;
          gap: 24px;
        }
        .info-item span {
          font-size: 10px;
          color: #888;
          display: block;
          margin-bottom: 4px;
        }
        .info-item p {
          margin: 0;
          font-size: 12px;
          line-height: 1.4;
          color: #ccc;
          text-shadow: 0 2px 10px rgba(0,0,0,0.9);
        }

        .showcase-section {
          position: relative;
          height: 100vh;
          height: 100svh;
          width: 100%;
          overflow: hidden;
          background-color: var(--scene-bridge);
          display: flex;
          flex-direction: column;
          justify-content: center;
        }

        .liquid-fluid-host {
          position: absolute;
          inset: 0;
          z-index: 0;
          pointer-events: none;
          background:
            radial-gradient(ellipse at 76% 28%, rgba(38, 91, 84, .42) 0%, rgba(38, 91, 84, .14) 24%, transparent 52%),
            radial-gradient(ellipse at 68% 68%, rgba(115, 42, 60, .30) 0%, rgba(115, 42, 60, .11) 28%, transparent 57%),
            radial-gradient(ellipse at 44% 48%, rgba(101, 72, 85, .18) 0%, transparent 48%),
            linear-gradient(115deg, #101719 0%, #0b1112 48%, #150d12 100%);
        }
        .video-background {
          position: absolute;
          inset: 0;
          z-index: 0;
          overflow: hidden;
          background:
            radial-gradient(ellipse at 72% 18%, rgba(36, 89, 88, .16) 0%, transparent 42%),
            linear-gradient(180deg, var(--scene-bridge) 0%, #080d0e 48%, var(--scene-shadow) 100%);
        }
        .bg-video {
          width: 100%;
          height: 100%;
          object-fit: cover;
          opacity: 0;
          pointer-events: none;
          animation: showcase-video-reveal 1.8s cubic-bezier(.22, .7, .25, 1) .12s forwards;
        }
        .video-overlay {
          position: absolute;
          inset: 0;
          pointer-events: none;
          background: linear-gradient(
            180deg,
            var(--scene-bridge) 0%,
            rgba(11, 17, 18, .94) 9%,
            rgba(11, 17, 18, .56) 24%,
            rgba(5, 6, 7, .16) 48%,
            rgba(5, 6, 7, .26) 76%,
            var(--scene-shadow) 100%
          );
        }
        @keyframes showcase-video-reveal {
          from { opacity: 0; }
          to { opacity: .58; }
        }
        @media (prefers-reduced-motion: reduce) {
          .bg-video { animation: none; opacity: .42; }
        }

        .showcase-content {
          position: relative;
          z-index: 10;
          width: 100%;
          height: 100%;
          display: flex;
          flex-direction: column;
          justify-content: center;
        }

        .showcase-content .section-head {
          position: absolute;
          top: 10vh;
          left: 6vw;
        }
        .showcase-content .section-head h2 {
          font-family: 'Oswald', sans-serif;
          font-size: clamp(24px, 3vw, 36px);
          font-weight: 500;
          letter-spacing: .1em;
          margin: 0;
          color: #fff;
        }
        .showcase-content .section-head p {
          margin: 8px 0 0;
          font-size: 12px;
          color: #888;
          letter-spacing: .05em;
        }

        .showcase-content .carousel-wrap {
          width: 100%;
          height: clamp(400px, 60vh, 650px);
          position: relative;
          margin-top: 5vh;
        }

        .flex-carousel {
          background: transparent !important;
        }
        .carousel-loading {
          width: 100%;
          height: 100%;
          border-radius: 8px;
          background: linear-gradient(90deg, rgba(255,255,255,.025), rgba(255,255,255,.07), rgba(255,255,255,.025));
        }
        .flex-carousel__title,
        .flex-carousel__subtitle,
        .flex-carousel__count {
          color: #fff !important;
          text-shadow: 0 2px 10px rgba(0,0,0,0.9);
        }

        .statement {
          min-height: 70vh;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 0 8vw;
          background: #050505;
        }
        .statement p {
          max-width: 900px;
          margin: 0;
          text-align: center;
          font-size: clamp(20px, 2.2vw, 32px);
          line-height: 1.6;
          font-weight: 400;
          letter-spacing: -.01em;
          color: #ddd;
        }
        .statement .author {
          display: block;
          margin-top: 32px;
          font-size: 0.45em; 
          color: #888;
          letter-spacing: 0.15em;
          text-transform: uppercase;
          font-family: 'Inter', sans-serif;
        }

        .footer {
          padding: 56px 6vw 72px;
          font-size: 13px;
          color: #888;
          line-height: 1.8;
          background: #050505;
          border-top: 1px solid #222;
        }
        .footer p { margin: 0; }
        .footer-note { margin-top: 12px; color: #555; }

        @media (min-width: 768px) and (max-width: 1100px) {
          .hero-side-info { display: none; }
          .hero-title-wrap h1 { font-size: clamp(5rem, 10.2vw, 7.5rem); }
        }

        @media (max-width: 767px) {
          .hero { min-height: 520px; }
          .hero-title-wrap { bottom: 6vh; gap: 13px; }
          .hero-title-wrap h1 { font-size: clamp(2.35rem, 10.4vw, 5rem); }
          .hero-tagline { font-size: 11px; }
          .top-nav { padding: 24px 6vw; }
          .nav-links { gap: 16px; font-size: 10px; }
          .hero-side-info { display: none; }
          .showcase-content .section-head { top: 8vh; left: 6vw; }
          .showcase-content .carousel-wrap {
            height: clamp(300px, 45vh, 400px);
            margin-top: 8vh;
          }
        }

        /* =========================================
           新增：文字动效
           ========================================= */
        .animate-title {
          opacity: 0;
          transform: translateY(40px);
          animation: titleReveal 1.4s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        .animate-sub {
          opacity: 0;
          transform: translateY(20px);
          animation: titleReveal 1.2s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        }

        @keyframes titleReveal {
          to {
            opacity: 1;
            transform: translateY(0);
          }
        }

        .animate-statement {
          opacity: 0;
          filter: blur(8px);
          transform: translateY(30px);
          animation: statementReveal 1.8s cubic-bezier(0.2, 0.8, 0.2, 1) 0.3s forwards;
        }

        @keyframes statementReveal {
          to {
            opacity: 1;
            filter: blur(0px);
            transform: translateY(0);
          }
        }
      `}</style>

      <Hero />
      <ShowcaseSection />
      <Statement />
      <Footer />
    </>
  );
}