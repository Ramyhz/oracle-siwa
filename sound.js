/* All sound is made in the browser: wind, water, night insects, fire, a slow drone and a plucked string.
   The sounds of people are four short composed recordings (see TRACKS).
   Swap any of these for real recordings from the house later. */
const Sound = (() => {
  let ac, out, wet, on = false, mix = {}, notes = [], played = [], timer, feet, gLevel = 0;
  // a slow scale around D with a lowered second, close to the feel of Hijaz
  const scale = [146.83, 155.56, 185, 196, 220, 233.08, 261.63, 293.66, 311.13, 369.99, 392, 440];

  function noise(sec, brown) {
    const b = ac.createBuffer(1, ac.sampleRate * sec, ac.sampleRate), d = b.getChannelData(0);
    let l = 0;
    for (let i = 0; i < d.length; i++) { const w = Math.random() * 2 - 1; l = brown ? (l + .02 * w) / 1.02 : w; d[i] = brown ? l * 3.2 : w; }
    const f = ac.sampleRate * .5 | 0;                       // blend the ends so the loop has no click
    for (let i = 0; i < f; i++) { const k = i / f; d[i] = d[i] * k + d[d.length - f + i] * (1 - k); }
    return b;
  }
  function loop(buf, end) { const s = ac.createBufferSource(); s.buffer = buf; s.loop = true; if (end) s.loopEnd = buf.duration - .5; s.start(); return s; }
  function filt(type, f, q = .7) { const n = ac.createBiquadFilter(); n.type = type; n.frequency.value = f; n.Q.value = q; return n; }
  function gain(v = 0, to = out) { const g = ac.createGain(); g.gain.value = v; g.connect(to); return g; }
  function lfo(param, hz, depth) { const o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = hz; g.gain.value = depth; o.connect(g).connect(param); o.start(); }

  function pluckBuffer(f) {                                 // Karplus-Strong string
    const sr = ac.sampleRate, n = sr * 2.6 | 0, b = ac.createBuffer(1, n, sr), d = b.getChannelData(0), p = Math.round(sr / f), r = new Float32Array(p);
    let last = 0; for (let i = 0; i < p; i++) { last = last * .55 + (Math.random() * 2 - 1) * .45; r[i] = last; }
    for (let i = 0; i < n; i++) { const j = i % p, v = r[j]; d[i] = v * Math.min(1, i / 60); r[j] = (v + r[(j + 1) % p]) * .4982; }
    return b;
  }
  function start() {
    if (ac) return;
    ac = new (window.AudioContext || window.webkitAudioContext)();
    out = ac.createGain(); out.gain.value = 0;
    const comp = ac.createDynamicsCompressor(); out.connect(comp).connect(ac.destination);
    const rev = ac.createConvolver(), ir = ac.createBuffer(2, ac.sampleRate * 3.4, ac.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < d.length; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / d.length, 2.8); }
    rev.buffer = ir; wet = ac.createGain(); wet.gain.value = .5; wet.connect(rev); rev.connect(out);
    const br = noise(7, true), wh = noise(5, false);

    mix.wind = gain(); const wf = filt('lowpass', 420); loop(br, 1).connect(wf).connect(mix.wind); lfo(wf.frequency, .07, 210); lfo(wf.frequency, .19, 80);
    mix.water = gain(); const w1 = filt('bandpass', 900, .8), w2 = filt('bandpass', 2300, 1.4), wg = gain(.35, mix.water);
    loop(wh, 1).connect(w1).connect(mix.water); loop(wh, 1).connect(w2).connect(wg); lfo(w1.frequency, .6, 220); lfo(wg.gain, 1.7, .18);
    mix.night = gain();
    [[4180, 17, .5], [4630, 13, .27]].forEach(([f, r, a], i) => {
      const o = ac.createOscillator(), g = ac.createGain(), g2 = gain(a, mix.night); o.frequency.value = f; g.gain.value = 0; o.connect(g).connect(g2); lfo(g.gain, r, .5); lfo(g2.gain, .3 + i * .13, a * .8); o.start();
    });
    mix.fire = gain(); const ff = filt('lowpass', 300); loop(br, 1).connect(ff).connect(mix.fire);
    const cr = ac.createBuffer(1, ac.sampleRate * 6, ac.sampleRate), cd = cr.getChannelData(0);
    for (let k = 0; k < 95; k++) { const at = Math.random() * (cd.length - 900) | 0, a = Math.pow(Math.random(), 3) * .9 + .06; for (let i = 0; i < 700; i++) cd[at + i] += (Math.random() * 2 - 1) * a * Math.exp(-i / 70); }
    const ch = filt('highpass', 900); loop(cr).connect(ch).connect(mix.fire);
    mix.drone = gain(0, out); const lp = filt('lowpass', 520), dg = gain(.5, wet); lp.connect(mix.drone); mix.drone.connect(dg);
    [73.42, 110, 146.83, 220.4].forEach((f, i) => { [-.35, .4].forEach(d => { const o = ac.createOscillator(), g = ac.createGain(); o.type = i > 1 ? 'triangle' : 'sine'; o.frequency.value = f + d; g.gain.value = [.3, .2, .1, .035][i]; o.connect(g).connect(lp); lfo(g.gain, .04 + i * .017, g.gain.value * .5); o.start(); }); });
for (const n in TRACKS) mix[n] = gain(); ['pool', 'table', 'circle', 'guitar'].reduce((p, n) => p.then(() => fetchTrack(n)), Promise.resolve());
    notes = scale.map(pluckBuffer);
    wander();
  }
  function note(i, v = .5, at = 0, keep) {
    if (!ac || !on) { if (keep) played.push(i); return; }
    const s = ac.createBufferSource(), g = ac.createGain(), p = ac.createStereoPanner ? ac.createStereoPanner() : ac.createGain();
    s.buffer = notes[Math.max(0, Math.min(notes.length - 1, i))]; g.gain.value = v; if (p.pan) p.pan.value = Math.random() * .7 - .35;
    s.connect(g).connect(p); p.connect(out); p.connect(wet); s.start(ac.currentTime + at);
    if (keep) played.push(i);
  }
  function wander() {                                       // a sparse phrase every few seconds
    clearTimeout(timer);
    if (on && gLevel < .1) { let i = 2 + Math.random() * 6 | 0; const n = 1 + Math.random() * 3.4 | 0; let t = 0; for (let k = 0; k < n; k++) { note(i, .13 + Math.random() * .1, t); i += [-2, -1, -1, 1, 1, 2][Math.random() * 6 | 0]; i = Math.max(0, Math.min(10, i)); t += .32 + Math.random() * .5; } }
    timer = setTimeout(wander, 5200 + Math.random() * 6500);
  }
  /* people already here: friends in the pool, a shared meal, a session in the pavilion, guitar and humming at the fire.
     Composed for this page. To use a real recording, replace the .mp3 (same name) and its length here. */
  const TRACKS = { pool: 34, table: 38, circle: 48, guitar: 160 / 3 }, tk = {};
  async function fetchTrack(n) { const t = tk[n] = tk[n] || {}; if (t.asked) return; t.asked = true; try { let b; if (window.SFX) { const q = atob(window.SFX[n]), u = new Uint8Array(q.length); for (let i = 0; i < q.length; i++) u[i] = q.charCodeAt(i); b = u.buffer; } else b = await (await fetch(n + '.mp3')).arrayBuffer(); t.buf = await ac.decodeAudioData(b); } catch (e) { t.asked = false; } }
  function playTrack(n, v) {
    const t = tk[n] = tk[n] || {}; if (v > .012) { t.quiet = 0; if (!t.buf) fetchTrack(n); else if (!t.src) { const s = t.src = ac.createBufferSource(); s.buffer = t.buf; s.loop = true; s.loopStart = .15; s.loopEnd = .15 + TRACKS[n]; s.connect(mix[n]); s.start(0, n === 'guitar' ? .15 : .15 + Math.random() * TRACKS[n]); } }
    else if (t.src) { t.quiet = t.quiet || ac.currentTime; if (ac.currentTime - t.quiet > 6) { t.src.stop(); t.src = null; } }
  }
  function hush(v, sec = 1.5) { if (ac) { out.gain.cancelScheduledValues(ac.currentTime); out.gain.setTargetAtTime(v, ac.currentTime, sec / 3); } }
  return {
    get on() { return on; },
    set(v) { on = v; if (v) { try { start(); ac.resume(); } catch (e) { on = false; } } hush(on ? .85 : 0); },
    pause(h) { if (on) hush(h ? 0 : .85, .6); },
    duck(d) { if (on) hush(d ? .34 : .85, d ? .8 : 1.4); },
    levels(l) { gLevel = l.guitar || 0; if (ac && on) for (const n in TRACKS) playTrack(n, l[n] || 0); if (ac) for (const k in mix) mix[k].gain.setTargetAtTime(l[k] || 0, ac.currentTime, .7); },
    note, yes(i) { note(i, .5, 0, true); note(i + 4, .22, .16); },
    door(soft) {                                                // heavy wood: a low push, then a slow groan
      if (!on) return; const t = ac.currentTime, g = gain(0), f = filt('lowpass', 190, 2), s = loop(noise(2, true)); s.connect(f).connect(g);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(1.5, t + .12); g.gain.exponentialRampToValueAtTime(.3, t + .7); g.gain.linearRampToValueAtTime(.55, t + 2); g.gain.linearRampToValueAtTime(0, t + 4); s.stop(t + 4.2);
      if (soft) { g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(.6, t + .1); g.gain.linearRampToValueAtTime(0, t + 1.1); note(4, .2, .3); return; } const o = ac.createOscillator(), og = gain(0), of = filt('bandpass', 420, 5); og.connect(wet); o.type = 'sawtooth'; o.connect(of).connect(og);
      o.frequency.setValueAtTime(52, t + .5); o.frequency.linearRampToValueAtTime(88, t + 1.6); o.frequency.linearRampToValueAtTime(61, t + 3); lfo(o.frequency, 9, 6);
      og.gain.setValueAtTime(0, t + .5); og.gain.linearRampToValueAtTime(.09, t + 1); og.gain.linearRampToValueAtTime(0, t + 3.2); o.start(t); o.stop(t + 3.4);
      [0, 3, 4, 7].forEach((n, i) => note(n, .3, 2 + i * .55));
    },
    ignite() { if (!on) return; const t = ac.currentTime, g = gain(0), f = filt('bandpass', 260, .6), s = loop(noise(2, false)); s.connect(f).connect(g); f.frequency.linearRampToValueAtTime(900, t + .5); f.frequency.linearRampToValueAtTime(240, t + 1.6); g.gain.linearRampToValueAtTime(.4, t + .25); g.gain.linearRampToValueAtTime(0, t + 1.8); s.stop(t + 2); },
    step(soft) {                                            // one footfall on sand or packed earth
      if (!on) return; const t = ac.currentTime + Math.random() * .03, s = ac.createBufferSource(), f = filt('bandpass', soft ? 520 : 900, .6), g = gain(0); feet = feet || noise(1, false); s.buffer = feet; s.connect(f).connect(g);
      const v = (soft ? .05 : .075) * (.8 + Math.random() * .4); g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(v, t + .02); g.gain.exponentialRampToValueAtTime(v * .3, t + .09); g.gain.linearRampToValueAtTime(v * .55, t + .13); g.gain.exponentialRampToValueAtTime(.0006, t + .3); s.start(t, Math.random() * .5, .34);
    },
    replay() { (played.length ? played.slice(-9) : [0, 3, 4, 7]).forEach((n, i) => note(n, .36, .5 + i * .46)); }
  };
})();
