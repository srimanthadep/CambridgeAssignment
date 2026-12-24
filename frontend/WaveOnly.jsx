import React, { useEffect, useRef } from "react";

const graphs = new WeakMap();
let context;

// Call from a user gesture. Reuse the source when tracks change or React remounts.
export async function playWithWave(audio) {
  const AC = window.AudioContext || window.webkitAudioContext;
  const url = new URL(audio.currentSrc || audio.src, document.baseURI);
  const safe = url.origin === location.origin || audio.crossOrigin ||
    ["blob:", "data:"].includes(url.protocol);
  if (AC && safe) {
    try {
      context ??= new AC();
      if (context.state !== "running") await context.resume();
      if (!graphs.has(audio) && context.state === "running") {
        const analyser = context.createAnalyser();
        analyser.fftSize = 2048;
        const source = context.createMediaElementSource(audio);
        source.connect(context.destination);
        source.connect(analyser);
        graphs.set(audio, analyser);
      }
    } catch (e) {
      console.warn("Audio analysis unavailable", e);
    }
  }
  return audio.play();
}

function clock(s) {
  return Math.floor(s / 60) + ":" + String(Math.floor(s % 60)).padStart(2, "0");
}

export default function WaveOnly({ audioRef, analyser, color = "#fff",
  track = "rgba(255,255,255,.66)", wavelength = 70, thickness = 6,
  sensitivity = 1, label = "Playback position" }) {
  const canvas = useRef(null);
  const slider = useRef(null);
  useEffect(() => {
    const audio = audioRef.current, el = canvas.current, input = slider.current;
    if (!audio) return;
    const ctx = el.getContext("2d");
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    let preview = audio.paused && !audio.played?.length;
    let phase = 0, level = 0, last = 0, frame, samples;
    function draw(now) {
      const w = el.clientWidth, h = el.clientHeight, dpr = window.devicePixelRatio || 1;
      const duration = Number.isFinite(audio.duration) ? audio.duration : 0;
      const time = Math.min(duration, audio.currentTime || 0);
      input.disabled = !duration;
      input.max = String(duration || 1);
      input.value = String(time);
      const desc = clock(time) + " of " + clock(duration);
      if (input.getAttribute("aria-valuetext") !== desc)
        input.setAttribute("aria-valuetext", desc);
      const dt = Math.min(.08, (now - last) / 1000);
      last = now;
      const active = !audio.paused && !audio.ended && audio.readyState >= 3;
      if (!audio.paused || audio.ended) preview = false;
      const meter = analyser || graphs.get(audio);
      let target = 0;
      if (active && meter && !reduce.matches) {
        if (samples?.length !== meter.fftSize) samples = new Float32Array(meter.fftSize);
        meter.getFloatTimeDomainData(samples);
        let power = 0;
        for (const v of samples) power += v * v;
        const rms = Math.sqrt(power / samples.length);
        target = Math.tanh(Math.max(0, rms - .002) * 5 * sensitivity);
      }
      level += (target - level) * (1 - Math.exp(-dt / (target > level ? .035 : .16)));
      if (reduce.matches || level < .001) level = 0;
      if (active) phase += dt * (2 + 6 * level);
      if (w && h) {
        if (el.width !== Math.round(w*dpr) || el.height !== Math.round(h*dpr)) {
          el.width = Math.round(w*dpr);
          el.height = Math.round(h*dpr);
        }
        ctx.setTransform(dpr,0,0,dpr,0,0);
        ctx.clearRect(0,0,w,h);
        const mid = h/2, stroke = Math.min(8, Math.max(1, thickness));
        const x = 8 + Math.max(0,w-16) * (duration ? time/duration : 0);
        ctx.lineWidth = stroke;
        ctx.lineCap = "round";
        ctx.strokeStyle = track;
        if (x + stroke*2 < w-8) {
          ctx.beginPath();
          ctx.moveTo(x + stroke*2, mid);
          ctx.lineTo(w-8, mid);
          ctx.stroke();
        }
        ctx.strokeStyle = color;
        ctx.beginPath();
        ctx.moveTo(8,mid);
        for (let i=9; i<x; i++) {
          const fade = Math.min(1,(x-i)/12,(i-8)/12);
          const a = Math.min(11,stroke*1.65) * (preview && !reduce.matches ? .72 : level) * fade;
          ctx.lineTo(i,mid - a*Math.sin((i-8)*2*Math.PI/Math.max(16,wavelength)-phase));
        }
        ctx.lineTo(x,mid);
        ctx.stroke();
        ctx.beginPath();
        ctx.moveTo(x,mid-16);
        ctx.lineTo(x,mid+16);
        ctx.stroke();
      }
      frame = (active || level) ? requestAnimationFrame(draw) : 0;
    }
    function wake() { if (!frame) frame = requestAnimationFrame(draw); }
    const events = ["loadedmetadata","durationchange","playing","pause","timeupdate",
      "seeking","seeked","ended","emptied","waiting"];
    events.forEach(name => audio.addEventListener(name,wake));
    const resize = new ResizeObserver(wake);
    resize.observe(el);
    wake();
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      events.forEach(name => audio.removeEventListener(name,wake));
    };
  }, [audioRef, analyser, color, track, wavelength, thickness, sensitivity]);

  return <div style={{position:"relative",width:"100%",height:48}}>
    <canvas aria-hidden="true" ref={canvas} style={{width:"100%",height:"100%",display:"block"}}/>
    <input ref={slider} type="range" min="0" step="any" defaultValue="0"
      aria-label={label} dir="ltr"
      onInput={e => { audioRef.current.currentTime = e.currentTarget.valueAsNumber; }}
      onKeyDown={e => {
        const a = audioRef.current;
        const next = {ArrowLeft:a.currentTime-5,ArrowRight:a.currentTime+5,
          ArrowUp:a.currentTime+5,ArrowDown:a.currentTime-5,Home:0,End:a.duration}[e.key];
        if (Number.isFinite(next)) {
          e.preventDefault();
          a.currentTime = Math.max(0,Math.min(a.duration,next));
        }
      }}
      onFocus={e => { if (e.target.matches(":focus-visible")) e.target.parentNode.style.outline = "2px solid "+color; }}
      onBlur={e => { e.target.parentNode.style.outline = ""; }}
      style={{position:"absolute",inset:0,width:"100%",height:"100%",margin:0,opacity:0,cursor:"pointer"}}/>
  </div>;
}
