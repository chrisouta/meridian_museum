// One shader family for everything in the museum: baked light (lightmap or per vertex) with a dominant direction,
// probe / mirror reflections, real-time sun with a static shadow map outdoors.
import * as T from '../vendor/three.js'; import { WHITE, FLAT, LIT, UP, BLACK } from './data.js';
const blackCube = (() => { const c = new T.CubeTexture(); return c; })();
export const G = { // shared uniforms
  uK: { value: new T.Vector2(1, 1) }, uExp: { value: 1 }, uOut: { value: 1 }, uTime: { value: 0 }, uSun: { value: new T.Vector3(0, 1, 0) }, uSunE: { value: new T.Vector3(44, 39.5, 32) }, uShadow: { value: BLACK }, uShadowM: { value: new T.Matrix4() }, uShadowPx: { value: 1 / 4096 }, uShadowB: { value: BLACK }, uShadowMB: { value: new T.Matrix4() }, uHaze: { value: 1 / 640000 }, uShadowPxB: { value: 0 }, uCut: { value: new T.Vector4(9, 9, 9, 9) }, uCutZ: { value: -1e4 }, uVi: { value: new T.Matrix3() }, uMirror: { value: BLACK }, uMirrorM: { value: new T.Matrix4() }, uMirrorOn: { value: 0 }, uClipY: { value: -1e4 }, uEnvOn: { value: 1 }, uEye: { value: new T.Vector3() }, uNight: { value: 0 }, uSkyTex: { value: BLACK }, uSkyRot: { value: 0 }, uRes: { value: new T.Vector2(1, 1) }, uWB: { value: new T.Vector3(.8, 1, 1.32) } };
const VERT = /* glsl */`
precision highp float; precision highp int;
in vec4 position; in vec4 normal; in vec2 uv;
#ifdef LM
in vec2 luv; out vec2 vL;
#else
in vec4 la; in vec4 lb; out vec4 vA; out vec4 vB; out float vZ;
#endif
#ifdef VCOL
in vec4 color; out vec3 vCol;
#endif
uniform mat4 modelMatrix, viewMatrix, projectionMatrix; uniform vec3 uQo, uQs; uniform vec4 uUV; uniform float uNs; uniform mat3 uRot;
out vec3 vW; out vec3 vN; out vec2 vU; out float vC; out vec3 vO;
void main() { vO = position.xyz * uQs + uQo; vec4 w = modelMatrix * vec4(position.xyz, 1.);
#if defined(LEAF) && defined(OUTDOOR)
  { vec3 p = vO, d = vec3(sin(p.y * 5.3 + p.z * 3.9) + sin(p.z * 8.7 + p.x * 2.1), .7 * (sin(p.x * 4.3 + p.z * 5.9) + sin(p.z * 9.1 - p.x * 7.7)), sin(p.x * 4.7 + p.y * 3.3) + sin(p.x * 9.3 + p.z * 1.7)) * .019; w = modelMatrix * vec4(position.xyz + d / max(uQs, vec3(1e-3)), 1.); } // clipped by hand, never quite straight
#endif
  vW = w.xyz; vN = uRot * (normal.xyz * uNs); vU = uv * uUV.zw + uUV.xy; vC = position.w;
#ifdef LM
  vL = luv;
#else
  vA = la; vB = lb; vZ = normal.w;
#endif
#ifdef VCOL
  vCol = color.rgb;
#endif
  // Transform to eye space first to keep small depth differences at distant walls.
  gl_Position = projectionMatrix * (viewMatrix * w); }`;
