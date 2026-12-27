/* The walk: a gate, then one continuous route through the house, filmed for real.
   Scrolling, swiping or a held key sets the walking speed, never a distance to catch up on, so the walk stops when the visitor stops.
   TOUR (tour.js) holds the route, the names pinned to places, and where each frame of footage sits in seg/. */
{
const $ = id => document.getElementById(id), calm = matchMedia('(prefers-reduced-motion: reduce)');
const track = (name, data) => { (window.dataLayer = window.dataLayer || []).push({ event: name, ...data }); };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v)), mix = (a, b, t) => a + (b - a) * t;
const smooth = (a, b, v) => { v = clamp((v - a) / (b - a)); return v * v * (3 - 2 * v); };
const answers = { group: 12, groupSet: false, love: [], month: '', from: '', till: '', call: '' };

/* ---------- the route ---------- */
const EVE = 6.5, GROUP = 5.5, JOIN = 1.5, MONTH = 5.5, RISE = 5, OPEN = 2.2, END = 9, TOP = 2.8, CRUISE = 1.35, LEAD = 2.3;   // length of a join; the two moments at the fire; fastest walk; how far it may coast (seconds)
// each stretch carries its own clock (t, every TS frames): the camera's fast turns are slowed so nothing whips past
const TS = TOUR.ts; let v_ = 0; const SPANS = TOUR.spans.map(([a, b, place, cut, t]) => { const s = { a, b, place, cut, t, v: v_ }; v_ += t.at(-1); s.e = v_; return s; });
const FIRE = v_, LIT = FIRE + EVE, QM = LIT + GROUP, RS = QM + MONTH, SAND = RS + RISE; let TOTAL = SAND;
const spanAt = v => { for (let i = SPANS.length - 1; i > 0; i--) if (v >= SPANS[i].v) return i; return 0; };
const frameIn = (i, v) => { const s = SPANS[i], t = s.t; v -= s.v; if (v <= 0) return s.a; if (v >= t.at(-1)) return s.b; let lo = 0, hi = t.length - 1; while (hi - lo > 1) { const m = lo + hi >> 1; if (t[m] <= v) lo = m; else hi = m; } return Math.min(s.b, s.a + (lo + (v - t[lo]) / (t[hi] - t[lo])) * TS); };
const frameAt = v => frameIn(spanAt(v), v);
const viewOf = f => { for (const s of SPANS) if (f >= s.a - .5 && f <= s.b + .5) { const q = clamp((f - s.a) / TS, 0, s.t.length - 1.001), i = q | 0; return s.v + s.t[i] + (s.t[i + 1] - s.t[i]) * (q - i); } return null; };
const startOf = place => SPANS.find(s => s.place === place).v;
// where each bedroom's door is passed on the way through the house
const HOUSE = TOUR.asks.map(a => ({ id: a.id, x: a.x, from: viewOf(a.a) - .35, to: (viewOf(a.b) ?? viewOf(a.b - TS)) + .55 }));

/* ---------- renderer ---------- */
let gl; try { if (!window.THREE) throw 0; gl = new THREE.WebGLRenderer({ canvas: $('view'), antialias: false, powerPreference: 'high-performance' }); } catch (e) { document.body.classList.add('nogl'); document.body.classList.remove('shut'); }
let entered = false, goto = () => {}, redrawSeats = () => {};
if (gl) {
const T = THREE, C = gl.getContext();
gl.autoClear = false; gl.setClearColor(0x1C140C); gl.outputEncoding = T.LinearEncoding;
let W, H, dpr, tall;
const uTime = { value: 0 }, uRes = { value: new T.Vector2() };
const NOISE = `float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y);}
float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*ns(p);p=p*2.03+7.1;a*=.5;}return s;}`;
const loader = new T.TextureLoader();
const pic = u => { const t = loader.load(window.PICS?.[u] || u); t.minFilter = T.LinearFilter; t.generateMipmaps = false; return t; };
const blank = new T.DataTexture(new Uint8Array([28, 20, 12, 255]), 1, 1); blank.needsUpdate = true;

/* ---------- footage ----------
   The film is cut in 4-second files. Each is fetched a little ahead of the visitor, decoded in half-second groups,
   and the frames near the visitor stay on the graphics card, so walking either way is smooth. */
const GOP = 10, SEG = 120, VW = TOUR.w || 1024, VH = TOUR.h || 576;
const reel = {
  seg: new Map(), busy: 0, gops: new Map(), slots: [], out: 0, max: /Mobi|Android|iPhone|iPad/.test(navigator.userAgent) ? 5 : 6, got: 0, sent: 0, redo: {}, shown: new Set(), dec: null, vid: null,
  async bytes(i) { if (window.SEGS) { await window.SEGS(i); return window.SEGDATA(i); } const r = await fetch(`seg/w${String(i).padStart(3, '0')}.mp4`); if (!r.ok) throw 0; return r.arrayBuffer(); },
  fetch(i) {
    const s = this.seg.get(i); if (s) { s.used = performance.now(); return s; }
    if (this.busy >= 4) return null; const n = { used: performance.now(), buf: null }; this.seg.set(i, n); this.busy++;
    this.bytes(i).then(b => { n.buf = b; }, () => setTimeout(() => this.seg.delete(i), 900)).finally(() => { this.busy--; });
    if (this.seg.size > 150) { let o = null; for (const [k, v] of this.seg) if (v.buf && (!o || v.used < o[1].used)) o = [k, v]; if (o) this.seg.delete(o[0]); } return n;
  },
  open() {
    if (this.dec && this.dec.state === 'configured') return;
    const cfg = { codec: TOUR.codec, codedWidth: VW, codedHeight: VH, optimizeForLatency: true }; if (TOUR.avcc) cfg.description = Uint8Array.from(atob(TOUR.avcc), c => c.charCodeAt(0));
    this.dec = new VideoDecoder({ output: f => { const g = this.gops.get(f.timestamp / GOP | 0); try { this.store(f.timestamp, f); } finally { f.close(); } if (g && ++g.n === GOP) this.finish(g); }, error: () => { this.fails = (this.fails || 0) + 1; this.out = 0; this.flushing = false; for (const [k, g] of this.gops) if (!g.done) this.drop(k); if (this.fails > 3) this.noDec = true; } });
    this.dec.configure(cfg);
  },
  finish(g) { if (!g.done) { g.done = true; this.out = Math.max(0, this.out - 1); } },
  lost() { this.gops.clear(); this.slots = []; this.out = 0; this.flushing = false; this.shown.clear(); this.max = 3; try { this.dec?.close(); } catch (e) {} this.dec = null; film.last = filmMat.uniforms.last = overMat.uniforms.last = null; },
  slot() {
    if (this.slots.length) return this.slots.pop();
    const t = new T.Texture(), id = C.createTexture(); gl.state.bindTexture(C.TEXTURE_2D, id);
    C.texImage2D(C.TEXTURE_2D, 0, C.RGBA, VW, VH, 0, C.RGBA, C.UNSIGNED_BYTE, null); for (const [k, v] of [[C.TEXTURE_MIN_FILTER, C.LINEAR], [C.TEXTURE_MAG_FILTER, C.LINEAR], [C.TEXTURE_WRAP_S, C.CLAMP_TO_EDGE], [C.TEXTURE_WRAP_T, C.CLAMP_TO_EDGE]]) C.texParameteri(C.TEXTURE_2D, k, v);
    const p = gl.properties.get(t); p.__webglTexture = id; p.__webglInit = true; return t;
  },
  store(f, src) {
    const k = f / GOP | 0, g = this.gops.get(k); if (!g || g.f[f % GOP]) return;
    const t = this.slot(); gl.state.activeTexture(C.TEXTURE0); gl.state.bindTexture(C.TEXTURE_2D, gl.properties.get(t).__webglTexture);
    C.pixelStorei(C.UNPACK_FLIP_Y_WEBGL, false); C.pixelStorei(C.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false); C.pixelStorei(C.UNPACK_ALIGNMENT, 4);
    C.texSubImage2D(C.TEXTURE_2D, 0, 0, 0, C.RGBA, C.UNSIGNED_BYTE, src); gl.state.unbindTexture(); g.f[f % GOP] = t; this.got++;
  },
  drop(k) { const g = this.gops.get(k); if (!g) return; this.gops.delete(k); for (const t of g.f) if (t) this.slots.push(t); },
  // list: the frames wanted soonest first; far: frames to fetch ahead
  aim(list, far) {
    const now = performance.now(), want = [...new Set(list.map(f => clamp(f, 0, TOUR.n - 1) / GOP | 0))].slice(0, this.max);
    for (const k of want) { const g = this.gops.get(k); if (g) { g.used = now; if (g.done && g.f.includes(null) && !this.noDec && !this.shown.has(k) && (this.redo[k] = (this.redo[k] || 0) + 1) < 4) this.drop(k); } this.fetch(k * GOP / SEG | 0); }
    for (const f of far) if (this.busy < 3) this.fetch(clamp(f, 0, TOUR.n - 1) / SEG | 0);
    if (!window.VideoDecoder || this.noDec) return this.seek(list[0]);
    if (this.out && !this.flushing && now - this.sent > 45) { this.flushing = true; const left = [...this.gops.values()].filter(g => !g.done); this.dec.flush().catch(() => {}).finally(() => { this.flushing = false; left.forEach(g => this.finish(g)); }); }
    for (const k of want) {
      if (this.out >= 2) break; if (this.gops.has(k)) continue;
      const s = this.seg.get(k * GOP / SEG | 0); if (!s || !s.buf) continue;
      while (this.gops.size >= this.max) { let o = null; for (const [q, g] of this.gops) if (g.done && !want.includes(q) && !this.shown.has(q) && (!o || g.used < o[1])) o = [q, g.used]; if (!o) for (let j = want.length - 1; j > want.indexOf(k) && !o; j--) { const g = this.gops.get(want[j]); if (g && g.done && !this.shown.has(want[j])) o = [want[j]]; }   // the nearest step always wins over one further on
        if (!o) { if (this.gops.size >= this.max + 2) return; break; } this.drop(o[0]); }
      this.decode(k, s.buf);
    }
  },
  decode(k, buf) {
    const g = { f: Array(GOP).fill(null), used: performance.now(), done: false, n: 0 }; this.gops.set(k, g);
    try {
      this.open(); const i = k * GOP / SEG | 0, z = TOUR.sizes[i], at = k * GOP - i * SEG; let p = TOUR.start[i]; for (let q = 0; q < at; q++) p += z[q];
      for (let q = 0; q < GOP && at + q < z.length; q++) { this.dec.decode(new EncodedVideoChunk({ type: q ? 'delta' : 'key', timestamp: k * GOP + q, duration: 1, data: new Uint8Array(buf, p, z[at + q]) })); p += z[at + q]; }
      this.out++; this.sent = performance.now();
    } catch (e) { this.gops.delete(k); this.noDec = true; }
  },
  // browsers without frame-by-frame decoding: one hidden video, moved to the frame we need
  seek(f) {
    if (this.wait) return; f = Math.round(f); if (this.has(f)) return; const i = f / SEG | 0, s = this.seg.get(i); if (!s || !s.buf) return;
    if (!this.vid) { this.vid = document.createElement('video'); this.vid.muted = this.vid.playsInline = true; this.vid.preload = 'auto'; }
    const v = this.vid; this.wait = true; const done = () => { this.wait = false; const k = f / GOP | 0; if (!this.gops.has(k)) { while (this.gops.size >= this.max) { let o = null; for (const [q, g] of this.gops) if (!o || g.used < o[1]) o = [q, g.used]; this.drop(o[0]); } this.gops.set(k, { f: Array(GOP).fill(null), used: performance.now(), done: true }); } try { this.store(f, v); } catch (e) {} };
    const go = () => { v.onseeked = done; v.currentTime = (f % SEG + .5) / 30; };
    if (this.vseg !== i) { this.vseg = i; if (v.src) URL.revokeObjectURL(v.src); v.src = URL.createObjectURL(new Blob([s.buf], { type: 'video/mp4' })); v.onloadeddata = go; v.onerror = () => { this.wait = false; }; v.load(); } else go();
  },
  has(f) { const g = this.gops.get(f / GOP | 0); return !!(g && g.f[f % GOP]); },
  get(f) {                                                     // the frame, or the nearest one we hold
    f = clamp(Math.round(f), 0, TOUR.n - 1); const at = q => q >= 0 && q < TOUR.n ? this.gops.get(q / GOP | 0)?.f[q % GOP] : null;
    return at(f) || at(f - 1) || at(f + 1) || null;
  } };

const fireN = pic('fire_n.jpg'), fireL = pic('fire_l.jpg'), fireD = pic('fire_day.jpg'), uVw = { value: new T.Vector4(.5, .3917, .4507, .3525) }, uEv = { value: 0 }, uLive = { value: new T.Vector3() };
const uTaps = { value: [0, 1, 2, 3, 4].map(() => new T.Vector4(0, 0, 99, 0)) };
const filmUniforms = () => ({ tA: { value: blank }, tB: { value: blank }, mA: { value: new T.Vector3() }, mB: { value: new T.Vector3() }, mx: { value: 0 }, tN: { value: fireN }, tL: { value: fireL }, tD: { value: fireD }, vw: uVw, ev: uEv, live: uLive, fin: { value: 0 }, lit: { value: 0 }, res: uRes, time: uTime, ctr: { value: new T.Vector2() }, half_: { value: new T.Vector2(1, 1) }, soft: { value: 0 }, dim: { value: 1 }, arch: { value: 0 }, burn: { value: 0 }, alpha: { value: 1 }, pano: { value: 0 }, turn: { value: 0 }, yaw: { value: 0 }, pitch: { value: 0 }, tanv: { value: .5 }, heartp: { value: new T.Vector2() }, pr: { value: new T.Vector4() }, pq: { value: new T.Vector2(1, 1) }, tP: { value: blank }, taps: uTaps });
const filmFrag = `precision highp float;uniform sampler2D tA,tB,tN,tL,tD;uniform vec4 vw;uniform float ev;uniform vec3 live;uniform vec2 res,ctr,half_;uniform vec3 mA,mB;uniform float mx,fin,lit,time,soft,dim,arch,burn,alpha,pano,turn,yaw,pitch,tanv,hot;uniform vec2 heartp;uniform vec4 pr;uniform vec2 pq;uniform sampler2D tP;uniform vec4 taps[5];${NOISE}
vec3 at(sampler2D t,vec2 u){u=clamp(u,.001,.999);u.y=1.-u.y;return texture2D(t,u).rgb;}
vec3 wide(vec2 u,float ya){vec2 q=(u-.5)*2.*vec2(tanv*1.7778,tanv);vec3 d=normalize(vec3(q.x,-q.y,1.));float a=cos(pitch),b=sin(pitch);d=vec3(d.x,a*d.y+b*d.z,-b*d.y+a*d.z);a=cos(ya);b=sin(ya);d=vec3(a*d.x+b*d.z,d.y,-b*d.x+a*d.z);
  vec2 t=vec2((atan(d.x,d.z)*pr.z-pr.x)/pq.x,((1.5708+asin(clamp(d.y,-1.,1.)))*pr.z-pr.y)/pq.y);return texture2D(tP,vec2(clamp(t.x,.002,.998),1.-clamp(t.y,.002,.998))).rgb*1.1;}
void main(){
  vec2 f=gl_FragCoord.xy,u=(f-ctr)/(2.*half_)+.5;float al=alpha;vec3 rim=vec3(0.);float ring=0.;
  if(arch>0.){                                                 // walking past the end of a clay wall: this space slides behind it, the next one appears beyond
    float k=arch*arch*(3.-2.*arch),x=f.x/res.x+(ns(vec2(f.y/res.y*7.,3.))-.5)*.022,wd=max(.42,.30*res.y/res.x),L=1.04-k*(1.12+wd),R=L+wd;if(x>R)discard;
    if(x>L){vec2 p=vec2((x-L)*res.x/res.y,f.y/res.y);float b=fbm(p*vec2(5.,9.)),q=(x-L)/wd;vec3 ad=vec3(.70,.51,.33)*(.60+.62*b);ad*=.26+.62*pow(1.-q,3.)+.42*pow(q,5.);ad*=1.-.35*smoothstep(.10,.0,q)-.25*smoothstep(.93,1.,q);rim=ad;ring=1.;}
    else{u.x+=k*.10;rim=vec3(.05,.03,.02);ring=.62*smoothstep(.16,0.,L-x);}}
  if(burn>0.){vec2 h=(f-heartp)/res.y;float n=fbm(f/res.y*7.+time*.2)*.34+ns(f/res.y*38.)*.06;float d=length(h)+n-.2;float R=burn*1.65;if(d<R)discard;al=1.;rim=vec3(1.,.56,.2)*exp(-(d-R)*26.);}
  for(int i=0;i<5;i++)if(taps[i].w>.5&&taps[i].w<1.5){vec2 d=(u-taps[i].xy)*vec2(1.78,1.);float l=length(d),a=taps[i].z;vec3 c0=texture2D(tA,vec2(u.x,1.-u.y)).rgb;float wet=smoothstep(.0,.07,c0.g-c0.r+.02)*smoothstep(.62,.5,u.y);float w=sin(l*70.-a*10.)*exp(-l*5.)*exp(-a*1.2)*smoothstep(0.,.2,a)*smoothstep(a*.42+.06,a*.42-.05,l);u+=normalize(d+1e-4)*w*.016*wet;}
  // nothing stands still when the visitor does: water keeps moving, leaves sway, lamps breathe
  if(live.x+live.y+live.z>0.&&pano<=0.&&fin<1.){vec3 c0=texture2D(tA,vec2(u.x,1.-u.y)).rgb;float wet=live.x*smoothstep(.0,.07,c0.g-c0.r+.01)*smoothstep(.66,.5,u.y)*smoothstep(.12,.3,c0.b);vec2 q=u*vec2(26.,60.);vec2 r=vec2(ns(q+vec2(time*.9,time*.5))-.5,ns(q.yx*.7+vec2(-time*.8,time*1.1))-.5);u+=r*vec2(.0075,.0052)*wet;
    float leaf=live.y*smoothstep(.02,.10,c0.g-max(c0.r,c0.b))*smoothstep(.95,.7,u.y);u+=vec2(sin(time*1.25+u.x*17.+u.y*9.)+.5*sin(time*2.3+u.x*31.),.4*sin(time*1.7+u.x*23.))*.0016*leaf;ring=max(ring,0.);}
  vec2 px=vec2(1./${VW}.,1./${VH}.);
  vec2 ua=.5+(u-.5-mA.xy)/(1.+mA.z),ub=.5+(u-.5-mB.xy)/(1.+mB.z);vec3 a=at(tA,ua),b=at(tB,ub),c=mix(a,b,mx);if(turn>0.&&turn<1.&&pano>0.){float sl=turn*1.15;ua.x=u.x+sl*.85;c=at(tA,ua);}
  vec3 n4=mix(at(tA,ua+px)+at(tA,ua-px),at(tB,ub+px)+at(tB,ub-px),mx)*.5;
  if(turn<=0.)c+=clamp(c-n4,-.06,.06)*.55;
  if(pano>0.){float xb=turn<1.?1.08-turn*1.25:-1.;vec3 w=wide(u,yaw+(turn<1.?(1.-turn)*.95:0.));c=mix(c,w,smoothstep(xb-.10,xb+.10,u.x));}
  vec2 qf=vec2(vw.x+(u.x-.5)*vw.z,vw.y+(u.y-.5)*vw.w),qc=clamp(qf,.0015,.9985);if(fin>0.)c=mix(c,texture2D(tD,qc).rgb,fin);
  if(live.z>0.){float g=smoothstep(.72,.95,min(c.r,c.g+.06))*smoothstep(.10,.28,c.r-c.b);c*=1.+live.z*g*(.10*ns(vec2(time*3.1,u.x*5.))-.05);}
  float l=dot(c,vec3(.3,.59,.11));c=pow(max(c,0.),vec3(1.09));c=mix(vec3(l),c,1.05)*vec3(1.015,.99,.955);
  for(int i=0;i<5;i++)if(taps[i].w>1.5){vec2 d=(u-taps[i].xy)*vec2(1.78,1.);float a=taps[i].z;float g=exp(-dot(d,d)*(taps[i].w>2.5?26.:16.))*smoothstep(0.,.18,a)*exp(-a*.95);c+=c*vec3(1.25,.72,.26)*g*1.5+vec3(.16,.085,.025)*g;}
  if(fin>0.&&ev>0.){vec2 q=qc;c*=mix(vec3(1.),vec3(1.06,.60,.42),smoothstep(0.,.45,ev));float fl=.86+.14*ns(vec2(time*5.,1.))+.05*sin(time*13.);vec3 n0=texture2D(tN,q).rgb;n0+=n0*smoothstep(.55,.62,q.y)*smoothstep(.45,.8,max(n0.r,n0.g))*sin(time*2.+q.x*900.+q.y*700.)*.35;vec3 n=n0*1.35,l2=texture2D(tL,q).rgb*fl*1.25;vec3 s=mix(n,l2,lit);
    vec2 p=(u-vec2(.5,.335))*vec2(1.778,1.)*6.4;float y=p.y;float k=fbm(vec2(p.x*2.4,y*1.5-time*1.9)),k2=fbm(vec2(p.x*5.+9.,y*2.6-time*3.1));
    float w=(.62-.42*y)*(.55+.45*lit);float x=abs(p.x+(k-.5)*1.1*smoothstep(0.,1.2,y));float b2=(1.-x/max(w,.02))*smoothstep(-.12,.1,y)*(1.-smoothstep(.55,1.55,y+k2*.55))+(k-.5)*.9*smoothstep(.1,.9,y);
    b2=clamp(b2,0.,1.)*smoothstep(.02,.12,w)*smoothstep(1.05,.6,abs(p.x))*smoothstep(1.7,1.25,y)*lit;vec3 fc=vec3(1.5,.62,.13)*smoothstep(.05,.45,b2)+vec3(.9,.72,.28)*smoothstep(.35,.85,b2);
    s+=fc+vec3(.75,.32,.09)*lit*exp(-dot(p*vec2(.8,1.)-vec2(0.,.35),p*vec2(.8,1.)-vec2(0.,.35))*.55)*.38*fl;c=mix(c,s,fin*smoothstep(.25,1.,ev));}
  vec2 v=f/res-.5;c*=1.-dot(v,v)*.42;c*=1.-.42*smoothstep(-.24,-.5,v.y)-.34*smoothstep(.36,.5,v.y);
  float e=1.;if(soft>0.)e=mix(1.,smoothstep(0.,.13,u.y)*smoothstep(1.,.9,u.y),soft);
  e*=step(0.,u.y)*step(u.y,1.);e=mix(e,smoothstep(-.09,.0,qf.y),fin);c=mix(vec3(.075,.052,.034),c,e)*dim;
  c=mix(c,rim,ring);if(burn>0.)c+=rim;c+=(hash(f+fract(time)*91.)-.5)*.016;gl_FragColor=vec4(c,al);}`;
const filmMat = new T.ShaderMaterial({ uniforms: filmUniforms(), vertexShader: 'void main(){gl_Position=vec4(position.xy,0.,1.);}', fragmentShader: filmFrag, depthTest: false, depthWrite: false });
const filmScene = new T.Scene(), flat = new T.Camera(), quad = new T.Mesh(new T.PlaneGeometry(2, 2), filmMat); quad.frustumCulled = false; filmScene.add(quad);
const overMat = new T.ShaderMaterial({ uniforms: filmUniforms(), vertexShader: filmMat.vertexShader, fragmentShader: filmFrag, transparent: true, depthTest: false, depthWrite: false }), overScene = new T.Scene(), overQuad = new T.Mesh(quad.geometry, overMat); overQuad.frustumCulled = false; overScene.add(overQuad);
const doorMat = new T.ShaderMaterial({ uniforms: filmMat.uniforms, vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: filmFrag, side: T.DoubleSide });
// where the picture sits on screen: it overfills the screen a little so you can lean and look; on a phone you see a tall slice and can look left and right
let grip = 0, gripOn = false;                                 // pressed and held: the picture comes closer and turns with the hand
const look = { x: 0, y: 0, tx: 0, ty: 0, free: 0 }, lean = look, ASP = 16 / 9; let zoom = 1;
function frame() {
  const hh = (tall ? Math.max(H * .37, W / ASP / 2) : Math.max(H, W / ASP) / 2 * 1.07) * (1 + .30 * grip), hw = hh * ASP, sway = calm.matches || prog > RS ? 0 : 1, t = uTime.value;
  const r = { x: W / 2 - look.x * (hw - W / 2) * (tall ? .96 : .8) + Math.sin(t * .31) * W * .002 * sway, y: tall ? H * (.63 + .08 * smooth(FIRE, LIT, prog)) + look.y * grip * H * .1 : H / 2 + look.y * (hh - H / 2) * .8 + Math.sin(t * .43 + 1) * H * .002 * sway, hw, hh };
  if (zoom !== 1) { const py = r.y + (.335 - .5) * 2 * hh; r.y = py + (.5 - .335) * 2 * hh * zoom; r.x = W / 2 + (r.x - W / 2) * zoom; r.hw *= zoom; r.hh *= zoom; }
  return r;
}
function place(r, u = filmMat.uniforms) { u.ctr.value.set(r.x * dpr, r.y * dpr); u.half_.value.set(r.hw * dpr, r.hh * dpr); u.soft.value = tall ? 1 : 0; }

/* ---------- the gate ---------- */
const gate = new T.Scene(), gcam = new T.PerspectiveCamera(40, 1, .02, 60); let gD = 12;
const px = (x, y) => [(x - 720) / 100, (450 - y) / 100], open_ = { value: 0 }, dawn = { value: 0 };
const layer = (d, l, o = {}) => new T.ShaderMaterial({ uniforms: { d: { value: d }, l: { value: l }, h: { value: o.hole || blank }, k: open_, w: dawn, time: uTime, useH: { value: o.hole ? 1 : 0 }, flip: { value: o.flip ? 1 : 0 }, op: { value: 1 }, dimmer: { value: o.dim || 1 } }, transparent: !o.solid, depthWrite: false, side: T.DoubleSide,
  vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D d,l,h;uniform float k,w,useH,flip,op,time,dimmer;varying vec2 v;void main(){vec2 u=v;if(flip>.5)u.x=1.-u.x;vec4 a=texture2D(d,u),b=texture2D(l,u);float g=k*(.97+.03*sin(time*3.1)*sin(time*1.7));vec3 c=mix(a.rgb*(.55+.75*w),b.rgb,g);float al=a.a*op;if(useH>.5)al=1.-texture2D(h,u).r;gl_FragColor=vec4(c*dimmer,al);}` });
const wd = pic('wall_d.jpg'), wl = pic('wall_l.jpg'), hole = pic('hole.png'), ld = pic('leaf_d.png'), ll = pic('leaf_l.png'), lampT = pic('lamp.png'), plantT = pic('plants.png');
const add = (m, x, y, z, o) => { m.position.set(x, y, z); m.renderOrder = o; gate.add(m); return m; };
const portal = add(new T.Mesh(new T.PlaneGeometry(6, 10), doorMat), 0, 0, -1.6, 0);
const leaves = [[567, 152, 0], [877, 160, 1]].map(([x, w, right]) => { const g = new T.Group(), [hx, ty] = px(x, 200); g.position.set(hx, ty - 3.37, -.03); const m = new T.Mesh(new T.PlaneGeometry(w / 100, 6.74), layer(ld, ll, { flip: right })); m.position.x = (right ? -1 : 1) * w / 200; m.renderOrder = 1; g.add(m); gate.add(g); return g; });
add(new T.Mesh(new T.PlaneGeometry(14.4, 9), layer(wd, wl, { hole })), 0, 0, 0, 2);
const seam = add(new T.Mesh(new T.PlaneGeometry(3.4, 7.4), new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, uniforms: { time: uTime, k: open_, w: dawn }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: 'uniform float time,k,w;varying vec2 v;void main(){float x=abs(v.x-.5);float a=exp(-x*150.)*1.1+exp(-x*13.)*.17;a*=smoothstep(.0,.05,v.y)*smoothstep(1.,.86,v.y);gl_FragColor=vec4(vec3(1.,.62,.27)*a*w*(1.-smoothstep(.18,.62,k))*(.82+.18*sin(time*1.3)),1.);}' })), ...px(719, 535), .02, 3);
const plants = add(new T.Mesh(new T.PlaneGeometry(7, 3.6), layer(plantT, plantT, { dim: .8 })), 0, 0, 0, 7), lampG = new T.Group(); lampG.renderOrder = 6; gate.add(lampG);
const lampM = new T.Mesh(new T.PlaneGeometry(2.1, 2.6), layer(lampT, lampT)); lampM.renderOrder = 6; lampG.add(lampM);


const inkMat = t => new T.ShaderMaterial({ transparent: true, depthWrite: false, depthTest: false, uniforms: { t: { value: t }, k: { value: 0 } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `uniform sampler2D t;uniform float k;varying vec2 v;${NOISE}void main(){vec4 c=texture2D(t,v);float n=ns(v*vec2(60.,16.))*.35+v.x*.65;float r=smoothstep(n-.05,n+.12,k*1.2);float hot=smoothstep(.25,0.,abs(k*1.2-n-.05))*step(k,.99);gl_FragColor=vec4(c.rgb*(1.12+hot*.8),c.a*r);}` });
const lettering = [['w_oracle.png', 578, 176], ['w_sanctuary.png', 1002, 253], ['w_siwa.png', 303, 118]].map(([u, w, h]) => [pic(u), w, h]);
let title = []; const titleG = new T.Group(); titleG.renderOrder = 9; gate.add(titleG);
function setTitle() {
  const was = title[0]?.material.uniforms.k.value || 0; title.forEach(m => titleG.remove(m)); title = [];
  const put = (i, k, x, y, anchor) => { const [t, w, h] = lettering[i], m = new T.Mesh(new T.PlaneGeometry(w * k, h * k), inkMat(t)); m.material.uniforms.k.value = was; const [a, b] = px(x, y); add(m, a + (anchor === 'r' ? -w * k / 2 : anchor === 'l' ? w * k / 2 : 0), b - (i === 1 ? h * k * .13 : 0), 0, 8); titleG.add(m); title.push(m); };
  if (tall) { const s = clamp(W / H * 9, 3.2, 6) * .0009; put(0, s, 720, 54, 'c'); put(1, s, 720, 122, 'c'); }
  else { const s = clamp(W / H * 9 / 2 - 2.15, 2.6, 4.3) / 1002; put(0, s, 562, 150, 'r'); put(1, s, 884, 150, 'l'); put(2, s, 884, 238, 'l'); }
}

/* ---------- dust in the light ---------- */
const glowT = (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), g = x.createRadialGradient(64, 64, 0, 64, 64, 64); g.addColorStop(0, 'rgba(255,246,220,1)'); g.addColorStop(.1, 'rgba(255,205,130,.95)'); g.addColorStop(.3, 'rgba(240,140,60,.32)'); g.addColorStop(1, 'rgba(240,120,40,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); return new T.CanvasTexture(c); })();

const dustScene = new T.Scene(), dcam = new T.PerspectiveCamera(56, 1, .1, 30), DN = 170;
const dg = new T.BufferGeometry(); { const p = new Float32Array(DN * 3), s = new Float32Array(DN); for (let i = 0; i < DN; i++) { p[i * 3] = Math.random() * 14 - 7; p[i * 3 + 1] = Math.random() * 8 - 4; p[i * 3 + 2] = -Math.random() * 11 - .6; s[i] = Math.random(); } dg.setAttribute('position', new T.BufferAttribute(p, 3)); dg.setAttribute('s', new T.BufferAttribute(s, 1)); }
const dustMat = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, uniforms: { time: uTime, t: { value: glowT }, k: { value: 1 }, push: { value: 0 }, up: { value: 0 }, dp: { value: 1 } }, vertexShader: 'attribute float s;uniform float time,push,up,dp;varying float a;void main(){vec3 p=position;p.x=mod(p.x+7.+time*(.05+s*.12)+sin(time*.3+s*40.)*.3,14.)-7.;p.y=mod(p.y+4.+time*(.02+s*.05+up*(.4+s)),8.)-4.;p.z=-.6-mod(-p.z-push*7.,11.);a=(.35+.65*sin(time*(.5+s)+s*50.))*smoothstep(-.6,-1.6,p.z);vec4 m=modelViewMatrix*vec4(p,1.);gl_PointSize=dp*(2.+s*s*17.)*4./-m.z;gl_Position=projectionMatrix*m;}', fragmentShader: 'uniform sampler2D t;uniform float k;varying float a;void main(){gl_FragColor=vec4(texture2D(t,gl_PointCoord).rgb*a*k*texture2D(t,gl_PointCoord).a,1.);}' });
const dust = new T.Points(dg, dustMat); dust.frustumCulled = false; dustScene.add(dust);


/* ---------- the logo in the sand ----------
   sand.png holds the logo itself: red is how far each grain is from the drawn line, green how far along the line it lies.
   The visitor walks that line. Five doors stand at its five bends; its heart is where the booking happens. */
const SD = TOUR.sand, sandMap = pic('sand.png'); sandMap.wrapS = sandMap.wrapT = T.ClampToEdgeWrapping; const world = new T.Scene(), cam = new T.PerspectiveCamera(56, 1, .05, 500), PN = SD.path.length;
const wayAt = m => { const q = clamp(m / SD.step, 0, PN - 1.001), i = q | 0, k = q - i, a = SD.path[i], b = SD.path[i + 1]; return new T.Vector3(mix(a[0], b[0], k), 0, mix(a[1], b[1], k)); }, WAY = (PN - 1) * SD.step;
const doorAt = ['isis', 'osiris', 'horus', 'hathor', 'amun'].map((id, n) => { const [bx, bz, j] = SD.bends[n + 1], m = j * SD.step, B = new T.Vector3(bx, 0, bz), d = B.clone().sub(wayAt(m - 7)).normalize(), p = n < 4 ? B.clone().addScaledVector(d, 3.4) : new T.Vector3(bx - 4.4, 0, bz + 2.5), face = (n < 4 ? wayAt(m - 9) : wayAt(m - 10)).sub(p).setY(0).normalize(); return { id, m, p, face, stop: m - (n < 4 ? 4.2 : 5.5) }; });
// how long each step of the way takes: slower as a door comes near
const clock = [0]; for (let i = 1; i < PN; i++) { const m = i * SD.step, near = Math.max(0, ...doorAt.map(d => Math.exp(-Math.pow((m - d.stop) / 3.2, 2)))); clock.push(clock[i - 1] + SD.step / mix(m > doorAt[4].m + 8 ? 9.5 : 7, 2.1, near)); }
const WALKT = clock.at(-1), metres = t => { let lo = 0, hi = PN - 1; if (t >= WALKT) return WAY; if (t <= 0) return 0; while (hi - lo > 1) { const m = lo + hi >> 1; if (clock[m] <= t) lo = m; else hi = m; } return (lo + (t - clock[lo]) / (clock[hi] - clock[lo])) * SD.step; }, timeOf = m => { const q = clamp(m / SD.step, 0, PN - 1.001), i = q | 0; return mix(clock[i], clock[i + 1], q - i); };
const sky_ = { zen: { value: new T.Color() }, hor: { value: new T.Color() }, sun: { value: new T.Color() }, sdir: { value: new T.Vector3() }, amb: { value: 1 }, pow_: { value: 1 }, star: { value: 0 }, ember: { value: new T.Vector3() }, eK: { value: 1 }, draw: { value: 0 }, door: { value: new T.Vector3() }, doorK: { value: 0 }, feet: { value: doorAt.map(d => new T.Vector2(d.p.x, d.p.z)) }, lit5: { value: [0, 0, 0, 0, 0] }, p0: { value: null }, p1: { value: null }, p2: { value: null }, pw: { value: new T.Vector3() }, tint: { value: new T.Color() }, map: { value: sandMap }, marks: { value: Array.from({ length: 10 }, () => new T.Vector3(0, 0, 99)) }, time: uTime };
const noiseT = (() => { const d = new Uint8Array(256 * 256 * 4); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 256; const t = new T.DataTexture(d, 256, 256); t.wrapS = t.wrapT = T.RepeatWrapping; t.minFilter = t.magFilter = T.LinearFilter; t.needsUpdate = true; return t; })(); sky_.nt = { value: noiseT }; sky_.any = { value: 0 };
const GRAIN = 'uniform sampler2D nt;float hash(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}float ns(vec2 p){vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return texture2D(nt,(i+f+.5)/256.).r;}float fbm(vec2 p){float a=.5,s=0.;for(int i=0;i<3;i++){s+=a*ns(p);p=p*2.03+7.1;a*=.5;}return s*1.07;}';
const LIGHT = `uniform float any;uniform vec3 zen,hor,sun,sdir,ember,door,marks[10],pw,tint;uniform vec2 feet[5];uniform float amb,pow_,star,eK,draw,doorK,time,lit5[5];uniform sampler2D map,p0,p1,p2;
  vec3 pan(vec2 t){return texture2D(p0,t).rgb*pw.x+texture2D(p1,t).rgb*pw.y+texture2D(p2,t).rgb*pw.z;}
  float turnOf(vec3 d){return atan(d.z,d.x)*.1591549+.5;}
  vec3 sky(vec3 d){return pan(vec2(turnOf(d),(asin(clamp(d.y,-1.,1.))*57.29578+8.)/98.));}
  vec3 air(vec3 c,vec3 p){vec3 d=p-cameraPosition;float l=length(d*vec3(1.,.12,1.));float hi=smoothstep(14.,60.,cameraPosition.y);vec3 f=pan(vec2(turnOf(d),.052));if(hi>0.)f=mix(f,(pan(vec2(.1,.052))+pan(vec2(.6,.052)))*.36,hi);return mix(c,f,1.-exp(-pow(l*.0098,1.9)));}`;
// the horizon: real rendered dunes and palms all the way round, at night, at dusk and by day
for (const [k, n] of [['p0', 'night'], ['p1', 'dusk'], ['p2', 'day']]) { const t = pic(`pano_${n}.jpg`); t.wrapS = T.RepeatWrapping; sky_[k].value = t; }
const HOURS = [{ zen: '#1b2748', hor: '#2f3b63', sun: '#9fb4dc', amb: .50, pow: .34, el: .55, star: 1, tint: '#6f7590' }, { zen: '#4a4a70', hor: '#b5785f', sun: '#ffa873', amb: .62, pow: .62, el: .20, star: .55, tint: '#ffe9d8' }, { zen: '#86a9c8', hor: '#e6cba8', sun: '#ffe2b4', amb: .80, pow: 1.0, el: .42, star: 0, tint: '#ffffff' }], col = new T.Color();
function setHour(x) { x = clamp(x) * 2; const i = Math.min(1, x | 0), a = HOURS[i], b = HOURS[i + 1], t = x - i; sky_.pw.value.set(i ? 0 : 1 - t, i ? 1 - t : t, i ? t : 0); for (const k of ['zen', 'hor', 'sun', 'tint']) sky_[k].value.set(a[k]).lerp(col.set(b[k]), t); sky_.amb.value = mix(a.amb, b.amb, t); sky_.pow_.value = mix(a.pow, b.pow, t); sky_.star.value = mix(a.star, b.star, t); const el = mix(a.el, b.el, t), az = 2.2; sky_.sdir.value.set(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el)).normalize(); }
const ripple = loader.load(window.PICS?.['ripple.jpg'] || 'ripple.jpg'); ripple.wrapS = ripple.wrapT = T.RepeatWrapping; ripple.anisotropy = Math.min(8, gl.capabilities.getMaxAnisotropy()); sky_.rip = { value: ripple };
const dome = new T.Mesh(new T.SphereGeometry(240, 48, 32), new T.ShaderMaterial({ side: T.BackSide, depthWrite: false, depthTest: false, uniforms: sky_, vertexShader: 'varying vec3 d;void main(){d=position;vec4 p=viewMatrix*vec4(position+cameraPosition,1.);gl_Position=projectionMatrix*p;}',
  fragmentShader: `${LIGHT}varying vec3 d;${GRAIN}void main(){vec3 n=normalize(d);float el=n.y;vec3 c=sky(n);
  if(star>0.&&el>.09){vec2 g=vec2(atan(n.z,n.x)*70.,el*95.);vec2 i=floor(g),f=fract(g)-.5;float h=hash(i);vec2 o=vec2(hash(i+3.),hash(i+7.))-.5;c+=star*step(.80,h)*smoothstep(.02+.12*pow(hash(i+11.),2.),0.,length((f-o*.7)*vec2(sqrt(1.-el*el),1.)))*smoothstep(.09,.3,el)*(.5+.5*sin(time*(1.+h*2.)+h*60.))*(.35+.9*hash(i+5.))*vec3(1.,.95,.88);}
  c+=(hash(gl_FragCoord.xy+fract(time))-.5)*.010;gl_FragColor=vec4(c,1.);}` })); dome.renderOrder = -5; dome.frustumCulled = false; world.add(dome);
/* clay lamps stand along both sides of the drawn line and light the sand around them, further ahead with every step */
const LAMPS = []; for (let m = 2, k = 0; m < WAY - 1.5; m += 1.75, k++) { const a = wayAt(m - .6), b = wayAt(m + .6), dx = b.x - a.x, dz = b.z - a.z, l = Math.hypot(dx, dz) || 1, s = k % 2 ? 1 : -1, p = wayAt(m); LAMPS.push([p.x - dz / l * s * 1.02, p.z + dx / l * s * 1.02, m < 32 ? m / 32 * .07 : .07 + (m - 32) / (WAY - 32) * .79]); }
{ const w = 1008, h = 1728, c = document.createElement('canvas'), x = c.getContext('2d'), q = w / (SD.box[1] - SD.box[0]); c.width = w; c.height = h; x.fillStyle = '#000'; x.fillRect(0, 0, w, h); x.globalCompositeOperation = 'lighter';
  for (const [a, b] of LAMPS) { const X = (a - SD.box[0]) * q, Y = (b - SD.box[2]) * q, g = x.createRadialGradient(X, Y, 0, X, Y, 3.4 * q); for (const [t, v] of [[0, .62], [.06, .52], [.14, .33], [.28, .17], [.5, .065], [.75, .018], [1, 0]]) g.addColorStop(t, `rgba(255,255,255,${v})`); x.fillStyle = g; x.fillRect(X - 3.4 * q, Y - 3.4 * q, 6.8 * q, 6.8 * q); }
  const t = new T.CanvasTexture(c); t.minFilter = T.LinearFilter; t.generateMipmaps = false; sky_.lmp = { value: t }; }
{ const geo = new T.PlaneGeometry(760, 760, 190, 190); geo.rotateX(-Math.PI / 2); const p = geo.attributes.position; for (let i = 0; i < p.count; i++) { const x = p.getX(i), z = p.getZ(i), r = Math.hypot(x * 1.35, z - 4), k = smooth(70, 130, r); p.setY(i, k * (1.5 * Math.sin(x * .07 + z * .03) + 1.1 * Math.sin(z * .09 - x * .04) + .6)); }
const m = new T.Mesh(geo, new T.ShaderMaterial({ uniforms: sky_, extensions: { derivatives: true }, vertexShader: 'varying vec3 w;void main(){w=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
  fragmentShader: `precision highp float;${LIGHT}uniform sampler2D rip,lmp;varying vec3 w;${GRAIN}
  vec2 box(vec2 p){vec2 u=(p-vec2(${SD.box[0]}.,${SD.box[2]}.))/vec2(${SD.box[1] - SD.box[0]}.,${SD.box[3] - SD.box[2]}.);return vec2(u.x,1.-u.y);}
  vec2 arm(vec2 p){vec2 u=box(p);if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return vec2(4.,2.);vec4 t=texture2D(map,u);return vec2(t.r*4.,t.g);}
  float lampAt(vec2 p){vec2 u=box(p);if(u.x<0.||u.x>1.||u.y<0.||u.y>1.)return 0.;return texture2D(lmp,u).r;}
  float h(vec2 p){vec2 a=arm(p);float d=a.x*1.12+(ns(p*2.2)-.5)*.16;float on=mix(.62,1.,smoothstep(draw+.012,draw-.012,a.y));
    float g=(-.30*exp(-d*d*2.8)+.15*exp(-(d-1.1)*(d-1.1)*5.))*on;
    if(any>.5)for(int i=0;i<10;i++){vec2 k=p-marks[i].xy;float l=dot(k,k);if(l<3.){float f=exp(-marks[i].z*.11)*smoothstep(0.,.25,marks[i].z);g+=(-.20*exp(-l*9.)+.07*exp(-pow(sqrt(l)-.55,2.)*22.)+.035*sin(sqrt(l)*15.)*exp(-l*1.6))*f;}}
    return g+ns(p*.33)*.42+ns(p*.12+3.)*.9;}
  void main(){vec2 p=w.xz;vec3 to=cameraPosition-w;float dist=length(to),e=.03+dist*.0022;float c0=h(p);vec2 sl=vec2(c0-h(p+vec2(e,0.)),c0-h(p+vec2(0.,e)))/e;
    vec2 a=arm(p);float path=exp(-a.x*a.x*1.5),calmer=mix(.35,1.,ns(p*.13+2.))*(1.-.72*path);
    vec2 wob=vec2(ns(p*.11),ns(p*.11+7.))*1.6;vec3 r1=texture2D(rip,(p+wob)*.36).rgb,r2=texture2D(rip,mat2(.96,.28,-.28,.96)*(p+wob)*.117).rgb;
    sl-=((r1.rg-.5)*.95*calmer+(r2.rg-.5)*.60*(1.-path)+(texture2D(rip,p.yx*1.9).rg-.5)*.34*path);
    vec3 n=normalize(vec3(sl.x,1.,sl.y));float hgt=r1.b*.6+r2.b*.4;
    vec3 al=mix(vec3(.60,.42,.255),vec3(.86,.67,.445),clamp(.18+hgt*.62+ns(p*.8)*.22,0.,1.));al*=.93+.14*hash(floor(p*130.))*exp(-dist*.12);
    float sd=max(dot(n,sdir),0.);vec3 c=al*(mix(zen,hor,.42)*amb*1.25*(.55+.45*n.y)+sun*pow_*(sd*1.5));
    for(int i=0;i<5;i++){vec2 q=p-feet[i];float r=dot(q,q);c*=1.-.55*exp(-r*.16);c+=al*vec3(1.,.50,.19)*(.30+.7*lit5[i])*1.5/(1.+r*.35);}
    vec3 L=ember-w;float l2=dot(L,L);c+=al*vec3(1.,.52,.20)*max(dot(n,normalize(L)),0.)*eK*2.0/(1.+l2*.5);
    // lamplight rakes across the ripples from the nearest lamp
    float lm=lampAt(p);if(lm>.004){vec2 g=vec2(lampAt(p+vec2(.22,0.))-lampAt(p-vec2(.22,0.)),lampAt(p+vec2(0.,.22))-lampAt(p-vec2(0.,.22)));g/=length(g)+.02;float on=smoothstep(draw+.085,draw+.05,a.y)*(.93+.07*sin(time*7.+p.x*2.+p.y*1.3));c+=al*vec3(1.,.47,.165)*lm*on*2.5*clamp(.62+dot(n.xz,g)*1.5,.04,1.7);}
    float done=smoothstep(draw+.008,draw-.004,a.y),high=smoothstep(14.,60.,cameraPosition.y);float hot=done*exp(-max(draw-a.y,0.)*60.)*exp(-a.x*a.x*6.);c+=vec3(1.,.47,.13)*hot*.5;c+=vec3(1.,.50,.17)*done*exp(-a.x*a.x*7.)*(.10+.34*high);
    if(high>0.){float gl=done*high,br=.94+.06*sin(time*1.6-a.y*22.);c*=1.+.25*high-.62*gl*exp(-a.x*a.x*.55);c+=gl*br*(vec3(1.,.42,.10)*(.34*exp(-a.x*a.x*.9)+.75*exp(-a.x*a.x*3.2))+vec3(1.,.80,.48)*1.35*exp(-a.x*a.x*11.));}
    c+=sun*pow(hash(floor(p*60.)+floor(dot(normalize(to),vec3(9.)))),70.)*.7*exp(-dist*.2)*pow_;
    c=air(c,w);c=mix(c,1.-exp(-c*1.25),smoothstep(.3,1.,max(c.r,c.g)));c+=(hash(gl_FragCoord.xy+fract(time))-.5)*.010;gl_FragColor=vec4(c,1.);}` })); m.frustumCulled = false; world.add(m); }
{ // the lamps themselves: small clay bowls, and a flame in each
  const bowl = new T.LatheGeometry([[.001, 0], [.09, 0], [.14, .05], [.165, .125], [.145, .132], [.115, .075], [.001, .06]].map(([x, y]) => new T.Vector2(x, y)), 14), im = new T.InstancedMesh(bowl, new T.ShaderMaterial({ side: T.DoubleSide, uniforms: sky_, vertexShader: 'varying vec3 w,o;void main(){o=position;vec4 p=instanceMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}', fragmentShader: `${LIGHT}varying vec3 w,o;void main(){vec3 al=vec3(.62,.40,.25);float r=length(o.xz);vec3 c=al*mix(zen,hor,.5)*amb*1.1;c+=al*vec3(1.,.5,.18)*(smoothstep(.06,.13,o.y)*1.5*smoothstep(.17,.05,r)+.22);gl_FragColor=vec4(air(c,w),1.);}` }), LAMPS.length), M = new T.Matrix4();
  LAMPS.forEach(([x, z], i) => { M.makeTranslation(x, -.03, z); im.setMatrixAt(i, M); }); im.frustumCulled = false; world.add(im);
  const g = new T.BufferGeometry(), a = new Float32Array(LAMPS.length * 3), b = new Float32Array(LAMPS.length * 2); LAMPS.forEach(([x, z, m], i) => { a.set([x, .20, z], i * 3); b.set([m, Math.random() * 6.28], i * 2); }); g.setAttribute('position', new T.BufferAttribute(a, 3)); g.setAttribute('k', new T.BufferAttribute(b, 2));
  const f = new T.Points(g, new T.ShaderMaterial({ transparent: true, depthWrite: false, blending: T.AdditiveBlending, uniforms: { ...sky_, r: uRes }, vertexShader: 'attribute vec2 k;uniform float draw,time;uniform vec2 r;varying vec2 v;void main(){vec4 p=viewMatrix*vec4(position,1.);gl_Position=projectionMatrix*p;v=vec2(smoothstep(draw+.080,draw+.056,k.x),k.y);float d=-p.z;gl_PointSize=clamp(1.5*projectionMatrix[1][1]*r.y*.5/max(d,.1),d>60.?4.:2.,r.y*.4)*step(.01,v.x);v.x*=smoothstep(.7,1.8,d)*(1.-.8*smoothstep(12.,45.,cameraPosition.y));}',
    fragmentShader: 'uniform float time;varying vec2 v;void main(){vec2 p=(gl_PointCoord-.5)*2.;p.y=-p.y;float s=sin(time*9.+v.y)*.5+sin(time*13.7+v.y*3.)*.5;float g=exp(-dot(p,p)*5.5)*.30;vec2 q=p;q.x+=s*.018*(q.y+.1)*4.;q.y+=.02;float w=.058*(1.-smoothstep(-.06,.26,q.y))*smoothstep(-.10,-.02,q.y);float b=smoothstep(w+.018,w*.35,abs(q.x))*step(.002,w);vec3 c=vec3(1.,.47,.14)*g*(.9+.1*s)+mix(vec3(1.4,.62,.14),vec3(1.5,1.25,.72),smoothstep(.0,.9,b))*b;gl_FragColor=vec4(c*v.x*smoothstep(1.,.75,length(p)),1.);}' })); f.frustumCulled = false; f.renderOrder = 5; world.add(f); }
function archShape(w, h, wh) { const s = wh || new T.Shape(); s.moveTo(-w / 2, 0); s.lineTo(-w / 2, h - w / 2); s.absarc(0, h - w / 2, w / 2, Math.PI, 0, true); s.lineTo(w / 2, 0); s.closePath(); return s; }
const AW = 2.14, AH = 3.62, glassGeo = new T.ShapeGeometry(archShape(AW + .08, AH + .04), 26);
// one sculpted clay gate, lit in the studio, stands five times
const blockGeo = new T.BufferGeometry(); { const b = Uint8Array.from(atob(GATE3.d), c => c.charCodeAt(0)).buffer, n = GATE3.n, p = new Int16Array(b, 0, n * 3), u = new Uint16Array(b, n * 6, n * 2), P = Float32Array.from(p, v => v / 6000), U = Float32Array.from(u, v => v / 65535); blockGeo.setAttribute('position', new T.BufferAttribute(P, 3)); blockGeo.setAttribute('uv', new T.BufferAttribute(U, 2)); blockGeo.setIndex(new T.BufferAttribute(new Uint16Array(b, n * 10, GATE3.t), 1)); }
const gateT = loader.load(window.PICS?.['gate3.jpg'] || 'gate3.jpg'); gateT.anisotropy = 4;
const adobe = () => new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { ...sky_, mine: { value: 0 }, t: { value: gateT } }, vertexShader: 'varying vec3 w,o;varying vec2 v;void main(){v=uv;o=position;vec4 p=modelMatrix*vec4(position,1.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
  fragmentShader: `${LIGHT}uniform float mine;uniform sampler2D t;varying vec3 w,o;varying vec2 v;void main(){vec3 a=texture2D(t,v).rgb,g=vec3(dot(a,vec3(.35,.5,.15)));vec3 c=a*tint*(.95+.4*pw.y);c+=mix(g*vec3(1.05,.86,.62),a,.35)*(pw.z*1.9);c+=g*mix(zen,hor,.3)*pw.x*.75;
  float edge=length(vec2(max(abs(o.x)-1.02,0.),max(o.y-2.55,0.)*.6));c+=mix(a,g,.3)*vec3(1.,.55,.22)*(.35+1.5*mine)*exp(-edge*1.5);vec3 L=ember-w;c+=a*vec3(1.,.6,.3)*eK*1.6/(1.+dot(L,L)*.6);c=mix(c,1.-exp(-c*1.25),smoothstep(.3,1.,max(c.r,c.g)));gl_FragColor=vec4(air(c,w),1.);}` });
// each doorway shows its own closed door, waiting; the real film takes over when you go in
const doors = doorAt.map(d => { const g = new T.Group(); g.position.copy(d.p); g.lookAt(d.p.clone().add(d.face)); const s = new T.Mesh(blockGeo, adobe()); const still = pic(`door_${d.id}.jpg`), v = new T.Mesh(glassGeo, new T.ShaderMaterial({ side: T.DoubleSide, uniforms: { t: { value: still }, k: { value: .75 }, ...sky_ }, vertexShader: 'varying vec3 o;varying vec3 w;void main(){o=position;w=(modelMatrix*vec4(position,1.)).xyz;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `${LIGHT}uniform sampler2D t;uniform float k;varying vec3 o,w;void main(){vec2 u=vec2(o.x/${AW + .08}+.5,o.y/${AH + .04});vec3 c=texture2D(t,u).rgb*k;c*=.8+.2*smoothstep(0.,.12,min(min(u.x,1.-u.x),u.y));c*=.75+.25*amb+.25*pw.z;gl_FragColor=vec4(air(c,w),1.);}` })); v.position.z = .1; v.scale.x = 1; g.add(s, v); world.add(g); return { ...d, g, s, v }; });
const seen = new Set();
// palms are pictures of modelled trees, four kinds, always turned to the visitor
const palmT = loader.load(window.PICS?.['palms3.png'] || 'palms3.png'); palmT.anisotropy = 4;
const palmMat = new T.ShaderMaterial({ transparent: true, depthWrite: false, side: T.DoubleSide, uniforms: { ...sky_, t: { value: palmT } }, vertexShader: 'varying vec2 v;varying vec3 w,o;uniform float time;void main(){v=uv;o=position;vec4 p=modelMatrix*vec4(position,1.);p.x+=sin(time*.7+p.z)*.012*max(position.y-3.,0.);w=p.xyz;gl_Position=projectionMatrix*viewMatrix*p;}',
  fragmentShader: `${LIGHT}uniform sampler2D t;varying vec2 v;varying vec3 w,o;void main(){vec4 s=texture2D(t,v);float a=smoothstep(.12,.62,s.a);if(a<.02)discard;float d=length(cameraPosition-w);vec3 g=vec3(dot(s.rgb,vec3(.33)));vec3 c=s.rgb*tint*(.8+.35*pw.y);c+=mix(s.rgb,g*vec3(.85,1.05,.55),.6)*pw.z*1.5;c*=mix(.62,1.,smoothstep(1.,6.,o.y));c+=s.rgb*vec3(1.,.6,.3)*.25*exp(-o.y*.6);vec3 L=ember-w;c+=s.rgb*vec3(1.3,.7,.25)*eK*2./(1.+dot(L,L)*.4);gl_FragColor=vec4(air(c,w),a*smoothstep(.5,2.4,d)*(1.-smoothstep(5.,9.,cameraPosition.y)));}` });
const palmGeo = [0, 1, 2, 3].map(k => { const g = new T.PlaneGeometry(10.66, 11.5), u = g.attributes.uv; g.translate(0, 5.3, 0); for (let i = 0; i < u.count; i++) u.setX(i, (k + mix(.004, .996, u.getX(i))) / 4); return g; }), palms = [];
{ let sd = 11; const rnd = () => (sd = sd * 16807 % 2147483647) / 2147483647, clear = (x, z) => SD.path.every(([a, b]) => Math.hypot(a - x, b - z) > 4.6) && doorAt.every(d => Math.hypot(d.p.x - x, d.p.z - z) > 5) && palms.every(p => Math.hypot(p.position.x - x, p.position.z - z) > 2.2); for (let i = 0; i < 400 && palms.length < 34; i++) { const near = palms.length && rnd() < .55 ? palms[rnd() * palms.length | 0].position : null, a = rnd() * 6.283, r = 18 + rnd() * 38, x = near ? near.x + (rnd() - .5) * 9 : Math.cos(a) * r * .8, z = near ? near.z + (rnd() - .5) * 9 : 6 + Math.sin(a) * r * 1.25; if (!clear(x, z)) continue; const m = new T.Mesh(palmGeo[rnd() * 4 | 0], palmMat), s = .62 + rnd() * .5; m.position.set(x, -.05, z); m.scale.set(s * (rnd() > .5 ? 1 : -1), s, s); world.add(m); palms.push(m); } }
const ember = new T.Sprite(new T.SpriteMaterial({ map: glowT, blending: T.AdditiveBlending, depthWrite: false, transparent: true })); ember.renderOrder = 6; world.add(ember);
const heart = new T.Sprite(new T.SpriteMaterial({ map: glowT, blending: T.AdditiveBlending, depthWrite: false, transparent: true })); { const p = wayAt(WAY); heart.position.set(p.x, .7, p.z); heart.scale.setScalar(4); world.add(heart); }

const q0 = new T.Quaternion(), q1 = new T.Quaternion(), v1 = new T.Vector3(), v2 = new T.Vector3(), v3 = new T.Vector3(), M4 = new T.Matrix4(), UP = new T.Vector3(0, 1, 0);
const aim = (from, to, q) => q.setFromRotationMatrix(M4.lookAt(from, to, UP));
const downQ = new T.Quaternion().setFromAxisAngle(new T.Vector3(1, 0, 0), -Math.PI / 2);
// straight above, at exactly the size and place the logo had over the fire
function above(p, q) { const f = frame(), U = .285 * f.hw * 2 / 1440, tanv = Math.tan(cam.fov * Math.PI / 360), ppm = U / SD.S, h = H / 2 / (tanv * ppm), sx = f.x - f.hw + 720 / 1440 * f.hw * 2 - W / 2, sy = H - f.y - f.hh + 566 / 810 * f.hh * 2 - H / 2; p.set(-sx / ppm, h, (1700 - 1000) * SD.S - sy / ppm); q.copy(downQ); }
function ground(m, p, q, bow = 1) {
  const near = doorAt.map(d => [d, Math.exp(-Math.pow((m - d.stop) / 4.4, 2))]).sort((a, b) => b[1] - a[1])[0], pt = wayAt(m), t = uTime.value; p.copy(pt).setY(1.72 + .55 * smooth(doorAt[4].m + 6, doorAt[4].m + 30, m) + Math.sin(t * .8) * .02);
  const ah = wayAt(Math.min(WAY, m + 6.5)); if (m > WAY - 9) { const e = wayAt(WAY), b = wayAt(WAY - 9); ah.lerp(e, .3); ah.addScaledVector(e.sub(b).normalize(), (m - WAY + 9) * .8); } ah.y = 1.25 - .35 * smooth(doorAt[4].m + 6, doorAt[4].m + 30, m);
  v3.copy(near[0].p).setY(1.95); ah.lerp(v3, .92 * smooth(.12, .8, near[1])); aim(p, ah, q); return near;
}
/* where we are in the sand, as t seconds after the logo appears from above */
const DROP = 5, SANDT = DROP + WALKT;
function poseSand(t, p, q) {
  let near = null; const m = metres(t - DROP);
  if (t < DROP) { above(p, q); const k = clamp((t / DROP - .3) / .7); if (k > 0) { ground(0, v1, q1); const e = smooth(0, 1, k), turn = smooth(0, .72, k), tip = smooth(.38, 1, k); p.set(mix(p.x, v1.x, e), Math.exp(mix(Math.log(p.y), Math.log(v1.y), e)), mix(p.z, v1.z, smooth(0, .8, k)) - Math.sin(Math.PI * tip) * 5); q.setFromEuler(new T.Euler(mix(-Math.PI / 2, -.07, tip), Math.PI * turn, 0, 'YXZ')); if (k > .9) q.slerp(q1, smooth(.9, 1, k)); } }
  else { near = ground(m, p, q); const k = clamp((t - SANDT) / 7); if (k > 0) { const e = smooth(0, 1, k); const ox = tall ? 0 : -24, sw = uTime.value * .05; v2.set(ox + Math.sin(sw) * 16, (tall ? 172 : 104) + Math.sin(sw * 1.7) * 5, (tall ? 128 : 84) + Math.cos(sw) * 4); aim(v2, v3.set(ox, 0, tall ? 72 : 14), q1); p.lerp(v2, e); q.slerp(q1, e); } }
  return { m, near };
}
let skyT = .46, skyWant = .46;                                       // the sky at the end; it follows the time chosen for the call
const fin0 = t => smooth(SANDT, SANDT + 3, t);
function sandScene(t, over) {                                       // over: an exact camera to use instead (walking up to a door)
  const p = v1.clone(), q = q0; const s = poseSand(t, p, q); cam.position.copy(p); cam.quaternion.copy(q); if (over) over(cam);
  else { const free = 1 - smooth(SANDT, SANDT + 3, t); skyT += (skyWant - skyT) * (1 - Math.exp(-dtNow * .9)); const g_ = grip * (1 - fin0(t)); cam.rotateOnWorldAxis(UP, -look.x * g_ * 1.25); cam.rotateY(-look.x * .10 * (1 - g_) * (tall ? 2.4 : 1) * smooth(DROP * .6, DROP, t) * free); cam.rotateX(-look.y * (.05 + .42 * g_) * smooth(DROP * .6, DROP, t) * free); }
  cam.updateMatrixWorld(); const time = uTime.value, path = s.m / WAY, line0 = 32 / WAY;
  // the line glows whole when seen from above, then only as far as you have walked
  const prog_ = path < line0 ? path / line0 * .07 : .07 + (path - line0) / (1 - line0) * .79, whole = 1 - smooth(.5, 1, t / DROP), fin = smooth(SANDT, SANDT + 4, t); sky_.draw.value = Math.max(mix(prog_, 1.02, whole), fin ? mix(.86, 1.02, fin) : 0);
  setHour(mix(.10 + .42 * smooth(0, 1, (t - DROP) / WALKT), skyT, fin)); const e = wayAt(Math.min(WAY, s.m + 4)); sky_.ember.value.set(e.x + Math.sin(time * .9) * .2, .9 + Math.sin(time * 1.7) * .14, e.z); sky_.eK.value = (.85 + .15 * Math.sin(time * 7) * Math.sin(time * 4.3)) * (1 - whole) * (over ? .4 : 1); ember.position.copy(sky_.ember.value); ember.scale.setScalar(.8 + .1 * Math.sin(time * 6)); ember.material.opacity = (1 - whole) * (1 - fin) * (over ? 0 : 1);
  heart.material.opacity = .4 + .6 * smooth(WAY * .7, WAY, s.m); heart.scale.setScalar(3 + 5 * smooth(WAY * .8, WAY, s.m) + Math.sin(time * 5) * .15);
  doors.forEach((d, i) => { const l = seen.has(d.id) ? 1 : 0; sky_.lit5.value[i] += (l - sky_.lit5.value[i]) * .06; d.s.material.uniforms.mine.value = sky_.lit5.value[i]; });
  palms.forEach(m => { m.rotation.y = Math.atan2(cam.position.x - m.position.x, cam.position.z - m.position.z); }); sky_.any.value = 0; sky_.marks.value.forEach(k => { k.z += dtNow; if (k.z < 40) sky_.any.value = 1; }); gl.render(world, cam); return s;
}
let mark_ = 0; const ray = new T.Raycaster(); function markSand(x, y) { ray.setFromCamera(new T.Vector2(x / W * 2 - 1, 1 - y / H * 2), cam); const hit = ray.intersectObjects(doors.flatMap(d => [d.v, d.s]))[0]; if (hit) return doors.find(d => d.v === hit.object || d.s === hit.object); const r = ray.ray; if (r.direction.y < -.02) { const k = -r.origin.y / r.direction.y; if (k < 60) sky_.marks.value[mark_++ % 10].set(r.origin.x + r.direction.x * k, r.origin.z + r.direction.z * k, 0); } return null; }


/* ---------- the logo's line ---------- */
const LG = TOUR.logo, dotsSvg = (r, c) => LG.dots.map(([x, y]) => `<circle class="${c}" cx="${x}" cy="${y}" r="${r}"/>`).join('');
const strokes = (cls, w, extra = '') => ['line', 'bowl', 'foot'].map(k => `<path class="${cls} ${k}" d="${LG[k]}" pathLength="100" stroke-width="${w}" ${extra}/>`).join('');
$('mark').firstElementChild.innerHTML = `<svg viewBox="540 170 1030 1820" fill="none" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><g stroke="#F4E9D8" stroke-opacity=".38" fill="none">${strokes('', 26)}<path d="${LG.stem}" stroke-width="26"/></g><g fill="#F4E9D8" fill-opacity=".38">${dotsSvg(24, '')}</g><g stroke="#F0A95C">${strokes('go', 40, 'stroke-dasharray="0 200"')}<path class="go stem" d="${LG.stem}" stroke-width="40" pathLength="100" stroke-dasharray="0 200"/></g><g fill="#F0A95C">${dotsSvg(32, 'gd')}</g></svg>`;
const mk = s => [...$('mark').querySelectorAll(s)], mLine = mk('.go.line')[0], mBowl = mk('.go.bowl')[0], mStem = mk('.go.stem')[0], mFoot = mk('.go.foot')[0], mDots = mk('.gd');
const dash = (p, k, back) => { p.setAttribute('stroke-dasharray', `${(clamp(k) * 100).toFixed(2)} 200`); if (back) p.setAttribute('stroke-dashoffset', (-(1 - clamp(k)) * 100).toFixed(2)); p.style.opacity = k > .001 ? 1 : 0; };
function drawMark(k) { mDots.forEach((d, i) => { d.style.opacity = smooth(i * .012, i * .012 + .012, k); }); dash(mLine, (k - .03) / .80); dash(mBowl, (k - .84) / .08); dash(mStem, (k - .92) / .02); dash(mFoot, (k - .94) / .06); }
// on the closed doors the same line is drawn in light; at the end it rises out of the fire
const door = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); door.id = 'sigil'; door.setAttribute('viewBox', '540 170 1030 1820'); $('over').append(door);
// the glow is a few soft wide strokes, which every phone draws quickly
const glowing = (id, a, b) => [[6, .07], [3.8, .12], [2.2, .28], [1, 1]].map(([w, o]) => { const c = w > 1 ? '#F0862E' : '#FFE0A8'; return `<g fill="none" stroke="${c}" stroke-opacity="${o}" stroke-linecap="round" stroke-linejoin="round">${strokes('p', b * w)}<path class="p stem" d="${LG.stem}" pathLength="100" stroke-width="${b * w}"/><g fill="${c}" fill-opacity="${o}" stroke="none">${dotsSvg(25 + b * (w - 1) * .5, 'dt')}</g></g>`; }).join('');
door.innerHTML = glowing('gs', 22, 15); const flame = $('flame'); flame.innerHTML = `<g transform="translate(720 566) scale(.285) translate(-1054 -1700)">${glowing('gf', 26, 17)}</g>`;
const kids = svg => ({ line: [...svg.querySelectorAll('.p.line')], bowl: [...svg.querySelectorAll('.p.bowl')], foot: [...svg.querySelectorAll('.p.foot')], stem: [...svg.querySelectorAll('.p.stem')], dots: [...svg.querySelectorAll('.dt')] }), dk = kids(door), fk = kids(flame);
fk.foot.concat(fk.stem).forEach(p => p.remove());

/* ---------- things that sit on the picture ---------- */
function pin(svg, op) { if (op <= .003) { if (svg.style.display !== 'none') svg.style.display = 'none'; return; } const f = frame(); svg.style.display = ''; svg.style.opacity = op; svg.style.left = f.x - f.hw + 'px'; svg.style.top = H - f.y - f.hh + 'px'; svg.style.width = f.hw * 2 + 'px'; svg.style.height = f.hh * 2 + 'px'; }
const pins = TOUR.pins.map(p => { const e = document.createElement('div'); e.className = 'pin'; e.innerHTML = `<i></i><div><b>${p.b}</b>${p.s ? `<span>${p.s}</span>` : ''}</div>`; $('pins').append(e); return { ...p, e, z: p.a + (p.x.length - 1) * p.step }; });
let pull = null;                                              // what a phone's view should turn towards
function drawPins(f, show) {
  pull = null; const r = frame();
  for (const p of pins) {
    const o = show && f >= p.a && f <= p.z ? smooth(p.a, p.a + 14, f) * (1 - smooth(p.z - 14, p.z, f)) : 0; if (o <= .01) { if (p.on) { p.e.style.opacity = 0; p.on = false; } continue; }
    const q = clamp((f - p.a) / p.step, 0, p.x.length - 1), i = Math.floor(q), j = Math.min(i + 1, p.x.length - 1), x = mix(p.x[i], p.x[j], q - i), y = mix(p.y[i], p.y[j], q - i);
    const sx = r.x + (x - .5) * 2 * r.hw, sy = H - r.y + (y - .5) * 2 * r.hh, edge = smooth(10, 70, sx) * smooth(W - 10, W - 70, sx) * smooth(40, 150, sy); if (x > .06 && x < .94) pull = x;
    p.e.style.opacity = o * edge; p.on = true; if (sx > W * .6 !== p.left && !(p.left !== undefined && Math.abs(sx - W * .6) < W * .08)) { p.left = sx > W * .6; p.e.classList.toggle('left', p.left); } p.e.style.transform = `translate3d(${sx.toFixed(1)}px,${sy.toFixed(1)}px,0)`;
  }
}
// one light per person, gathered round the fire
const souls = $('souls'); let soulN = 0, soulT = 0;
souls.innerHTML = '<defs><radialGradient id="sg"><stop offset="0" stop-color="#FFD79A" stop-opacity=".95"/><stop offset=".10" stop-color="#FFB05A" stop-opacity=".62"/><stop offset=".34" stop-color="#F0862E" stop-opacity=".20"/><stop offset="1" stop-color="#F0862E" stop-opacity="0"/></radialGradient></defs>' + Array.from({ length: 15 }, () => '<g class="soul"><ellipse cy="13" rx="62" ry="17" fill="url(#sg)" opacity=".75"/><circle r="50" fill="url(#sg)"/><circle r="5.5" fill="#FFF0CC"/></g>').join('');
const soulEls = [...souls.querySelectorAll('.soul')]; let soulSet = -1;
function drawSouls(dt, on) {
  const want = on ? answers.group : 0; soulT += dt; if (soulN !== want && soulT > (want > soulN ? .13 : .05)) { soulT = 0; soulN += Math.sign(want - soulN); if (want >= soulN && on) Sound.note(soulN * .75 | 0, .26); }
  if (soulSet !== soulN) { soulSet = soulN; soulEls.forEach((e, i) => { const t = -Math.PI / 2 + (i + .5) * 2 * Math.PI / Math.max(1, soulN), y = 550 + 90 * Math.sin(t); if (i < soulN) e.style.transform = `translate(${(738 + 272 * Math.cos(t)).toFixed(1)}px,${y.toFixed(1)}px) scale(${(.62 + (y - 460) / 420).toFixed(3)})`; e.classList.toggle('on', i < soulN); }); }
  const t = uTime.value; if (soulN) soulEls.forEach((e, i) => { if (i < soulN) e.firstElementChild.nextElementSibling.setAttribute('opacity', (.82 + .18 * Math.sin(t * (2.1 + i * .23) + i * 2.4)).toFixed(2)); });
}
const asks = [...document.querySelectorAll('.ask')];
function showAsk(id, k, last) {
  for (const a of asks) { if (a.id !== id) { if (a.style.visibility !== 'hidden') { a.style.visibility = 'hidden'; a.style.opacity = 0; } continue; }
    const i = smooth(0, .16, k), o = last ? 0 : smooth(.88, 1, k), v = i * (1 - o); a.style.opacity = v; a.style.visibility = v > .03 ? 'visible' : 'hidden'; a.style.pointerEvents = v > .4 ? '' : 'none'; a.style.transform = calm.matches ? '' : `translate3d(0,${((1 - i) * 26).toFixed(1)}px,0)`; }
}

/* ---------- drawing one moment ---------- */
let prog = 0, speed = 0, dtNow = 0, opening = 0, litNow = 0, room = null, back = null, here = '', auto = false, autoWait = 0, stride = 0, dir = 1, lastShown = -1;
const ready = f => reel.noDec || !window.VideoDecoder ? true : reel.has(clamp(Math.round(f), 0, TOUR.n - 1)) || reel.redo[clamp(Math.round(f), 0, TOUR.n - 1) / GOP | 0] >= 4;
// in-between moments are built by sliding both neighbouring frames along the camera's own movement, so 30 frames a second reads as 60
function film(u, A, B, k) {
  const a = A == null ? null : reel.get(A), b = B == null ? null : reel.get(B), near = A != null && B === A + 1; u.mA.value.set(0, 0, 0); u.mB.value.set(0, 0, 0);
  if (near && a && b && TOUR.dx) { const x = TOUR.dx[A] / 8192, y = -TOUR.dy[A] / 4608, z = TOUR.dz[A] / 20000, q = 1 - k; u.mA.value.set(x * k, y * k, z * k); u.mB.value.set(-x * q, -y * q, -z * q); k = smooth(.2, .8, k); }
  if (a || b) { u.tA.value = a || b; u.tB.value = b || a; u.last = film.last = b && k > .5 ? b : a || b; for (const f of [A, B]) if (f != null) { const c = Math.round(clamp(f, 0, TOUR.n - 1)); reel.shown.add(c / GOP | 0); } } else { u.tA.value = u.tB.value = u.last || film.last || blank; }
  u.mx.value = a && b ? k : 0;
}
// which frames make up this moment of the walk: [frame, next frame, how far between, archway]; an archway carries you between two shots
function moment(v) {
  const i = spanAt(v), s = SPANS[i], n = SPANS[i + 1], h = JOIN / 2;
  if (s.cut === 1 && i && v - s.v < h) { const f = Math.round(frameIn(i, v)); return [f, SPANS[i - 1].b, 0, .5 + (v - s.v) / JOIN]; }
  if (n && n.cut === 1 && s.e - v < h) return [n.a, Math.round(frameIn(i, v)), 0, .5 - (s.e - v) / JOIN];
  const f = frameIn(i, v), q = Math.floor(f); return [q, Math.min(q + 1, TOUR.n - 1), f - q, 0];
}
function drawGate(dt) {
  const t = uTime.value, k = opening, z = mix(gD, .28, Math.pow(smooth(.3, 1, k), 1.25)), aim = smooth(.12, .8, k), gy = Math.max(-1.02 * aim, Math.min(0, -(4.46 - z * Math.tan(20 * Math.PI / 180))));
  dawn.value = Math.min(1, dawn.value + dt * .45); title.forEach(m => { const u = m.material.uniforms.k; u.value = Math.min(1.02, u.value + dt * (dawn.value > .5 ? .34 : 0)); if (k > 0) u.value = Math.min(u.value, 1.02 * (1 - smooth(.12, .5, k))); });
  open_.value = smooth(0, .3, k) + dawn.value * .11 * (1 - smooth(0, .3, k));
  const sw = smooth(.05, .62, k) * 1.62; leaves[0].rotation.y = sw; leaves[1].rotation.y = -sw * .96; seam.scale.x = 1 + Math.min(sw, 1) * 5;
  gcam.position.set(lean.x * .28 * (1 - aim), gy - lean.y * .16 * (1 - aim), z); gcam.lookAt(mix(0, .02, aim), gy, -3);
  lampG.position.set((725 - 720) / 100 * (1 - 1.1 / gD), 4 * (1 - 1.1 / gD), 1.1); lampG.scale.setScalar(1 - 1.1 / gD); lampM.position.y = -1.3; lampG.rotation.z = Math.sin(t * .8) * .018 + Math.sin(k * 9) * .05 * (1 - k);
  const ps = 1 - 1.7 / gD; plants.position.set(-.7 * ps, -2.7 * ps, 1.7); plants.scale.setScalar(ps); plants.material.uniforms.op.value = 1 - smooth(.55, .8, k);
  lampM.material.uniforms.dimmer.value = .33 + open_.value * .67; plants.material.uniforms.dimmer.value = .25 + open_.value * .6;
  const u = filmMat.uniforms, f0 = prog = k > .62 ? (k - .62) / .38 * 1.4 : 0; film(u, ...moment(f0)); u.fin.value = 0; u.dim.value = mix(.85, 1, smooth(.1, .7, k));
  const f = frame(), s = smooth(.62, .97, k), hh = mix(H * .38 * gD / Math.max(z, gD * .35), f.hh, s); place({ x: f.x, y: mix(H * .42, f.y, s), hh, hw: hh * ASP }); u.soft.value *= s;
  gl.render(gate, gcam);
  // the line of the logo, drawn in light on the closed doors
  const unit = H / 2 / (Math.tan(20 * Math.PI / 180) * z), hgt = (tall ? 3.5 : 5.25) * unit, a = (1 - smooth(.02, .2, k)) * dawn.value, y = H / 2 - ((450 - (tall ? 482 : 560)) / 100 - gy) * unit; door.style.cssText = `position:absolute;height:${hgt}px;width:${hgt * 1030 / 1820}px;left:${W / 2 - gcam.position.x * unit * .9}px;top:${y}px;transform:translate(-50%,-50%);opacity:${a.toFixed(3)};display:${a > .01 ? '' : 'none'}`;
  const q = clamp((sig += dt) / 5.5 - .1); dk.dots.forEach((d, n) => { d.style.opacity = smooth(n % 3 * .03, n % 3 * .03 + .06, q); }); dk.line.forEach(p => dash(p, (q - .1) / .62)); dk.bowl.forEach(p => dash(p, (q - .72) / .16)); dk.stem.forEach(p => dash(p, (q - .86) / .03)); dk.foot.forEach(p => dash(p, (q - .88) / .12));
}
let sig = 0;
const roomAt = (r, t) => { const a = r.t; let lo = 0, hi = a.length - 1; if (t >= a[hi]) return r.b; while (hi - lo > 1) { const m = lo + hi >> 1; if (a[m] <= t) lo = m; else hi = m; } return Math.min(r.b, r.a + (lo + (t - a[lo]) / (a[hi] - a[lo])) * TS); };
function wide(u, R) { const P = R.pano; u.tP.value = R.tex || (R.tex = pic(`pano_${R.id}.jpg`)); u.pano.value = 1; u.pr.value.set(P.ox, P.oy, P.f, 0); u.pq.value.set(P.w, P.h); u.yaw.value = room.yaw; u.pitch.value = room.pitch; u.tanv.value = VT; }
const VT = .56;
function limits(R) { const P = R.pano, f = frame(), half = Math.atan(VT * ASP * Math.min(1, W / 2 / f.hw)), a = (P.ox) / P.f + half * .97, b = (P.ox + P.w) / P.f - half * .97; return [Math.min(a, b), Math.max(a, b), (P.oy + P.pad + P.lo) / P.f - 1.5708 + .36, (P.oy + P.pad + P.hi) / P.f - 1.5708 - .36]; }
const LOOKING = () => room && room.phase === 'look';
function houseNow(u) { const m = moment(Math.min(prog, FIRE - .001)); u.pano.value = u.turn.value = u.fin.value = 0; u.alpha.value = 1; film(u, m[0], m[1], m[2]); place(frame()); gl.render(filmScene, flat); }
const houseReady = () => moment(Math.min(prog, FIRE - .001)).slice(0, 2).every(ready);
function drawRoom(dt) {
  const r = room, R = TOUR.rooms[r.id], d = doors.find(x => x.id === r.id), u = filmMat.uniforms; zoom = 1; u.fin.value = 0; u.pano.value = u.turn.value = 0; u.alpha.value = 1; reel.shown.clear();
  if (r.phase === 'go' && r.house) { houseNow(u); if (ready(R.a) && houseReady()) { r.phase = 'clip'; r.k = 0; r.f = R.a; Sound.door(true); } return; }
  if (r.phase === 'go') {                                          // walk up to the door until it fills the view
    r.k = Math.min(1, r.k + dt / 2.1); const e = smooth(0, 1, r.k), to = v3.copy(d.p).addScaledVector(d.face, .75).setY(2.35).clone(), at = d.p.clone().setY(2.35);
    sandScene(r.t0, c => { const p0 = c.position.clone(), a = c.quaternion.clone(); c.position.lerp(to, e); q1.setFromRotationMatrix(M4.lookAt(d.p.clone().addScaledVector(d.face, 2).setY(2.35), at, UP)); c.quaternion.copy(a).slerp(q1, smooth(0, .7, r.k)); }); d.v.material.uniforms.k.value = mix(.75, 1, e);
    if (r.k >= 1 && ready(R.a)) { r.phase = 'clip'; r.k = 0; r.f = R.a; Sound.door(); } return;
  }
  if (r.phase === 'clip') {
    const f = roomAt(R, r.k + dt); if (ready(Math.floor(f)) && ready(Math.min(R.b, Math.floor(f) + 1))) { r.k += dt; r.f = f; }
    if (r.k < .6) { if (r.house) houseNow(u); else sandScene(r.t0, c => { c.position.copy(d.p).addScaledVector(d.face, .75).setY(2.35); aim(c.position, d.p.clone().setY(2.35), c.quaternion); }); const o = overMat.uniforms; o.arch.value = o.burn.value = o.pano.value = o.turn.value = o.fin.value = 0; o.alpha.value = smooth(0, .55, r.k); film(o, Math.floor(r.f), Math.min(R.b, Math.floor(r.f) + 1), r.f % 1); place(frame(), o); gl.render(overScene, flat); }
    else { film(u, Math.floor(r.f), Math.min(R.b, Math.floor(r.f) + 1), r.f % 1); place(frame()); gl.render(filmScene, flat); }
    if (r.f >= R.b - 1) { r.phase = 'turn'; r.k = 0; const L = limits(R); r.yaw = r.ty = clamp(R.pano.start, L[0], L[1]); r.pitch = r.tp = clamp(R.pano.tip, Math.min(L[2], L[3]), Math.max(L[2], L[3])); } return;
  }
  wide(u, R); film(u, R.b - 1, R.b, 1);
  if (r.phase === 'turn') { const img = R.tex.image; if (img && img.complete !== false) r.k += dt / .95; u.turn.value = Math.max(.001, smooth(0, 1, r.k)); if (r.k >= 1) { r.phase = 'look'; seen.add(r.id); $('turn').classList.add('on'); r.vy = .12; } }
  else {
    u.turn.value = 1; const L = limits(R); if (!r.held) { r.ty += (r.vy || 0) * dt; r.vy *= Math.exp(-dt * 2.4); if (!r.moved) { r.ty += Math.sin((r.idle += dt) * .5) * .05 * dt; } r.ty += (r.keyx || 0) * dt; }
    r.ty = clamp(r.ty, L[0], L[1]); r.tp = clamp(r.tp, Math.min(L[2], L[3]), Math.max(L[2], L[3])); const e = 1 - Math.exp(-dt * 16); r.yaw += (r.ty - r.yaw) * e; r.pitch += (r.tp - r.pitch) * e; u.yaw.value = r.yaw; u.pitch.value = r.pitch;
  }
  place(frame()); 
  if (r.phase === 'out') {                                         // back out past the wall, to where the visitor stood
    if (!r.house || houseReady()) r.k = Math.min(1, r.k + dt / 1.5); if (r.house) houseNow(u); else sandScene(r.t0); const o = overMat.uniforms; wide(o, R); o.turn.value = 1; o.burn.value = o.fin.value = 0; o.alpha.value = 1; o.arch.value = Math.max(.001, r.k); film(o, R.b - 1, R.b, 1); place(frame(), o); gl.render(overScene, flat); if (r.k >= 1) { room = null; u.pano.value = u.turn.value = 0; o.pano.value = o.turn.value = 0; here = ''; wake(); } return;
  }
  gl.render(filmScene, flat);
}
function draw(dt) {
  gl.clear(); dtNow = dt; const u = filmMat.uniforms, o = overMat.uniforms; uTaps.value.forEach(t => { t.z += dt; }); let push = prog * .25, up = 0, dk_ = .3; const bare = () => { showAsk('', 0); drawPins(0, false); pin(souls, 0); pin(flame, 0); };
  if (opening < 1) { zoom = 1; drawGate(dt); dk_ = .35 + opening * .3; push = opening * .8; bare(); }
  else if (room) { door.style.display = 'none'; bare(); drawRoom(dt); dk_ = room && room.phase === 'go' ? .5 : .25; push = prog * .25; }
  else {
    door.style.display = 'none'; reel.shown.clear(); u.pano.value = u.turn.value = 0; u.alpha.value = 1; const h = Math.min(prog, FIRE - .001), m = moment(h), f = frameAt(h), ek = clamp((prog - FIRE) / EVE), rise = clamp((prog - RS) / RISE), st = prog - SAND;
    const want = prog > LIT - .6 ? 1 : 0; if (want && litNow === 0 && st < 0) Sound.ignite(); litNow += (want - litNow) * (1 - Math.exp(-dt * (want ? 1.1 : 2.5))); if (litNow < .002) litNow = 0;
    zoom = 1 + .10 * smooth(RS, SAND, prog);
    // evening: the picture opens out from the film's own last frame, looks up as the day goes, and comes back down in the dark
    { const a = smooth(0, .5, ek), up_ = smooth(.10, .42, ek) * (1 - smooth(.64, .97, ek)); uVw.value.set(mix(.5, .45625, a), mix(.3917, .4629, a) + .215 * up_, mix(.4507, .80375, a), mix(.3525, .6286, a)); uEv.value = smooth(.20, .62, ek); } up = st > 0 ? 0 : litNow; dk_ = .3 + (st > 0 ? .3 : litNow); let sand = null;
    if (jump) { jump.k += (jump.ok = jump.ok || prog > FIRE || m.slice(0, 2).every(ready)) ? dt / 1.3 : 0; }
    if (st > 0) sand = sandScene(st);
    const last = Math.round(SPANS.at(-1).b); if (st < OPEN) {
      if (m[3] > 0 && prog < FIRE) { film(u, m[0], null, 0); u.fin.value = 0; place(frame()); gl.render(filmScene, flat); film(o, m[1], null, 0); o.fin.value = 0; o.pano.value = o.turn.value = o.burn.value = 0; o.alpha.value = 1; o.arch.value = m[3]; place(frame(), o); gl.render(overScene, flat); }
      else { const t = st > 0 ? o : u; if (prog < FIRE) film(t, m[0], m[1], m[2]); else { film(t, last, null, 0); } t.fin.value = smooth(FIRE - .55, FIRE + .15, prog); t.lit.value = litNow; t.dim.value = 1; const fr = frame(); place(fr, t);
        if (st > 0) { o.arch.value = o.pano.value = o.turn.value = 0; o.alpha.value = 1; o.burn.value = Math.max(.001, st / OPEN); o.heartp.value.set(fr.x * dpr, (fr.y + (.335 - .5 + .18) * 2 * fr.hh) * dpr); gl.render(overScene, flat); } else gl.render(filmScene, flat); }
    }
    if (jump) { if (jump.tex) { o.pano.value = o.turn.value = o.burn.value = 0; o.fin.value = 0; o.alpha.value = 1; o.arch.value = clamp(jump.k, .001, 1); o.tA.value = o.tB.value = jump.tex; o.mx.value = 0; o.mA.value.set(0, 0, 0); o.mB.value.set(0, 0, 0); reel.shown.add(jump.g); place(frame(), o); gl.render(overScene, flat); } if (jump.k >= 1) jump = null; }
    drawPins(f, prog < FIRE && !jump && !(m[3] > 0));
    pin(souls, prog > LIT - .3 && st < 1.4 ? 1 - smooth(.4, 1.4, st) : 0); drawSouls(dt, prog > LIT + .15);
    let id = '', k = 0; if (prog < FIRE && !jump) for (const h of HOUSE) if (prog > h.from && prog < h.to) { id = 'a-room'; pull = h.x; k = (prog - h.from) / (h.to - h.from); if (showRoom.now !== h.id || showRoom.n !== seen.size) showRoom(h.id); }
    if (prog > LIT && prog < QM) { id = 'a-group'; k = (prog - LIT) / GROUP; } if (prog > QM && prog < RS) { id = 'a-month'; k = (prog - QM) / MONTH; } if (prog > FIRE - .5) pull = mix(.5, .56, soulN ? 0 : 0);
    if (sand) { if (sand.near && st > DROP) { const d = sand.near[0], w = (sand.m - d.stop + 5) / 10; if (w > 0 && w < 1) { id = 'a-room'; k = w; if (showRoom.now !== d.id || showRoom.n !== seen.size) showRoom(d.id); } } if (st > SANDT - 1.5) { id = 'a-end'; k = (st - SANDT + 1.5) / 5; } }
    showAsk(id, k, id === 'a-end');
    pin(flame, rise > 0 && st < 1.6 ? smooth(0, .1, rise) * (1 - smooth(.5, 1.6, st)) : 0); if (rise > 0 && st < 2) { fk.bowl.forEach(p => { dash(p, rise / .2); }); fk.line.forEach(p => dash(p, (rise - .12) / .56, true)); fk.dots.forEach((d, n) => { const i = 2 - n % 3; d.style.opacity = smooth(.68 + i * .05, .76 + i * .05, rise); }); }
  }
  bursts(dt); dustMat.uniforms.push.value = push; dustMat.uniforms.k.value = dk_; dustMat.uniforms.up.value = up; dcam.rotation.set(-look.y * .03, -look.x * .05, 0); gl.render(dustScene, dcam);
}
let jump = null;
/* sparks and dust thrown up by a touch: positions in screen pixels */
const BN = 140, bg = new T.BufferGeometry(), bp = new Float32Array(BN * 3), bc = new Float32Array(BN * 4), bv = Array.from({ length: BN }, () => ({ l: 0 })); bg.setAttribute('position', new T.BufferAttribute(bp, 3)); bg.setAttribute('c', new T.BufferAttribute(bc, 4));
const bMat = new T.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, blending: T.AdditiveBlending, uniforms: { t: { value: glowT }, r: uRes }, vertexShader: 'attribute vec4 c;varying vec4 v;uniform vec2 r;void main(){v=c;gl_PointSize=position.z;gl_Position=vec4(position.x/r.x*2.-1.,1.-position.y/r.y*2.,0.,1.);}', fragmentShader: 'uniform sampler2D t;varying vec4 v;void main(){gl_FragColor=vec4(texture2D(t,gl_PointCoord).rgb*v.rgb*v.a*texture2D(t,gl_PointCoord).a,1.);}' }), bPts = new T.Points(bg, bMat), bScene = new T.Scene(); bPts.frustumCulled = false; bScene.add(bPts); let bi = 0, alive = 0;
function burst(x, y, kind, n) { for (let i = 0; i < n; i++) { const a = Math.random() * 6.283, sp = Math.random(), q = bv[bi]; bi = (bi + 1) % BN; Object.assign(q, kind === 'spark' ? { x: x + (Math.random() - .5) * 26, y, vx: Math.cos(a) * 60 * sp, vy: -90 - 230 * sp, g: 40, l: 1.4 + sp, m: 1.4 + sp, s: 5 + 7 * Math.random(), c: [1, .55, .18], w: 1 } : { x: x + Math.cos(a) * 14, y: y + Math.sin(a) * 8, vx: Math.cos(a) * 46 * sp, vy: -14 - 30 * sp, g: 5, l: 1.8 + sp, m: 1.8 + sp, s: 10 + 26 * Math.random(), c: [.85, .68, .45], w: .16 }); } alive = 3; }
function bursts(dt) { if (alive <= 0) return; alive -= dt; for (let i = 0; i < BN; i++) { const q = bv[i]; if (q.l > 0) { q.l -= dt; q.vy += q.g * dt; q.vx *= Math.exp(-dt * 1.2); q.vy *= Math.exp(-dt * .5); q.x += q.vx * dt; q.y += q.vy * dt; } bp[i * 3] = (q.x || 0) * dpr; bp[i * 3 + 1] = (q.y || 0) * dpr; bp[i * 3 + 2] = q.l > 0 ? q.s * dpr : 0; const a = q.l > 0 ? Math.min(1, q.l / q.m * 1.6) * q.w : 0; bc.set([...(q.c || [0, 0, 0]), a], i * 4); } bg.attributes.position.needsUpdate = bg.attributes.c.needsUpdate = true; gl.render(bScene, flat); }
let tapN = 0;
// every place answers a touch in its own way
function touch(x, y) {
  if (opening < 1) return; const inSand = prog > SAND && !room; if (inSand) { const d = markSand(x, y); if (d) { if (Math.abs(metres(prog - SAND - DROP) - d.stop) < 14) enterRoom(d.id); return; } burst(x, y, 'dust', 5); Sound.note(2 + Math.random() * 3 | 0, .14); return; }
  if (prog > LIT - .6 && !room) { burst(x, y, 'spark', 26); Sound.note(6, .2); return; } if (room && room.phase !== 'look') return;
  const f = frame(), wet = /pool|palm/.test(here), out = /court|reeds|alley|fire/.test(here); uTaps.value[tapN++ % 5].set((x - f.x) / (2 * f.hw) + .5, (H - y - f.y) / (2 * f.hh) + .5, 0, wet ? 1 : out ? 0 : 2); if (out || wet) burst(x, y, 'dust', wet ? 3 : 9); Sound.note(wet ? 9 - Math.random() * 3 | 0 : 4 + Math.random() * 3 | 0, .16);
}
function showRoom(n) { showRoom.now = n; const r = TOUR.rooms[n]; showRoom.n = seen.size; $('rname').textContent = r.name; $('rline').textContent = r.line; $('stay').textContent = seen.has(n) ? 'Go in again' : 'Step inside'; }

/* ---------- moving ---------- */
let tickLast = 0, raf = 0, slow = 0, dprCap = 1.25, arrived = '', quietSince = performance.now(), heard = 0;
function wake() { quietSince = performance.now(); document.body.classList.remove('idle'); }
const askNow = () => asks.find(a => a.style.visibility === 'visible' && a.style.opacity > .8)?.id;
function feed() {                                             // tell the reel which frames come next
  if (room) { const R = TOUR.rooms[room.id], k = room.phase === 'clip' ? room.k : 0, L = room.house && room.phase === 'go' ? moment(Math.min(prog, FIRE - .001)).slice(0, 2) : []; if (/go|clip/.test(room.phase)) for (let q = 0; q < 1.1; q += .04) { const f = Math.floor(roomAt(R, k + q)); L.push(f, Math.min(R.b, f + 1)); } else L.push(R.b - 1, R.b); if (room.house) for (const q of [0, .2, .5]) L.push(...moment(clamp(prog + q, 0, FIRE - .001)).slice(0, 2)); reel.aim(L, [R.a, R.a + 120, R.a + 240, R.b]); return; }
  const v = Math.min(prog, FIRE - .001), at = q => frameAt(clamp(v + q * dir, 0, FIRE - .001)), m = moment(v), far = [], steps = [m[0], m[1]]; for (let q = .03; q < 1.1 && steps.length < 40; q += .04) steps.push(...moment(clamp(v + q * dir, 0, FIRE - .001)).slice(0, 2));   // every step in order, never skipping one
  for (let q = 1; q < 60; q += 2) far.push(at(q));
  if (prog > FIRE + 2) { const n = doors.find(d => d.m > metres(prog - SAND - DROP) - 4); if (n) { const R = TOUR.rooms[n.id]; far.length = 0; far.push(R.a, R.a + 120, R.a + 240); steps.push(R.a, R.a + 1); if (!R.tex) R.tex = pic(`pano_${n.id}.jpg`); } }
  reel.aim(steps, far);
}
let lastAsk = '', glide = 0, lead = 0, hold = 0, key = 0, waiting = 0;
const glideTo = v => { if (!auto && opening === 1 && !room && v > prog) glide = v; };   // an answer carries the visitor on by itself
const nudge = d => { glide = 0; if (auto) setAuto(false); if (d * lead < 0) lead = 0; lead = clamp(lead + d, -LEAD, LEAD); wake(); };
function move(dt) {
  if (room) { speed = lead = 0; return; }
  if (jump) { speed = lead = 0; return; }
  let want = 0;
  if (document.querySelector('dialog[open]')) lead = hold = key = 0;
  else if (gripOn) lead = 0;
  else if (glide) { want = CRUISE; if (hold || key || prog >= glide) glide = 0; }
  else if (auto) { const q = askNow(), a = q === 'a-room' ? q + showRoom.now : q || '', stop = (a === 'a-group' && !answers.groupSet || a === 'a-month' && !whenText() || q === 'a-room' && !seen.has(showRoom.now)) && autoWait < (q === 'a-room' ? 2.5 : 8); if (a !== lastAsk) { lastAsk = a; autoWait = 0; } if (stop) autoWait += dt; want = stop ? .08 : CRUISE; if (prog >= TOTAL - .05) setAuto(false); }
  else { if (key) key = Math.sign(key) * Math.min(TOP, Math.abs(key) + dt * .8); want = hold || key || clamp(lead * 2.7, -TOP, TOP); }
  speed += (want - speed) * (1 - Math.exp(-dt * (want ? 4.5 : 7))); if (!want && Math.abs(speed) < .012) speed = 0;
  if (Math.abs(speed) > .03) dir = Math.sign(speed);
  const next = clamp(prog + speed * dt, 0, TOTAL - .001), ok = next > FIRE || moment(next).slice(0, 2).every(ready), was = prog;
  if (ok) { prog = next; waiting = 0; lead -= clamp(prog - was, -Math.abs(lead), Math.abs(lead)); if (!hold && !key) lead *= Math.exp(-dt * .9); } else { waiting += dt; speed *= Math.exp(-dt * 9); }
  $('load').textContent = waiting > 1.4 ? 'Opening the next door' : '';
  stride += Math.abs(speed) * dt; if (stride > .62) { stride = 0; if ((prog < FIRE || prog > SAND + DROP && prog < SAND + SANDT) && Math.abs(speed) > .2) Sound.step(prog > FIRE || /living|dining|kitchen|pavilion/.test(here)); }
}
const LIFE = { pool: { pool: .42 }, palm: { pool: .24 }, reeds: { pool: .11 }, court: { pool: .05, table: .12 }, dining: { table: .42 }, kitchen: { table: .24 }, living: { table: .07, circle: .06 }, sitting: { circle: .07 }, pavilion: { circle: .5 }, fire: { circle: .09 } };   // people already here, near and far
const OUT = { pool: { water: .2, wind: .08 }, palm: { water: .09, wind: .11 }, reeds: { wind: .13, water: .03 }, court: { wind: .1 }, alley: { wind: .12 }, lounge: { wind: .07 }, fire: { wind: .1 }, night: { night: .07, wind: .08 }, sitting: {}, corridor: {}, sand: { wind: .22, night: .03, drone: .2 }, dining: { wind: .03 }, kitchen: { wind: .04 }, living: { fire: .08 } };
function hear() { if (opening < 1) return Sound.levels({ wind: .14, drone: .12, water: .05 }); const l = { drone: /isis|osiris|horus|hathor|amun|pavilion/.test(here) ? .13 : .07, ...(room ? {} : { ...OUT[here], ...LIFE[here] }) }; if (litNow && prog < SAND + 2) l.fire = litNow * .9; if (prog > LIT - 1 && prog < SAND + 1 && opening === 1) { l.circle = 0; l.guitar = .56 * smooth(LIT - 1, LIT + 1, prog) * (1 - smooth(RS + RISE * .45, SAND, prog)); l.drone = .03; } Sound.levels(l); }
function step(now) {
  const dt = Math.min(.06, (now - tickLast) / 1000 || .016); tickLast = now;
  if (!document.hidden) {
    uTime.value += dt * (calm.matches ? .25 : 1);
    if (tall && !gripOn) { const f = frame(), free = now - look.free < 2600, w = opening < 1 ? 0 : pull == null ? 0 : clamp((pull - .5) * 2 * f.hw / Math.max(1, f.hw - W / 2)); const wx = opening < 1 || pull == null ? 0 : clamp((pull - .5) * 2 * f.hw / Math.max(1, f.hw - W / 2), -1, 1); if (!free) look.tx += (wx - look.tx) * (1 - Math.exp(-dt * 1.6)); look.ty = 0; }
    look.x += (look.tx - look.x) * (1 - Math.exp(-dt * (gripOn ? 11 : tall ? 9 : 2.4))); look.y += (look.ty - look.y) * (1 - Math.exp(-dt * (gripOn ? 11 : 2.4))); holding(now, dt);
    if (!entered && gateW > 0) { const ok = !!reel.get(0); opening += (Math.min(gateW, ok ? 1 : .35) * .42 - opening) * (1 - Math.exp(-dt * 3)); if (gateW > .55 && ok) { entered = true; quietIn = true; $('gate').classList.add('gone'); $('load').textContent = ''; } else if (!ok && gateW > .35) $('load').textContent = 'Lighting the lamps'; }
    if (entered && opening < 1) { opening = Math.min(1, opening + dt * (1 + gateV) / (calm.matches ? 1.2 : 6.4)); gateV *= Math.exp(-dt * 1.6); if (opening === 1) arrive(); }
    if (opening === 1) move(dt); feed(); draw(dt);
    uLive.value.set(/pool|palm/.test(here) ? 1 : 0, /pool|palm|court|reeds|alley|lounge|fire|dining/.test(here) ? 1 : 0, /pool/.test(here) ? 0 : 1); const s = opening < 1 ? null : room ? (/go/.test(room.phase) ? here || 'sand' : room.id) : prog > SAND ? 'sand' : prog > FIRE + EVE * .5 ? 'night' : prog > FIRE ? 'fire' : SPANS[spanAt(prog)].place;
    if (s && s !== here) { here = s; $('here').textContent = TOUR.rooms[s] || s === 'sand' || pins.some(p => p.b === TOUR.place[s]) && !tall ? '' : TOUR.place[s]; markMap(); track('reached', { place: TOUR.place[s] || s });  }
    if (now - heard > 260) { heard = now; hear(); if (opening === 1 && !room) drawMark(prog < FIRE ? prog / FIRE * .5 : prog < SAND ? .5 + .12 * (prog - FIRE) / (SAND - FIRE) : prog > SAND + SANDT - 1 ? 1 : .62 + .38 * clamp((prog - SAND - DROP) / (WALKT - 2))); const id = askNow() || ''; if (id !== arrived) { arrived = id; if (id === 'a-end') Sound.replay(); } $('here').style.opacity = askNow() ? 0 : ''; }
    document.body.classList.toggle('end', opening === 1 && !room && prog > SAND + SANDT - 1); const still = now - quietSince; document.body.classList.toggle('idle', opening === 1 && !room && still > 6000 && !document.querySelector('dialog[open]')); $('cue').classList.toggle('on', opening === 1 && !room && !auto && !askNow() && still > 1400 && !speed && (prog < 6 || still > 7000) && prog < TOTAL - 3);
    if (dt > .045 && opening === 1) { if (++slow > 50 && dpr > .8) { dprCap = Math.max(.75, dpr * .8); slow = 0; size(); } } else slow = Math.max(0, slow - .3);
  }
  raf = requestAnimationFrame(step);
}
function size() {
  W = innerWidth; H = innerHeight; const was = tall; tall = W / H < 1; dpr = Math.min(devicePixelRatio || 1, dprCap); gl.setPixelRatio(dpr); gl.setSize(W, H, false); uRes.value.set(W * dpr, H * dpr); if (was !== tall) look.tx = look.ty = 0;
  cam.aspect = dcam.aspect = gcam.aspect = W / H; cam.fov = tall ? 66 : 54; cam.updateProjectionMatrix(); dustMat.uniforms.dp.value = dpr; const h = Math.tan(20 * Math.PI / 180); gD = Math.min(4.5 / h, 7.2 / (h * W / H)); dcam.updateProjectionMatrix(); gcam.updateProjectionMatrix(); setTitle();
}
function arrive() { document.body.classList.remove('shut'); $('gate').classList.add('gone'); speed = calm.matches ? 0 : .8; lead = calm.matches ? 0 : 1.1; wake(); track('entered', { sound: Sound.on }); if (!Sound.on) { $('mute').classList.add('invite'); setTimeout(() => { $('mute').classList.remove('invite'); showSound(); }, 14000); } showSound(); }
let gateW = 0, gateV = 0, quietIn = false; const gateIn = d => { if (d > 0 || !entered) gateW = clamp(gateW + d); gateV = clamp(gateV + Math.max(0, d) * 3, 0, 2.2); };   // scrolling opens the doors too
addEventListener('wheel', e => { if (document.querySelector('dialog[open]')) return; const dy = e.target.closest?.('.days'); if (dy) { e.preventDefault(); dy.scrollLeft += e.deltaY + e.deltaX; return; } if (opening < 1) { e.preventDefault(); gateIn(clamp(e.deltaY * (e.deltaMode ? 32 : 1), -160, 160) / 520); return; } e.preventDefault(); const d = (e.deltaMode ? e.deltaY * 32 : e.deltaY); if (!room) nudge(clamp(d, -160, 160) / 105); }, { passive: false });
let sizeW = innerWidth; addEventListener('resize', () => { if (innerWidth === sizeW && tall && Math.abs(innerHeight - H) < 130) return; sizeW = innerWidth; size(); });
function setAuto(on) { auto = on ? { v: 0 } : false; autoWait = 0; $('auto').setAttribute('aria-pressed', !!on); $('auto').textContent = on ? 'Pause' : 'Walk for me'; lead = 0; if (on && prog > TOTAL - 3) goto(0); }
$('rooms').onclick = () => { if (room) leaveRoom(); setAuto(false); wake(); track('rooms', {}); goto(SAND + DROP + timeOf(doors[0].stop) - 2.5); };
$('auto').onclick = () => { if (room) leaveRoom(); setAuto(!auto); wake(); track('walk for me', { on: !!auto }); };

// leaning with the mouse; on a phone, sliding a finger sideways looks left and right
let grab = null, down = null;
const mist = $('hold'), coil = $('coil'); coil.innerHTML = `<path d="${LG.line}" pathLength="100" stroke-width="30"/><path class="b" d="${LG.bowl}" pathLength="100" stroke-width="30"/>`; const coils = [...coil.children]; let hp = 0;
function holding(now, dt) {
  if (grab && down && !gripOn && !room && opening === 1 && !grab.axis && !hold && now - down.at > 300 && !document.querySelector('dialog[open]')) { gripOn = true; glide = 0; if (auto) setAuto(false); look.free = now; }
  const on = gripOn || LOOKING() && room.held && down && now - down.at > 160; grip += ((gripOn ? 1 : 0) - grip) * (1 - Math.exp(-dt * 5)); if (grip < .001) grip = 0; hp += ((on ? 1 : 0) - hp) * (1 - Math.exp(-dt * (on ? 2.6 : 7)));
  if (on !== holding.was) { holding.was = on; document.body.classList.toggle('grip', !!on); Sound.duck(on); if (on) Sound.note(5, .16); else if (holding.x != null) { const r = document.createElement('i'); r.className = 'ring'; r.style.left = holding.x + 'px'; r.style.top = holding.y + 'px'; document.body.append(r); setTimeout(() => r.remove(), 1500); } }
  if (hp > .004) { if (grab) { holding.x = grab.x; holding.y = grab.cy ?? grab.y; } mist.style.opacity = hp; mist.style.setProperty('--x', holding.x + 'px'); mist.style.setProperty('--y', holding.y + 'px'); coil.style.opacity = Math.min(1, hp * 1.6); coil.style.transform = `translate(${holding.x}px,${holding.y}px) translate(-50%,-34%) rotate(${((1 - hp) * -50).toFixed(1)}deg)`; dash(coils[0], hp * 1.04); dash(coils[1], (hp - .75) * 4); } else if (mist.style.opacity !== '0') mist.style.opacity = coil.style.opacity = 0;
}
addEventListener('pointerdown', e => { wake(); if (entered && opening < 1 || e.target.closest?.('button,input,label,a,dialog,svg#plan')) return; grab = { x: e.clientX, y: e.clientY, y0: e.clientY, id: e.pointerId, axis: '' };  down = { x: e.clientX, y: e.clientY, t: e.timeStamp, at: performance.now() }; if (LOOKING()) { room.held = true; room.vy = 0; document.body.classList.add('held'); } });
addEventListener('pointermove', e => {
  if (grab && LOOKING()) { const f = frame(), g = VT * 2 / (2 * f.hh) * 1.25, dx = (e.clientX - grab.x) * g, dy = (e.clientY - grab.y) * g, dt = Math.max(8, e.timeStamp - (grab.t || e.timeStamp - 16)) / 1000; grab.x = e.clientX; grab.y = e.clientY; grab.t = e.timeStamp; room.ty -= dx; room.tp -= dy; room.vy = mix(room.vy || 0, clamp(-dx / dt, -3, 3), .5); if (Math.abs(e.clientX - down.x) > 12) { room.moved = true; $('turn').classList.remove('on'); } return; }
  if (room) return;
  if (grab && opening < 1 && !entered) { const d = grab.y - e.clientY; grab.y = e.clientY; gateIn(d / (H * .45)); return; }
  if (grab && !gripOn && e.pointerType === 'mouse' && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 7) { gripOn = true; glide = 0; if (auto) setAuto(false); }
  if (grab && gripOn) { const f = frame(), sandy = prog > SAND + OPEN, kx = sandy ? W * .55 : Math.max(60, (f.hw - W / 2) * .85), ky = sandy ? H * .7 : Math.max(60, (f.hh - H / 2) * .85); look.tx = clamp(look.tx - (e.clientX - grab.x) / kx, -1, 1); look.ty = clamp(look.ty - (e.clientY - (grab.cy ?? grab.y)) / ky, -1, 1); grab.x = e.clientX; grab.cy = e.clientY; look.free = performance.now(); wake(); return; }
  if (grab && e.pointerType !== 'mouse' && opening === 1) {   // on a phone: slide up and hold to keep walking, slide sideways to look
    const dx = e.clientX - grab.x, dy = grab.y0 - e.clientY; if (!grab.axis && Math.hypot(e.clientX - grab.x, dy) > 9) grab.axis = Math.abs(dx) > Math.abs(dy) * 1.2 ? 'x' : 'y';
    if (grab.axis === 'y') { if (auto) setAuto(false); hold = Math.abs(dy) < 12 ? 0 : Math.sign(dy) * clamp((Math.abs(dy) - 12) / 85, .4, TOP); if (Math.sign(grab.y - e.clientY) * hold < 0 && Math.abs(grab.y - e.clientY) > 6) { grab.y0 = e.clientY; } grab.y = e.clientY; }
    else if (grab.axis === 'x' && tall) { const f = frame(); look.tx = clamp(look.tx - dx / Math.max(40, f.hw - W / 2), -1, 1); grab.x = e.clientX; look.free = performance.now(); } wake(); return; }
  if (!calm.matches && e.pointerType === 'mouse' && !tall) { look.tx = e.clientX / W * 2 - 1; look.ty = e.clientY / H * 2 - 1; wake(); }
}, { passive: true });
for (const e of ['pointerup', 'pointercancel']) addEventListener(e, e => { if (hold) lead = clamp(hold * 1.1, -LEAD, LEAD); hold = 0; const was = gripOn; if (gripOn) { gripOn = false; look.free = performance.now(); if (tall || e.pointerType !== 'mouse') look.ty = 0; } if (down && !was && e.type === 'pointerup' && Math.hypot(e.clientX - down.x, e.clientY - down.y) < 9 && e.timeStamp - down.t < 500) touch(e.clientX, e.clientY); down = null; if (room) { room.held = false; if (grab && grab.t && e.timeStamp - grab.t > 90) room.vy = 0; } grab = null; document.body.classList.remove('held'); });

/* ---------- looking around one room ---------- */
function enterRoom(id) {
  const R = TOUR.rooms[id]; if (opening < 1 || room) return; setAuto(false); glide = 0; const house = prog < FIRE, d = doors.find(x => x.id === id), t = DROP + timeOf(d.stop); if (!house && Math.abs(prog - SAND - t) > 6) prog = SAND + t; if (house) jump = null; speed = lead = 0;
  room = { id, house, phase: 'go', k: 0, t0: prog - SAND, f: R.a, idle: 0, vy: 0, dir: 1 }; $('bname').textContent = R.name; $('bline').textContent = R.line; $('leave').textContent = house ? 'Back to the house' : 'Back to the sand'; document.body.classList.add('room'); if (tall) look.tx = 0; $('leave').focus({ preventScroll: true }); Sound.note(6, .3); track('looked around', { room: R.name, from: house ? 'house' : 'sand' }); }
function leaveRoom() {
  if (!room || room.phase === 'out') return; const { id, house } = room; document.body.classList.remove('room', 'held'); $('turn').classList.remove('on'); seen.add(id); if (room.phase === 'look') { room.phase = 'out'; room.k = 0; } else room = null; const d = doors.find(x => x.id === id);
  if (!house) { prog = SAND + DROP + timeOf(d.stop + 1.2); if (room) room.t0 = prog - SAND; } speed = lead = 0; here = ''; wake(); Sound.yes(4); track('left room', { room: TOUR.rooms[id].name, seen: seen.size }); }
$('stay').onclick = () => enterRoom(showRoom.now); $('leave').onclick = leaveRoom;
addEventListener('keydown', e => { wake(); if (e.target.closest?.('dialog,input')) return; if (room) { if (e.key === 'Escape') leaveRoom(); else if (LOOKING() && /^Arrow(Left|Right)$/.test(e.key)) { room.keyx = e.key === 'ArrowRight' ? 1.1 : -1.1; room.moved = true; $('turn').classList.remove('on'); } } else if (!entered && ['ArrowDown', 'ArrowUp', 'w'].includes(e.key) && e.target === document.body) { e.preventDefault(); gateIn(e.key === 'ArrowUp' ? -.1 : .16); } else if (opening === 1 && ['ArrowUp', 'ArrowDown', 'w', 's'].includes(e.key)) { e.preventDefault(); if (auto) setAuto(false); key = e.key === 'ArrowDown' || e.key === 'w' ? Math.max(key, 1.4) : Math.min(key, -1.4); } });
addEventListener('keyup', e => { if (room) room.keyx = 0; if (key) { key = 0; lead = 0; } }); addEventListener('blur', () => { key = hold = 0; });
addEventListener('wheel', e => { if (LOOKING() && !document.querySelector('dialog[open]')) { room.ty += clamp(e.deltaY + e.deltaX, -160, 160) * .0024; room.moved = true; $('turn').classList.remove('on'); } }, { passive: true });

/* ---------- map ----------
   The house as a small clay model, rendered twice: at dusk (map_off) and with its lamps lit (map_lit).
   Places the visitor has been to show their lit version. Corners are measured on the original floor plan. */
const MX = x => +((x - 142.5) * .93373).toFixed(1), MY = y => +((y - 60.4) * .8929).toFixed(1), box4 = (a, b, c, d) => [a, b, c, b, c, d, a, d];
const MAP = [['pool', 'Pool', [164, 90, 437, 90, 437, 300, 462, 328, 531, 328, 531, 465, 164, 465], 312, 285], ['dining', 'Dining', box4(495, 142, 785, 273), 640, 210], ['kitchen', 'Kitchen', box4(676, 273, 785, 438), 727, 372],
  ['court', 'Courtyard', [437, 190, 495, 190, 495, 273, 676, 273, 676, 705, 604, 705, 604, 543, 484, 543, 484, 608, 354, 608, 354, 555, 232, 555, 232, 465, 531, 465, 531, 328, 462, 328, 437, 300], 596, 505], ['isis', 'Isis', box4(222, 555, 352, 705), 288, 640], ['lounge', 'Lounge', box4(354, 608, 484, 705), 419, 668], ['osiris', 'Osiris', box4(484, 543, 604, 705), 546, 650],
  ['living', 'Living room', box4(485, 705, 785, 843), 600, 762], ['baths', 'Bathrooms', box4(164, 705, 485, 843), 350, 806], ['horus', 'Horus', box4(164, 843, 286, 1062), 226, 970], ['hathor', 'Hathor', box4(286, 843, 428, 1062), 354, 940], ['sitting', 'Sitting', box4(428, 843, 546, 1020), 488, 938], ['amun', 'Amun', box4(546, 843, 677, 1020), 612, 938],
  ['pavilion', 'Pavilion', [164, 1133, 484, 1133, 484, 1203, 444, 1220, 426, 1252, 426, 1352, 465, 1352, 465, 1453, 164, 1453], 328, 1276], ['fire', 'Firepit', [428, 1020, 677, 1020, 677, 1078, 785, 1078, 785, 1281, 645, 1281, 645, 1453, 465, 1453, 465, 1352, 426, 1352, 426, 1252, 444, 1220, 484, 1203, 484, 1133, 428, 1133], 557, 1364]], MAPAS = { palm: 'pool', reeds: 'court', alley: 'court', night: 'fire' };
const been = new Set(), corners = p => { const o = []; for (let i = 0; i < p.length; i += 2) o.push(MX(p[i]) + ',' + MY(p[i + 1])); return o.join(' '); }, src = u => window.PICS?.[u] || u;
$('plan').innerHTML = `<defs>${MAP.map(([id, , p]) => `<clipPath id="c-${id}"><polygon points="${corners(p)}"/></clipPath>`).join('')}</defs><image data-src="map_off.jpg" width="620" height="1269" preserveAspectRatio="none"/>` + MAP.map(([id, n, p, x, y]) => `<g data-go="${id}" tabindex="0" role="button" aria-label="${n}" class="${TOUR.rooms[id] ? 'nm' : ''}"><g clip-path="url(#c-${id})"><image class="glow" data-src="map_lit.jpg" width="620" height="1269" preserveAspectRatio="none"/></g><polygon class="rm" points="${corners(p)}"/><text x="${MX(x)}" y="${MY(y)}">${n}</text></g>`).join('') + `<text class="far" x="${MX(730)}" y="${MY(626)}">Bedroom</text><text class="far" x="${MX(296)}" y="${MY(1103)}">Herb garden</text><g id="you" style="display:none"><circle r="17" fill="#F0862E" opacity=".28"/><circle r="6.5" fill="#FFE2B0"/></g>`;
$('places').innerHTML = MAP.map(([id, n]) => `<button type="button" data-place="${id}">${n}</button>`).join('');
const spot = id => $('plan').querySelector(`g[data-go="${id}"]`);
function openMap() { $('plan').querySelectorAll('image[data-src]').forEach(i => { i.setAttribute('href', src(i.dataset.src)); i.removeAttribute('data-src'); }); markMap(); }
function markMap() {
  const p = MAPAS[here] || here; if (spot(p)) been.add(p); seen.forEach(r => been.add(r));
  $('plan').querySelectorAll('g[data-go]').forEach(g => { g.classList.toggle('now', g.dataset.go === p); g.classList.toggle('been', been.has(g.dataset.go)); }); $('places').querySelectorAll('button').forEach(b => { b.classList.toggle('been', been.has(b.dataset.place)); b.classList.toggle('now', b.dataset.place === p); });
  $('beenN').textContent = been.size ? `You have lit ${been.size} of ${MAP.length} places.` : 'Every place you visit lights its lamps.';
  const m = MAP.find(m => m[0] === p); $('you').style.display = m ? '' : 'none'; if (m) $('you').setAttribute('transform', `translate(${MX(m[3])} ${MY(m[4]) - 40})`);
}
for (const e of ['pointerover', 'pointerout', 'focusin', 'focusout']) $('places').addEventListener(e, ev => { const b = ev.target.closest('button'); if (b) spot(b.dataset.place).classList.toggle('hot', e === 'pointerover' || e === 'focusin'); });
$('places').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(spot(b.dataset.place)); });
const pick = g => { $('map').close(); const p = g.dataset.go; if (room) { room = null; document.body.classList.remove('room', 'held'); $('turn').classList.remove('on'); } track('jumped', { place: p }); if (TOUR.rooms[p]) { const h = HOUSE.find(h => h.id === p); goto(mix(h.from, h.to, .5) + .3); lead = 0; enterRoom(p); return; } goto( p === 'court' ? startOf('court') + 1 : startOf(p) + .8); };
$('plan').addEventListener('click', e => { const g = e.target.closest('g[data-go]'); if (g) pick(g); }); $('plan').addEventListener('keydown', e => { const g = e.target.closest('g[data-go]'); if (g && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); pick(g); } });

/* ---------- begin ---------- */
goto = p => { p = clamp(p, 0, TOTAL - .001); if (opening < 1) { entered = true; opening = 1; document.body.classList.remove('shut'); $('gate').classList.add('gone'); } else { glide = 0; const f = Math.round(frameAt(Math.min(prog, FIRE - .001))); jump = { k: 0, g: f / GOP | 0, tex: prog < FIRE ? reel.get(f) : null }; if (!jump.tex) jump = null; } prog = Math.max(0, p - .3); speed = lead = 0; dir = 1; if (p < FIRE) lead = .5; wake(); };
TOTAL = SAND + SANDT + END; size(); tickLast = performance.now(); raf = requestAnimationFrame(step);
const enter = loud => { if (entered) return; $('loud').disabled = $('quiet').disabled = true; Sound.set(loud); showSound(); const go = () => { entered = true; Sound.door(); $('load').textContent = ''; $('gate').classList.add('gone'); }; if (reel.get(0)) return go(); $('load').textContent = 'Lighting the lamps'; const t0 = performance.now(), t = setInterval(() => { if (reel.get(0) || performance.now() - t0 > 15000) { clearInterval(t); go(); } }, 120); };
$('loud').onclick = () => enter(true); $('quiet').onclick = () => enter(false);
// if the graphics card drops the picture, keep the page dark, use less memory and carry on from the same step
let lostT = 0; $('view').addEventListener('webglcontextlost', e => { e.preventDefault(); $('view').style.visibility = 'hidden'; cancelAnimationFrame(raf); reel.lost(); dprCap = 1; setAuto(false); track('graphics lost', {}); lostT = setTimeout(() => { $('sorry').hidden = false; }, 2500); });
$('view').addEventListener('webglcontextrestored', () => { clearTimeout(lostT); $('sorry').hidden = true; setTimeout(() => { reel.lost(); size(); $('view').style.visibility = ''; tickLast = performance.now(); cancelAnimationFrame(raf); raf = requestAnimationFrame(step); }, 60); });
$('again').onclick = () => { try { sessionStorage.setItem('walk', JSON.stringify({ p: prog, a: answers })); } catch (e) {} location.reload(); };
window.__walk = { onward(q) { if (q === 'group' ? prog > LIT && prog < QM : prog > QM && prog < RS) glideTo(q === 'group' ? QM + MONTH * .28 : SAND + 1.2); }, openMap, been, TOTAL, FIRE, LIT, QM, RS, HOUSE, MONTH, END, SAND, DROP, SANDT, WALKT, doors, timeOf, seen, touch, glideTo, sky(h) { skyWant = h; }, startOf, reel, answers, get prog() { return prog; }, get room() { return room; }, goto: p => goto(p), enterRoom, leaveRoom, stop() { cancelAnimationFrame(raf); },
  async still(p, t = 3, o, rm) { cancelAnimationFrame(raf); uTime.value = t; jump = null; if (o !== undefined) { opening = o; dawn.value = 1; sig = 9; title.forEach(m => m.material.uniforms.k.value = 1.02); } else { opening = 1; document.body.classList.remove('shut'); $('gate').classList.add('gone'); prog = p; } room = null; document.body.classList.remove('room'); speed = 0; const h = () => Math.min(prog, FIRE - .001); for (let i = 0; i < 400; i++) { feed(); if (prog > FIRE + 1 || moment(h()).slice(0, 2).every(ready)) break; await new Promise(r => setTimeout(r, 30)); } if (rm) { enterRoom(rm.id); room.phase = rm.phase; room.k = rm.k || 0; const R = TOUR.rooms[rm.id]; room.f = roomAt(R, room.k); const L = limits(R); room.ty = room.yaw = clamp(rm.yaw ?? R.pano.start, L[0], L[1]); room.tp = room.pitch = clamp(R.pano.tip, Math.min(L[2], L[3]), Math.max(L[2], L[3])); for (let i = 0; i < 200; i++) { feed(); await new Promise(r => setTimeout(r, 25)); if (ready(Math.floor(room.f)) && ready(R.b) && ready(R.b - 1)) break; } wide(filmMat.uniforms, R); for (let i = 0; i < 100 && !R.tex.image; i++) await new Promise(r => setTimeout(r, 30)); } soulN = prog > LIT + .15 ? answers.group : 0; soulSet = -1; here = o === undefined ? prog > SAND ? 'sand' : SPANS[spanAt(h())].place : ''; for (let i = 0; i < (prog > FIRE - 1 ? 14 : 2); i++) draw(i && !rm ? .3 : .004); if (tall && pull != null) { const f = frame(); look.x = clamp((pull - .5) * 2 * f.hw / Math.max(1, f.hw - W / 2), -1, 1); draw(.01); } markMap(); return true; } };
}

/* ---------- questions, sheets and the message ---------- */
const months = (() => { const n = new Date(), a = []; for (let i = 1; i < 12; i++) a.push(new Date(n.getFullYear(), n.getMonth() + i, 1).toLocaleString('en', { month: 'long' })); return a; })();
$('months').innerHTML = [...months, 'Not sure yet'].map(m => `<button class="lamp" type="button">${m}</button>`).join('');
const day = s => new Date(s + 'T12:00').toLocaleDateString('en', { day: 'numeric', month: 'long' }), list = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a.at(-1), low = s => s[0].toLowerCase() + s.slice(1);
function whenText() { return answers.from && answers.till ? `${day(answers.from)} to ${day(answers.till)}` : answers.from ? `from ${day(answers.from)}` : answers.month && answers.month !== 'Not sure yet' ? answers.month : answers.month; }
function refresh() {
  const w = answers.month === 'Not sure yet' ? '' : whenText(), p = `${answers.group} ${answers.group === 1 ? 'person' : 'people'}`, s = [answers.groupSet ? p : '', w].filter(Boolean).join(', ');
  $('yours').textContent = s ? `${s[0].toUpperCase() + s.slice(1)}. The whole house, for your group alone.` : 'The whole house, for your group alone.';
  const who = $('who').value.trim(), at = callText(), m = [`Hello${who ? ', this is ' + who : ''}. I'd like to walk through Oracle Sanctuary with you live.`, '', answers.groupSet ? `Group: ${p}` : '', w ? `When: ${w}` : '', answers.love.length ? `Interested in: ${list(answers.love.map(low))}` : '', at ? `Time for the call: ${at}` : ''].filter((s, i) => s || i === 1).join('\n').trim();
  $('msg').textContent = m; $('wa').href = $('wa2').href = 'https://wa.me/201146487471?text=' + encodeURIComponent(m);
}
let yes = 0, onT = 0; const lamps = () => { document.querySelectorAll('#months .lamp').forEach(b => b.setAttribute('aria-pressed', b.textContent === answers.month)); document.querySelectorAll('#love .lamp').forEach(b => b.setAttribute('aria-pressed', answers.love.includes(b.textContent))); }; lamps();
$('months').addEventListener('click', e => { const b = e.target.closest('.lamp'); if (!b) return; answers.month = b.textContent; answers.from = answers.till = ''; drawCal(); lamps(); refresh(); Sound.yes(yes++ % 7); track('yes', { question: 'month', value: answers.month }); setTimeout(() => window.__walk?.onward('month'), 900); });
$('love').addEventListener('click', e => { const b = e.target.closest('.lamp'); if (!b) return; const v = b.textContent, i = answers.love.indexOf(v); i < 0 ? answers.love.push(v) : answers.love.splice(i, 1); lamps(); refresh(); if (i < 0) { Sound.yes(yes++ % 7); track('yes', { question: 'love', value: v }); } });
const showGroup = () => { $('n').value = answers.group; $('num').textContent = answers.group; $('unit').textContent = answers.group === 1 ? 'person' : 'people'; redrawSeats(answers.group); };
$('n').addEventListener('input', e => { const v = +e.target.value; if (v !== answers.group) Sound.note(v * .7 | 0, .3); answers.group = v; answers.groupSet = true; showGroup(); refresh(); });
$('n').addEventListener('change', () => { Sound.yes(yes++ % 7); track('yes', { question: 'group', value: answers.group }); clearTimeout(onT); onT = setTimeout(() => window.__walk?.onward('group'), 1500); });
$('who').addEventListener('input', refresh);
/* ---------- a time for the live walk ----------
   Times are offered in Siwa's day (HOURS_OPEN) and shown in the visitor's own time. On the real site a booking service supplies the free times. */
const HOURS_OPEN = [10, 20], ZONE = Intl.DateTimeFormat().resolvedOptions().timeZone || '', CITY = ZONE.split('/').pop().replace(/_/g, ' '), inSiwa = (d, o) => d.toLocaleString('en-GB', { timeZone: 'Africa/Cairo', ...o }), HM = { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' };
const siwaTime = (y, m, d, h) => { const u = Date.UTC(y, m, d, h), w = +inSiwa(new Date(u), { hour: '2-digit', hourCycle: 'h23' }), off = (w - h + 36) % 24 - 12; return new Date(u - off * 36e5); };
const same = !ZONE || siwaTime(2026, 6, 1, 12).getTime() === new Date(2026, 6, 1, 12).getTime() && siwaTime(2026, 11, 1, 12).getTime() === new Date(2026, 11, 1, 12).getTime();
const calls = (() => { const by = new Map(), n = new Date(); for (let i = 1; i <= 15; i++) { const b = new Date(n.getTime() + i * 864e5); for (let h = HOURS_OPEN[0]; h < HOURS_OPEN[1]; h++) { const t = siwaTime(b.getUTCFullYear(), b.getUTCMonth(), b.getUTCDate(), h), lh = t.getHours(), k = t.toLocaleDateString('en-CA'); if (lh < 7 || lh > 22) continue; by.has(k) || by.set(k, []); by.get(k).push(t); } } return [...by].slice(0, 14); })();   // never in the visitor's own night
let callDay = calls[0][0];
function callText() { if (!answers.call) return ''; const d = new Date(answers.call), a = d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' }), t = d.toLocaleTimeString('en-GB', HM); return same ? `${a} at ${t}, Siwa time` : `${a} at ${t} ${CITY} time (${inSiwa(d, HM)} in Siwa)`; }
function drawCalls() {
  const pickd = answers.call && new Date(answers.call), list = calls.find(c => c[0] === callDay)[1];
  document.querySelectorAll('.slots').forEach(s => { const x = s.querySelector('.days')?.scrollLeft || 0;
    s.innerHTML = `<div class="days" role="group" aria-label="Day">${calls.map(([k, [d]]) => `<button type="button" class="dy" data-day="${k}" aria-pressed="${k === callDay}"><span>${d.toLocaleDateString('en-GB', { weekday: 'short' })}</span><b>${d.getDate()}</b><span>${d.toLocaleDateString('en-GB', { month: 'short' })}</span></button>`).join('')}</div><div class="times" role="group" aria-label="Time">${list.map(t => `<button type="button" class="tm" data-t="${t.toISOString()}" aria-pressed="${!!pickd && +pickd === +t}">${t.toLocaleTimeString('en-GB', HM)}</button>`).join('')}</div><p class="zone">${same ? 'Siwa time.' : `Shown in ${CITY} time. ${list[0].toLocaleTimeString('en-GB', HM)} for you is ${inSiwa(list[0], HM)} in Siwa.`}</p>`; s.querySelector('.days').scrollLeft = x; });
  const d = pickd; $('a-end').classList.toggle('set', !!d); $('eh').textContent = d ? `See you ${d.toLocaleDateString('en-GB', { weekday: 'long' })} at ${d.toLocaleTimeString('en-GB', HM)}.` : 'Now walk it with us live.';
  $('ep').textContent = d ? `${same ? '' : inSiwa(d, HM) + ' in Siwa. '}Send us this time and we'll confirm the call.` : 'Twenty minutes by video, with someone who lives here. Pick a time that suits you.';
  if (d && window.__walk) { const h = +inSiwa(d, { hour: '2-digit', hourCycle: 'h23' }), m = +inSiwa(d, { month: 'numeric' }), late = m > 4 && m < 10 ? 1.5 : 0; __walk.sky(h < 15 + late ? .74 : h < 16 + late ? .62 : h < 18 + late ? .46 : .06); }
}
document.addEventListener('click', e => { const a = e.target.closest('.dy'), t = e.target.closest('.tm'); if (a) { callDay = a.dataset.day; Sound.note(4, .3); drawCalls(); } else if (t) { answers.call = t.dataset.t; Sound.yes(yes++ % 7); track('call time', { value: answers.call }); drawCalls(); refresh(); } });
$('again2').onclick = () => { answers.call = ''; drawCalls(); refresh(); }; drawCalls();
document.addEventListener('click', e => { const o = e.target.closest('[data-open]'), c = e.target.closest('[data-close]'); if (o) { document.querySelectorAll('dialog[open]').forEach(d => d.close()); refresh(); const d = $(o.dataset.open); d.showModal(); d.scrollTop = 0; if (d.id === 'map') { window.__walk?.openMap?.(); const y = d.querySelector('g.now'), w = $('mapbox'); if (y) { const q = w.scrollHeight > w.clientHeight + 9 ? w : d; q.scrollTop = 0; q.scrollTop = y.getBoundingClientRect().top - q.getBoundingClientRect().top - q.clientHeight * .4; } } track('opened', { sheet: o.dataset.open }); } else if (c) c.closest('dialog').close(); else if (e.target.matches('dialog')) e.target.close(); });
for (const w of ['wa', 'wa2']) $(w).addEventListener('click', () => track('live walk', { via: 'whatsapp', time: answers.call }));
$('copy').addEventListener('click', async e => { const b = e.target; try { await navigator.clipboard.writeText($('msg').textContent); b.textContent = 'Copied'; track('live walk', { via: 'copy' }); } catch (x) { const r = document.createRange(); r.selectNodeContents($('msg')); const s = getSelection(); s.removeAllRanges(); s.addRange(r); b.textContent = 'Selected, now copy it'; } setTimeout(() => b.textContent = 'Copy the message', 2200); });

// calendar
let calM = new Date(); calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1);
const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
function drawCal() {
  const y = calM.getFullYear(), m = calM.getMonth(), first = (new Date(y, m, 1).getDay() + 6) % 7, n = new Date(y, m + 1, 0).getDate(), today = iso(new Date());
  $('calh').textContent = calM.toLocaleString('en', { month: 'long', year: 'numeric' }); $('prev').disabled = iso(calM) <= today;
  let h = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'].map(d => `<span>${d}</span>`).join('') + '<i></i>'.repeat(first);
  for (let d = 1; d <= n; d++) { const k = iso(new Date(y, m, d)), c = k === answers.from || k === answers.till ? 'pick' : answers.from && answers.till && k > answers.from && k < answers.till ? 'in' : ''; h += `<button type="button" data-k="${k}" class="${c}" ${k <= today ? 'disabled' : ''} aria-label="${day(k)}">${d}</button>`; }
  $('cal').innerHTML = h;
}
$('cal').addEventListener('click', e => { const k = e.target.dataset.k; if (!k) return; if (!answers.from || answers.till || k <= answers.from) { answers.from = k; answers.till = ''; } else answers.till = k; const nights = answers.till ? Math.round((new Date(answers.till + 'T12:00') - new Date(answers.from + 'T12:00')) / 864e5) : 0; $('caln').textContent = nights ? `${nights} night${nights > 1 ? 's' : ''}, ${whenText()}. We'll confirm the dates with you.` : 'Now pick your last day.'; answers.month = new Date(answers.from + 'T12:00').toLocaleString('en', { month: 'long' }); document.querySelectorAll('#months .lamp').forEach(b => b.setAttribute('aria-pressed', b.textContent === answers.month)); Sound.note(nights ? 7 : 4, .4); drawCal(); refresh(); $('cal').querySelector(`[data-k="${k}"]`)?.focus(); });
$('prev').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() - 1, 1); drawCal(); }; $('next').onclick = () => { calM = new Date(calM.getFullYear(), calM.getMonth() + 1, 1); drawCal(); };
drawCal();


function showSound() { $('mute').textContent = Sound.on ? 'Sound on' : $('mute').classList.contains('invite') ? 'Turn on sound' : 'Sound off'; $('mute').setAttribute('aria-pressed', Sound.on); }
$('mute').onclick = () => { $('mute').classList.remove('invite'); Sound.set(!Sound.on); showSound(); track('sound', { on: Sound.on }); };
// keep the visitor's place and words if the page updates while it is open
const hot = window.claude?.hot, keep = d => { if (!d || !d.a) return; Object.assign(answers, d.a); $('who').value = d.who || ''; showGroup(); lamps(); drawCalls(); if (d.p != null) goto(d.p); refresh(); };
try { const w = JSON.parse(sessionStorage.getItem('walk')); sessionStorage.removeItem('walk'); if (w) keep(w); } catch (e) {}
hot?.snapshot?.(() => ({ a: answers, who: $('who').value, p: entered && window.__walk ? window.__walk.prog : null }));
if (hot?.ready) hot.ready(keep); else keep(hot?.data);
document.addEventListener('visibilitychange', () => Sound.pause(document.hidden));
refresh();
}