export const OUT = /* glsl */`
uniform float uExp, uOut, uG;
vec3 neutral(vec3 c) { float x = min(c.r, min(c.g, c.b)); float o = x < .08 ? x - 6.25 * x * x : .04; c -= o; float p = max(c.r, max(c.g, c.b)); const float s = .56; if (p < s) return c; const float d = 1. - s; float n = 1. - d * d / (p + d - s); c *= n / p; float g = 1. - 1. / (.12 * (p - n) + 1.); return mix(c, vec3(n), g); }
vec3 oetf(vec3 c) { return mix(1.055 * pow(max(c, 0.), vec3(1. / 2.4)) - .055, c * 12.92, step(c, vec3(.0031308))); }
vec4 finish(vec3 c, float a) { if (uOut < .5) { if (!(c.r + c.g + c.b < 1e4)) c = vec3(0.); return vec4(min(c, vec3(90.)), a); } c = oetf(clamp(neutral(c * uG * uExp), 0., 1.)); float n = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(.06711056, .00583715)))); return vec4(c + (n - .5) / 255., a); }`;
// ---- outdoors. Two shadow maps of the sun: a sharp one round the visitor and one over the whole valley; and the haze of the distance. `land` cuts away what would stand inside the house behind its open door
export const SUNS = /* glsl */`
uniform sampler2D uShadow, uShadowB; uniform mat4 uShadowM, uShadowMB; uniform float uShadowPx, uShadowPxB;
float sunlit(vec3 p, vec3 N, int n, float wide) { vec3 q = (uShadowM * vec4(p + N * .05, 1.)).xyz * .5 + .5; bool nr = q.x > .004 && q.y > .004 && q.x < .996 && q.y < .996 && q.z > 0. && q.z < 1.; float b = .00045, k = 1.9 * uShadowPx;
  if (!nr) { if (uShadowPxB == 0.) return 1.; q = (uShadowMB * vec4(p + N * .25, 1.)).xyz * .5 + .5; if (q.x < 0. || q.y < 0. || q.x > 1. || q.y > 1.) return 1.; b = .0009; k = 1.6 * uShadowPxB; }
  float r = 0., a = fract(52.98 * fract(dot(gl_FragCoord.xy, vec2(.0671, .00584)))) * 6.283; mat2 R = mat2(cos(a), -sin(a), sin(a), cos(a)); for (int i = 0; i < n; i++) { float w = float(i) * 2.399963; vec2 d = q.xy + R * vec2(cos(w), sin(w)) * sqrt((float(i) + .5) / float(n)) * k * wide; r += step(q.z - b, nr ? textureLod(uShadow, d, 0.).r : textureLod(uShadowB, d, 0.).r); } return r / float(n); }`;
export const AIR = /* glsl */`
uniform float uHaze; vec3 air(vec3 c, vec3 p) { float d = length(p - uEye); return mix(c, mix(vec3(.050, .047, .066), vec3(2.6, 3.0, 3.6), uK.x), 1. - exp(-d * d * uHaze)); }`;
export const RECT = /* glsl */`
uniform vec4 uRect, uCut; uniform float uCutZ, uClipY; uniform vec2 uRes;
bool away(vec3 w) { if (w.y < uClipY) return true; if (uOut < .5) return false; vec2 s = gl_FragCoord.xy / uRes * 2. - 1.; return s.x < uRect.x || s.y < uRect.y || s.x > uRect.z || s.y > uRect.w || w.z < uCutZ && s.x > uCut.x && s.y > uCut.y && s.x < uCut.z && s.y < uCut.w; }`;
export const SKY = /* glsl */`
uniform sampler2D uSkyTex; uniform float uSkyRot, uNight; 
float h21(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 skyCol(vec3 d) { vec2 uv = vec2(fract(atan(d.z, d.x) / 6.2831853 + .5 + uSkyRot), acos(clamp(d.y, -1., 1.)) / 3.14159265); vec3 t = textureLod(uSkyTex, uv, 0.).rgb; vec3 day = t * t * 9.; day = mix(vec3(dot(day, vec3(.2126, .7152, .0722))), day, .86) * 1.35; float e = max(d.y, 0.); vec3 night = mix(vec3(.050, .045, .060), vec3(.0035, .0055, .014), pow(e, .42)); night += vec3(.09, .045, .02) * exp(-e * 9.); 
  vec3 q = d * 160.; vec3 c = floor(q); float r = h21(c.xy + c.z * 17.3); vec3 f = fract(q) - .5; float s = step(.9955, r) * smoothstep(.32, .0, length(f)) * smoothstep(.03, .3, d.y); night += vec3(.8, .88, 1.) * s * (.12 + .5 * fract(r * 971.)); return mix(day, night, uNight); }`;
const FRAG = /* glsl */`
precision highp float; precision highp int; precision highp sampler2D;
in vec3 vW; in vec3 vN; in vec2 vU; in float vC; in vec3 vO; out vec4 o;
#ifdef LM
in vec2 vL; uniform sampler2D uLd, uLe, uLn;
#else
in vec4 vA; in vec4 vB; in float vZ;
#endif
#ifdef VCOL
in vec3 vCol;
#endif
uniform sampler2D uMap, uNrm, uMirror; uniform samplerCube uEnv; uniform mat4 uMirrorM; uniform vec2 uK, uR; uniform vec3 uTint, uEye, uSun, uSunE, uBoxA, uBoxB, uBoxC; uniform vec4 uM; /* rough, metal, normal scale, reflectivity */
uniform vec2 uRes; uniform vec4 uRect; uniform vec3 uWB; uniform float uTime, uMirrorOn, uClipY, uEnvOn, uEnvE, uEnvMip, uGrey, uGlow;
${OUT}
#ifdef WATER
${SKY}
#endif
const float PI = 3.14159265;
float lum(vec3 c) { return dot(c, vec3(.2126, .7152, .0722)); }
float hash(vec3 p) { p = fract(p * .3183099 + .1); p *= 17.; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float noise(vec3 x) { vec3 i = floor(x), f = fract(x); f = f * f * (3. - 2. * f); return mix(mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y), mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y), f.z); }
float fbm(vec3 p) { return noise(p) * .5 + noise(p * 2.03 + 3.1) * .27 + noise(p * 4.1 + 7.7) * .15 + noise(p * 8.3) * .08; }
vec3 bend(vec3 N, vec2 n) { vec3 q0 = dFdx(vW), q1 = dFdy(vW); vec2 s0 = dFdx(vU), s1 = dFdy(vU); vec3 a = cross(q1, N), b = cross(N, q0); vec3 t = a * s0.x + b * s1.x, u = a * s0.y + b * s1.y; float m = max(dot(t, t), dot(u, u)); float k = m == 0. ? 0. : inversesqrt(m); return normalize(t * (n.x * k) + u * (n.y * k) + N); }
#ifdef OUTDOOR
${SUNS}
${AIR}
#ifdef TURNED
uniform mat3 uRot;
#endif
#endif
#if defined(TURF) || defined(ROAD)
uniform mat3 uVi;
#endif
vec3 envAt(vec3 R, float rough) { vec3 d = R;
#ifdef BOXED
  vec3 a = (uBoxB - vW) / R, b = (uBoxA - vW) / R; vec3 m = max(a, b); float t = max(min(min(m.x, m.y), m.z), .01); d = vW + R * t - uBoxC;
#endif
  return textureLod(uEnv, vec3(d.x, d.y, d.z), sqrt(rough) * uEnvMip).rgb; }
vec2 brdf(float r, float nv) { const vec4 c0 = vec4(-1., -.0275, -.572, .022), c1 = vec4(1., .0425, 1.04, -.04); vec4 q = r * c0 + c1; float a = min(q.x * q.x, exp2(-9.28 * nv)) * q.x + q.y; return vec2(-1.04, 1.04) * a + q.zw; }
void main() { if (vW.y < uClipY) discard; { vec2 s = gl_FragCoord.xy / uRes * 2. - 1.; if (uOut > .5 && (s.x < uRect.x || s.y < uRect.y || s.x > uRect.z || s.y > uRect.w)) discard; } vec3 V = normalize(uEye - vW); vec3 Ng = normalize(vN); if (!gl_FrontFacing) Ng = -Ng; vec3 N = Ng;
#ifdef EMIT
  vec3 e0 = uTint; float edge = 1.; o = finish(e0 * mix(.82, 1., abs(dot(N, V))), 1.); return;
#endif
#ifdef FILM
  { vec3 t = texture(uMap, vU).rgb; o = finish(t * uTint, 1.); return; }
#endif
#ifdef LM
  vec3 d3 = texture(uLd, vL).rgb, e3 = texture(uLe, vL).rgb, dv = texture(uLn, vL).rgb * 2. - 1.;
#else
  vec3 d3 = vA.rgb, e3 = vB.rgb, dv = vec3(vA.a * 2. - 1., vB.a * 2. - 1., vZ);
#endif
#ifdef TURNED
  dv = uRot * dv; // a neighbour's house: its light was worked out in its own directions
#endif
  vec3 E = d3 * d3 * uR.x * uK.x + e3 * e3 * uR.y * uK.y * uWB; float k = clamp(length(dv), 0., 1.); vec3 Ld = k > .02 ? dv / max(length(dv), 1e-4) : N;
  float rough = uM.x, metal = uM.y; vec3 alb = uTint; float cavity = 0.;
#ifdef TEX
  vec3 tx = texture(uMap, vU).rgb; tx = mix(tx, vec3(lum(tx)), uGrey); alb *= tx;
#endif
#ifdef NRM
  vec3 nx = texture(uNrm, vU).rgb; vec2 nn = (nx.rg * 2. - 1.) * uM.z; N = bend(N, vec2(nn.x, -nn.y));
#ifdef PACKED
  rough *= nx.b;
#endif
#ifdef MRB
  { float mb = smoothstep(.47, .53, nx.b); rough = clamp(mix(2. * nx.b, 2. * (1. - nx.b), mb), .08, 1.) * uM.x; metal = mb; }
#endif
#endif
#ifdef VCOL
  alb = pow(vCol, vec3(2.2));
#endif
#ifdef TURF
  { // the lawn of a garden is the meadow of the valley (land.js): same grass, same colour, same place, no seam at the gate
    vec2 v = (uVi * vec3(vW.xz, 1.)).xy; vec3 big = texture(uMap, v / 23.7).rgb, g = texture(uMap, v / 2.6).rgb; float n = texture(uMap, v / 7.3 + .37).g / .0785, n2 = big.g / .0785, dry = clamp(n * .35 + n2 * .5 - .35, 0., 1.);
    alb = mix(vec3(.070, .118, .022), vec3(.135, .150, .040), dry) * (g / vec3(.0412, .0785, .0139)) * mix(.75, 1.15, clamp(n2 * .6, 0., 1.)) * TURF; vec2 b = (texture(uNrm, v / 2.6).rg * 2. - 1.) * mat2(uVi); N = normalize(Ng + vec3(b.x, 0., b.y) * .7 * smoothstep(45., 12., length(uEye - vW))); rough = 1.; }
#endif
#ifdef ROAD
  { // the gravel of the gardens is the gravel of the valley's ways (land.js): same stones, same place, same colour, no seam where they meet
    vec2 v = (uVi * vec3(vW.xz, 1.)).xy; alb = texture(uMap, v / 1.7).rgb * vec3(1.15, 1.42, 1.72) * .97; vec2 b = (texture(uNrm, v / 1.7).rg * 2. - 1.) * mat2(uVi); N = normalize(Ng + vec3(b.x, 0., b.y) * .75 * smoothstep(45., 15., length(uEye - vW))); rough = 1.; }
#endif
#ifdef LEAF
  { // clipped hedge: leaves laid on from its three sides, so that they never stretch
    vec3 f = cross(dFdx(vO), dFdy(vO)), w = abs(f) / max(length(f), 1e-9); w = max(w - .4, 0.); w /= w.x + w.y + w.z; vec2 a = vO.zy / .9, b = vO.xz / .9 + .3, c = vO.xy / .9 + .6; alb = texture(uMap, a).rgb * w.x + texture(uMap, b).rgb * w.y + texture(uMap, c).rgb * w.z;
    vec2 na = texture(uNrm, a).rg * 2. - 1., nb = texture(uNrm, b).rg * 2. - 1., nc = texture(uNrm, c).rg * 2. - 1.; vec3 t = vec3(0., -na.y, na.x) * w.x + vec3(nb.x, 0., nb.y) * w.y + vec3(nc.x, -nc.y, 0.) * w.z;
#ifdef TURNED
    t = uRot * t;
#endif
    N = normalize(Ng + t * .75); float k = fbm(vO * 1.1); alb *= mix(vec3(.62, .70, .80), vec3(1.55, 1.34, .92), k) * mix(.92, 1.14, clamp(Ng.y, 0., 1.)); rough = .8; }
#endif
#ifdef BOULDER
  { // weathered stone out of doors: grain, water marks, lichen, and moss where rain stays
    vec3 p = vO; float n = fbm(p * 1.4 + 3.), n2 = fbm(p * 5.3), gr = noise(p * 46.), l = fbm(p * 2.3 + 21.), l2 = noise(p * 19.); float tx1 = lum(tx) / .072;
    vec3 dn = fwidth(vN), dp = fwidth(vO); float wild = smoothstep(.06, .30, (dn.x + dn.y + dn.z) / max(dp.x + dp.y + dp.z, 1e-6)); /* a boulder is round, dressed stone is flat */ vec3 dressed = alb * vec3(1.62, 1.55, 1.46) * (.80 + .4 * n2) * mix(.90, 1.10, gr) * (.86 + .28 * n), Nd = N;
    alb = mix(vec3(.105, .102, .096), vec3(.285, .268, .238), smoothstep(.28, .70, n)) * (.55 + .9 * n2) * mix(.82, 1.18, gr) * mix(1., clamp(tx1, .5, 1.6), .45);
    float li = smoothstep(.55, .62, l + (l2 - .5) * .16); alb = mix(alb, mix(vec3(.30, .31, .22), vec3(.34, .26, .10), step(.62, noise(p * 3.1 + 5.))) * (.7 + .5 * l2), li * .55);
    float mo = smoothstep(.45, .68, fbm(p * 1.9 + 40.) + .24 * (Ng.y - .55)) * smoothstep(.1, .7, Ng.y); alb = mix(alb, vec3(.062, .088, .022) * (.6 + .9 * l2), mo * .8);
    N = normalize(Ng + (vec3(noise(p * 8.), noise(p * 8. + 9.), noise(p * 8. + 17.)) - .5) * .55 + (vec3(noise(p * 29.), noise(p * 29. + 9.), noise(p * 29. + 17.)) - .5) * .5); alb = mix(dressed, alb, wild); N = normalize(mix(Nd, N, wild)); rough = 1.; }
#endif
#ifdef STONE
  { cavity = vC * 2. - 1.; float n = fbm(vO * STONE), n2 = noise(vO * STONE * 7.); 
#if KIND == 0
    float v = 1. - smoothstep(.0, .09, abs(fbm(vO * STONE * .8 + n * 1.6) - .5)); alb *= .93 + .10 * n; alb = mix(alb, alb * vec3(.74, .74, .76), v * .30); alb *= mix(vec3(1.), vec3(.70, .58, .44), clamp(cavity * .75 + .06, 0., .8)); rough = mix(rough, .75, clamp(cavity, 0., 1.)) + (n2 - .5) * .1;
#elif KIND == 1
    vec3 pat = PATINA; float g = clamp(cavity * .9 + (n - .5) * 1.1 + max(N.y, 0.) * .12, 0., 1.); alb = mix(alb * (.75 + .5 * n), pat, g * .62); metal = mix(metal, .15, g * .6); rough = mix(rough - .06 * clamp(-cavity, 0., 1.), .72, g * .75);
#else
    alb *= .74 + .5 * n; alb *= mix(.92, 1.08, n2); alb *= mix(1.12, .62, clamp(cavity * .5 + .5, 0., 1.)); rough += (n2 - .5) * .15;
#endif
    N = normalize(N + (vec3(noise(vO * STONE * 31.), noise(vO * STONE * 31. + 9.), noise(vO * STONE * 31. + 17.)) - .5) * uM.z); }
#endif
  rough = clamp(rough, .07, 1.);
#ifdef RAKE
  { vec2 p = vW.xz; vec3 R[4] = vec3[4](vec3(-9.1, -40.1, 1.75), vec3(-6.2, -44.4, .95), vec3(-10.4, -23.3, 1.5), vec3(-7.4, -27.2, 1.35)); float d = 1e3; vec2 g = vec2(1., 0.); float w = 1.; for (int i = 0; i < 4; i++) { vec2 v = p - R[i].xy; float q = length(v) - R[i].z; if (q < d) { d = q; g = normalize(v); } } float ph; if (d < .62) ph = d; else { ph = p.x; g = vec2(1., 0.); } if (d < 0.) w = 0.; float f = 1. - smoothstep(.01, .05, fwidth(ph)); float s = ph * 6.2831853 / .115; N = normalize(N + vec3(g.x, 0., g.y) * cos(s) * .75 * w * f); alb *= 1. - .22 * w * f * (.5 - .5 * sin(s)); }
#endif
#ifdef WATER
  { vec2 q = vW.xz * 1.7; float t = uTime * .55; vec2 w = vec2(noise(vec3(q * 1.3, t)) - .5, noise(vec3(q * 1.3 + 9., t)) - .5) * .06 + vec2(noise(vec3(q * 4.1, t * 1.7)) - .5, noise(vec3(q * 4.1 + 5., t * 1.7)) - .5) * .035; N = normalize(vec3(w.x, 1., w.y)); alb = vec3(.012, .022, .020); rough = .07; }
#endif
  float nv = clamp(dot(N, V), 1e-3, 1.); vec3 F0 = mix(vec3(.04), alb, metal); float sheen = 1.;
#if defined(TURF) || defined(ROAD) || defined(DULL) || defined(BOULDER)
  sheen = .10; // grass, earth and rough stone break the light up; they do not mirror the sky
#elif defined(LEAF)
  sheen = .22;
#endif
  vec3 dif = alb * (1. - metal);
  float rel = mix(1., clamp(dot(N, Ld) * .5 + .5, 0., 1.) / max(dot(Ng, Ld) * .5 + .5, .3), k); rel = mix(rel, clamp(dot(N, Ld), 0., 1.) / max(dot(Ng, Ld), .35), k * .6); vec3 Ei = E * clamp(rel, 0., 1.9); vec3 Es = vec3(0.);
#ifdef OUTDOOR
  { float c = dot(N, uSun); if (c > 0. && uK.x > .001 && dot(Ng, uSun) > 0.) { float s = sunlit(vW, Ng, 8, 1.); Es = uSunE * (c * s * uK.x); vec3 H = normalize(V + uSun); float a = max(rough * rough, .01), nh = max(dot(N, H), 0.), q = nh * nh * (a * a - 1.) + 1.; vec3 F = F0 + (1. - F0) * pow(1. - max(dot(H, V), 0.), 5.); dif += min(a * a / (PI * q * q) * .25 / max(c * nv, .12) , 60.) * F * PI * step(.001, s) * sheen; } }
#endif
  float glare = sheen;
#ifdef OUTDOOR
  glare *= mix(.16, 1., metal); // the light worked out beforehand comes from the whole sky and many lamps: on stone steps it must not shine like one lamp
#endif
  vec3 c = dif * (Ei + Es) / PI;
  { vec3 H = normalize(V + Ld); float a = max(rough * rough, .03), nh = max(dot(N, H), 0.), nl = max(dot(N, Ld), 0.), q = nh * nh * (a * a - 1.) + 1.; vec3 F = F0 + (1. - F0) * pow(1. - max(dot(H, V), 0.), 5.); c += E * k * k * nl / max(dot(Ng, Ld), .4) * min(a * a / (PI * q * q) * .25 / max(nl * nv, .1), 30.) * F * glare; }
#ifdef VELVET
  c += alb * E * .55 * pow(1. - nv, 3.);
#endif
  if (uEnvOn > .5) { vec3 R = reflect(-V, N); vec2 ab = brdf(rough, nv); vec3 F = F0 * ab.x + ab.y; float oc = clamp(pow((lum(E) + .02) / uEnvE, .75), .0, 1.35); oc *= mix(1., clamp(1. - cavity * .7, .3, 1.), .8);
#ifdef WATER
    vec3 L = R.y > 0. ? skyCol(normalize(vec3(R.x, max(R.y, .02), R.z))) : vec3(0.); vec3 L2 = envAt(R, .05); L = mix(L2, L, smoothstep(.05, .4, R.y)); F = vec3(.02 + .98 * pow(1. - nv, 5.)); oc = 1.;
#else
    vec3 L = envAt(R, rough);
#endif
#ifdef MIRROR
    if (uMirrorOn > .5 && Ng.y > .9 && abs(vW.y) < .03) { vec4 m = uMirrorM * vec4(vW, 1.); vec2 u = m.xy / m.w + (N.xz - Ng.xz) * .10; float f = smoothstep(.0, .04, min(min(u.x, u.y), min(1. - u.x, 1. - u.y))); vec4 M = textureLod(uMirror, clamp(u, .002, .998), clamp(sqrt(rough) * 6.2 - .6, 0., 6.)); L = mix(L, M.rgb, f * step(.0, m.w)); oc = mix(oc, 1., .75 * f); F *= mix(.42, 1.25, uM.w); }
#endif
#ifdef OUTDOOR
    if (Ng.y > .9 && uM.w > .01 && uM.w < .35) F *= .35; // weathered paving does not mirror the sky as a polished floor would
#endif
#ifdef PRINT
    F *= .08; // matt paper: a sheen would grey the ink
#endif
    c += L * F * oc * sheen; }
#ifdef GLASS
  { float f = .04 + .96 * pow(1. - nv, 5.); vec3 L = uEnvOn > .5 ? envAt(reflect(-V, N), .06) : vec3(0.); o = finish(L * f * .8, 1.); float al = clamp(f * .7 + .015, 0., .75); o = vec4(o.rgb * step(.0, 1.), al); if (uOut < .5) o = vec4(L * f, al); return; }
#endif
  c += alb * uGlow;
#ifdef OUTDOOR
  c = air(c, vW);
#endif
#ifdef DEBUG
  if (DEBUG == 1) c = E * .5; if (DEBUG == 2) c = alb * 1.2; if (DEBUG == 3) c = N * .5 + .5; if (DEBUG == 4) c = Ld * .5 + .5; o = vec4(c, 1.); return;
#endif
#ifdef PRINT
  o = finish(c, texture(uMap, vU).a); // the name on a front has no ground of its own
#else
  o = finish(c, 1.);
#endif
}`;
// what grows or lies about in a garden has its own surface; kinds as the shader knows them
export const grown = (m, open, planar) => m === 'hedge' ? { LEAF: 1 } : !open ? {} : m === 'grass' ? { TURF: '1.' } : m === 'moss' ? { TURF: 'vec3(.70, .80, .85)' } : m === 'gravel' ? { ROAD: 1 } : m === 'granite' && !planar ? { BOULDER: 1 } : /^(leafgrass|soil|gravel|earth|pebble)/.test(m) ? { DULL: 1 } : {};
const U0 = () => ({ uMap: { value: WHITE }, uNrm: { value: FLAT }, uTint: { value: new T.Vector3(1, 1, 1) }, uM: { value: new T.Vector4(.8, 0, 1, 0) }, uGrey: { value: 0 }, uGlow: { value: 0 }, uQo: { value: new T.Vector3() }, uQs: { value: new T.Vector3(1, 1, 1) }, uUV: { value: new T.Vector4(0, 0, 1, 1) }, uR: { value: new T.Vector2(1, 1) }, uNs: { value: 1 }, uRot: { value: new T.Matrix3() } });
const dbg = +new URLSearchParams(globalThis.location?.search).get('dbg'); export function make(defines, own, zone) { defines = Object.fromEntries(Object.entries(defines).sort()); /* same set, same program */ if (dbg) defines.DEBUG = dbg; const u = { ...U0(), ...zone.u, ...own }; /* own last: vertex-lit things carry their own light range */ for (const k in G) u[k] = G[k]; return new T.RawShaderMaterial({ glslVersion: T.GLSL3, vertexShader: VERT, fragmentShader: FRAG, defines, uniforms: u }); }
export const zoneUniforms = (z, id) => { const [x0, z0, x1, z1] = z.rect, open = z.open; const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, y = Math.min(2.6, z.h * .42); return { uLd: { value: LIT }, uLe: { value: BLACK }, uLn: { value: UP }, uR: { value: new T.Vector2(z.lm.rd, z.lm.re) }, uEnv: { value: blackCube }, uEnvE: { value: 1 }, uEnvMip: { value: 6 }, uBoxA: { value: new T.Vector3(x0, 0, z0) }, uBoxB: { value: new T.Vector3(x1, z.h, z1) }, uBoxC: { value: new T.Vector3(cx, y, cz) }, uG: { value: 1 }, uRect: { value: new T.Vector4(-9, -9, 9, 9) } }; };
export const skyMaterial = () => new T.RawShaderMaterial({ glslVersion: T.GLSL3, side: T.BackSide, depthWrite: false, uniforms: { ...G, uG: { value: 1 } }, vertexShader: `precision highp float; in vec3 position; uniform mat4 viewMatrix, projectionMatrix; out vec3 d; void main() { d = position; vec4 p = projectionMatrix * vec4(mat3(viewMatrix) * position * 100., 1.); gl_Position = p.xyww; }`, fragmentShader: `precision highp float; in vec3 d; out vec4 o; ${OUT} ${SKY} void main() { o = finish(skyCol(normalize(d)), 1.); }` });
export const depthMaterial = () => new T.RawShaderMaterial({ glslVersion: T.GLSL3, side: T.DoubleSide, uniforms: {}, vertexShader: 'precision highp float; in vec4 position; uniform mat4 modelMatrix, viewMatrix, projectionMatrix; void main() { gl_Position = projectionMatrix * viewMatrix * modelMatrix * vec4(position.xyz, 1.); }', fragmentShader: 'precision highp float; out vec4 o; void main() { o = vec4(1.); }' });
