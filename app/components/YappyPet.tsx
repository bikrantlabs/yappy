"use client";

/**
 * YappyPet: a chubby little talking pup for React / Next.js (App Router ready).
 *
 * - Zero dependencies: pure SVG + requestAnimationFrame, animates through refs (no re-renders)
 * - Talks from real audio (AnalyserNode), a manual `level`, or a fake-talk `speaking` flag
 * - Alive when idle: breathing, blinking, wandering eyes, ear twitches, tail wag, eyes follow the pointer
 * - Pet behaviour: hover = ears perk + faster wag, click/tap = boop (squash, happy eyes, pant, tail frenzy)
 * - Spring physics on ears and collar tag, so they lag and jiggle as the head moves
 * - Respects prefers-reduced-motion
 */

import { useCallback, useEffect, useId, useRef, useState } from "react";
import type { CSSProperties } from "react";

/* ───────────────────────────── helpers ───────────────────────────── */

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate); // frame-rate independent smoothing
const noise = (t: number, s: number) =>
  Math.sin(t * 1.3 + s) * 0.5 + Math.sin(t * 0.71 + s * 2.3) * 0.3 + Math.sin(t * 0.37 + s * 4.1) * 0.2;

/* ───────────────────────────── palettes ───────────────────────────── */

const PALETTES = {
  peach: { light: "#ffe6cf", mid: "#ffc896", edge: "#f2a06a", ear: "#e58f5c", muzzle: "#fff4e8", patch: "#c9753f", collar: "#3fb8c4" },
  mint: { light: "#e5fff3", mid: "#a8efcf", edge: "#67d4a6", ear: "#4fbf91", muzzle: "#f4fff9", patch: "#3aa57a", collar: "#ff7a8a" },
  grape: { light: "#f0e6ff", mid: "#cdb2ff", edge: "#9c7be8", ear: "#8765d6", muzzle: "#faf5ff", patch: "#6a4cc0", collar: "#ffb347" },
  cocoa: { light: "#f6e1cf", mid: "#d2a07a", edge: "#a8703f", ear: "#7b4a27", muzzle: "#fbeee0", patch: "#5d3419", collar: "#ff6b6b" },
  cloud: { light: "#ffffff", mid: "#e9eef7", edge: "#c9d4e8", ear: "#b4c3dc", muzzle: "#ffffff", patch: "#9fb2d4", collar: "#ff8fb1" },
} as const;

export type YappyPalette = keyof typeof PALETTES;

/* ───────────────────────────── component ───────────────────────────── */

export interface YappyPetProps {
  /** Real audio: route your playback through an AnalyserNode and pass it here (best option). */
  analyser?: AnalyserNode | null;
  /** Manual mouth level 0..1 (ignored if `analyser` is set). */
  level?: number;
  /** Fake-talk animation for when you have no audio data. */
  speaking?: boolean;
  /** "Hmm…" pose with thought bubble: head tilt, eyes up, one ear perked. Use while the TTS request loads. */
  thinking?: boolean;
  /** Stay happy: ^_^ eyes, blush, panting smile, fast wag. (Clicking also triggers a short burst.) */
  happy?: boolean;
  palette?: YappyPalette;
  /** Width in px; height scales automatically. */
  size?: number;
  /** Eyes follow the mouse. Default true. */
  followPointer?: boolean;
  /** Multiplies mouth opening. Default 1. */
  mouthScale?: number;
  /** Fired when the pet is clicked / tapped. */
  onPoke?: () => void;
  className?: string;
  style?: CSSProperties;
}

export function YappyPet({
  analyser = null,
  level,
  speaking = false,
  thinking = false,
  happy = false,
  palette = "peach",
  size = 240,
  followPointer = true,
  mouthScale = 1,
  onPoke,
  className,
  style,
}: YappyPetProps) {
  const uid = useId().replace(/[^a-zA-Z0-9]/g, "");
  const root = useRef<SVGSVGElement>(null);
  const els = useRef<Record<string, SVGElement | null>>({});
  const r = (k: string) => (el: SVGElement | null) => {
    // These callbacks run during React's commit phase to bind SVG nodes for the animation loop.
    // eslint-disable-next-line react-hooks/refs
    els.current[k] = el;
  };
  const pokeRef = useRef(false);
  const hoverRef = useRef(false);

  const live = useRef({ analyser, level, speaking, thinking, happy, followPointer, mouthScale });
  useEffect(() => {
    live.current = { analyser, level, speaking, thinking, happy, followPointer, mouthScale };
  }, [analyser, level, speaking, thinking, happy, followPointer, mouthScale]);

  useEffect(() => {
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduceMotion) return;

    const E = els.current;
    const set = (k: string, name: string, v: string | number) => E[k]?.setAttribute(name, String(v));
    const f = (n: number) => n.toFixed(2);
    const calm = 1;

    const s = {
      mouth: 0, prevMouth: 0, shape: 0,
      hap: 0, happyUntil: -1, think: 0,
      lookX: 0, lookY: 0, tgtX: 0, tgtY: 0, nextSacc: 0.6,
      nextBlink: 1.4, blinkT: -1, blink: 0,
      ptrX: 0, ptrY: 0, ptrAt: -99,
      sq: 0, sqv: 0,
      earL: 0, earLv: 0, earR: 0, earRv: 0, nextTwitch: 2.5,
      tag: 0, tagv: 0, prevHx: 0,
      tp: 0, tr: 3, ta: 5,
      bufFor: null as AnalyserNode | null,
      td: new Uint8Array(0),
      fq: new Uint8Array(0),
    };

    const onMove = (e: PointerEvent) => {
      const svg = root.current;
      if (!svg) return;
      const b = svg.getBoundingClientRect();
      const R = Math.max(260, Math.min(window.innerWidth, window.innerHeight) * 0.6);
      s.ptrX = clamp((e.clientX - (b.left + b.width / 2)) / R, -1, 1);
      s.ptrY = clamp((e.clientY - (b.top + b.height * 0.42)) / R, -1, 1);
      s.ptrAt = t;
    };
    window.addEventListener("pointermove", onMove, { passive: true });

    let raf = 0;
    let inViewport = false;
    let pageVisible = document.visibilityState === "visible";
    const schedule = () => {
      if (inViewport && pageVisible && raf === 0) raf = requestAnimationFrame(frame);
    };
    const cancelFrame = () => {
      cancelAnimationFrame(raf);
      raf = 0;
    };
    const observer = new IntersectionObserver(([entry]) => {
      inViewport = entry.isIntersecting;
      if (inViewport) schedule();
      else cancelFrame();
    });
    if (root.current) observer.observe(root.current);
    const onVisibilityChange = () => {
      pageVisible = document.visibilityState === "visible";
      if (pageVisible) schedule();
      else cancelFrame();
    };
    document.addEventListener("visibilitychange", onVisibilityChange);
    let last = 0;
    let t = 0;

    const frame = (now: number) => {
      raf = 0;
      if (last === 0) last = now;
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      t += dt;
      const p = live.current;

      if (pokeRef.current) {
        pokeRef.current = false;
        s.sqv += 6; // boop squash
        s.earLv += 6;
        s.earRv += 6;
        s.happyUntil = t + 1.6;
      }

      /* ── voice: loudness + vowel-ish shape ── */
      let target = 0;
      let shape = 0; // -1 narrow "oo" … +1 wide "ee"
      const a = p.analyser;
      if (a) {
        if (s.bufFor !== a) {
          s.td = new Uint8Array(a.fftSize);
          s.fq = new Uint8Array(a.frequencyBinCount);
          s.bufFor = a;
        }
        a.getByteTimeDomainData(s.td);
        let sum = 0;
        for (let i = 0; i < s.td.length; i++) {
          const v = (s.td[i] - 128) / 128;
          sum += v * v;
        }
        target = Math.pow(clamp((Math.sqrt(sum / s.td.length) - 0.015) * 5), 0.75);
        if (target > 0.05) {
          a.getByteFrequencyData(s.fq);
          const bin = a.context.sampleRate / a.fftSize;
          const band = (lo: number, hi: number) => {
            let e = 0, n = 0;
            for (let i = Math.floor(lo / bin); i <= Math.min(s.fq.length - 1, Math.floor(hi / bin)); i++) {
              e += s.fq[i];
              n++;
            }
            return n ? e / n / 255 : 0;
          };
          shape = clamp((band(2000, 6000) - band(150, 800)) * 2.5, -1, 1);
        }
      } else if (typeof p.level === "number") {
        target = clamp(p.level);
      } else if (p.speaking) {
        const syl = Math.abs(Math.sin(t * 9.5)) * (0.55 + 0.45 * Math.sin(t * 2.3 + 1));
        const gate = Math.sin(t * 1.4) > -0.55 ? 1 : 0;
        target = clamp(syl * gate * 0.9 + gate * 0.1);
        shape = Math.sin(t * 4.1) * 0.6;
      }
      s.mouth += (target - s.mouth) * ease(dt, target > s.mouth ? 28 : 11);
      s.shape = lerp(s.shape, shape, ease(dt, 10));
      const lv = s.mouth;
      const dl = Math.max(0, s.mouth - s.prevMouth); // how fast the mouth just opened
      s.prevMouth = s.mouth;
      const talking = lv > 0.06 || p.speaking;

      s.hap += ((p.happy || t < s.happyUntil ? 1 : 0) - s.hap) * ease(dt, 10);
      s.think += ((p.thinking ? 1 : 0) - s.think) * ease(dt, 8);
      const hover = hoverRef.current ? 1 : 0;

      /* ── blink ── */
      if (s.blinkT < 0 && t >= s.nextBlink) s.blinkT = 0;
      if (s.blinkT >= 0) {
        s.blinkT += dt;
        const u = s.blinkT / 0.18;
        s.blink = u < 0.4 ? u / 0.4 : u < 1 ? 1 - (u - 0.4) / 0.6 : 0;
        if (u >= 1) {
          s.blinkT = -1;
          s.blink = 0;
          s.nextBlink = t + (Math.random() < 0.2 ? 0.25 : 1.8 + Math.random() * 3.4);
        }
      }

      /* ── gaze ── */
      const ptrActive = p.followPointer && t - s.ptrAt < 4;
      if (p.thinking) {
        s.tgtX = 0.7;
        s.tgtY = -0.7;
      } else if (ptrActive) {
        s.tgtX = s.ptrX;
        s.tgtY = s.ptrY;
      } else if (t >= s.nextSacc) {
        const ang = Math.random() * Math.PI * 2;
        const rad = Math.sqrt(Math.random()) * 0.8;
        const k = talking ? 0.4 : 1;
        s.tgtX = Math.cos(ang) * rad * k;
        s.tgtY = Math.sin(ang) * rad * 0.7 * k;
        s.nextSacc = t + 0.8 + Math.random() * 2.4;
      }
      s.lookX = lerp(s.lookX, s.tgtX, ease(dt, 14));
      s.lookY = lerp(s.lookY, s.tgtY, ease(dt, 14));

      /* ── head motion ── */
      const rot = (noise(t, 1) * 2 + (talking ? noise(t * 2.4, 7) * 5 * lv : 0) + s.lookX * 4 + s.think * 9) * calm;
      const hx = (noise(t, 2) * 1.5 + s.lookX * 4 + (talking ? Math.sin(t * 7.5) * lv * 1.8 : 0)) * calm;
      const hy =
        (noise(t, 3) * 1.2 + Math.sin(t * 1.7) * 0.8 - lv * 3 - s.hap * 2 * Math.abs(Math.sin(t * 9))) * calm;
      set("head", "transform", `translate(${f(hx)} ${f(hy)}) rotate(${f(rot)} 120 170)`);
      const vx = (hx - s.prevHx) / dt;
      s.prevHx = hx;

      /* ── body squash & stretch (boop + syllable bounce) ── */
      s.sqv += dl * 4;
      s.sqv += (-170 * s.sq - 10 * s.sqv) * dt;
      s.sq += s.sqv * dt;
      const breathe = Math.sin(t * 1.7) * 0.008 * calm;
      const sx = 1 + s.sq * 0.1 - breathe;
      const sy = 1 - s.sq * 0.12 + breathe;
      set("char", "transform", `translate(120 246) scale(${f(sx)} ${f(sy)}) translate(-120 -246)`);
      set("shadow", "transform", `translate(120 250) scale(${f(1 + s.sq * 0.1)} 1) translate(-120 -250)`);

      /* ── ears: springs that lag behind the head ── */
      if (t >= s.nextTwitch) {
        if (Math.random() < 0.5) s.earLv += 7;
        else s.earRv += 7;
        s.nextTwitch = t + 3 + Math.random() * 5;
      }
      const perk = Math.max(hover * 10, s.think * 12, s.hap * 8);
      const restL = 3 + perk + lv * 6;
      const restR = 3 + perk + lv * 6 - s.think * 8; // thinking: only the left ear perks (tilted look)
      s.earLv += (-170 * (s.earL - restL) - 9 * s.earLv + vx * 3) * dt;
      s.earRv += (-170 * (s.earR - restR) - 9 * s.earRv - vx * 3) * dt;
      s.earLv += dl * 7;
      s.earRv += dl * 7;
      s.earL = clamp(s.earL + s.earLv * dt, -35, 45);
      s.earR = clamp(s.earR + s.earRv * dt, -35, 45);
      set("earL", "transform", `rotate(${f(s.earL)} 70 64)`);
      set("earR", "transform", `rotate(${f(-s.earR)} 170 64)`);

      /* ── collar tag swing ── */
      s.tagv += (-90 * s.tag - 6 * s.tagv - vx * 2.5 + dl * 40) * dt;
      s.tag = clamp(s.tag + s.tagv * dt, -40, 40);
      set("tag", "transform", `rotate(${f(s.tag)} 120 192)`);

      /* ── tail ── */
      const wantRate = s.hap > 0.2 ? 14 : talking ? 9 + lv * 4 : hover ? 10 : 3;
      const wantAmp = s.hap > 0.2 ? 26 : talking ? 12 + lv * 8 : hover ? 18 : 5;
      s.tr += (wantRate - s.tr) * ease(dt, 6);
      s.ta += (wantAmp - s.ta) * ease(dt, 6);
      s.tp += dt * s.tr;
      set("tail", "transform", `rotate(${f(Math.sin(s.tp) * s.ta)} 168 212)`);

      /* ── eyes (big shiny pupils; ^_^ arcs when happy) ── */
      const lx = s.lookX * 3.2;
      const ly = s.lookY * 2.8;
      const sy2 = 1 - s.blink * 0.92;
      set("eyeL", "transform", `translate(${f(lx)} ${f(ly)}) translate(84 112) scale(1 ${f(sy2)}) translate(-84 -112)`);
      set("eyeR", "transform", `translate(${f(lx)} ${f(ly)}) translate(156 112) scale(1 ${f(sy2)}) translate(-156 -112)`);
      const arcs = clamp((s.hap - 0.3) * 3);
      set("eyes", "opacity", f(1 - arcs));
      set("arcs", "opacity", f(arcs));

      /* ── brows ── */
      const raise = -lv * 3 - s.think * 3 - s.hap * 3;
      set("browL", "transform", `translate(84 ${f(89 + raise)}) rotate(${f(-6 + noise(t, 5) * 4 - lv * 3)})`);
      set("browR", "transform", `translate(156 ${f(89 + raise - s.think * 4)}) rotate(${f(6 + noise(t, 6) * 4 + lv * 3)})`);

      /* ── cheeks ── */
      set("cheeks", "opacity", f(clamp(0.4 + lv * 0.25 + s.hap * 0.35)));

      /* ── mouth: sweet "ω" smile at rest, opens with a tongue when talking or panting ── */
      const m = Math.max(lv * p.mouthScale, s.hap * 0.3);
      const hw = 10 + m * 7 * (1 + 0.35 * s.shape);
      const oh = Math.min(1.3, m) * 24;
      const y0 = 142, x1 = 120 - hw, x2 = 120 + hw;
      const d = `M${f(x1)} ${y0} L${f(x2)} ${y0} C${f(x2 + 1)} ${f(y0 + oh * 1.3)} ${f(x1 - 1)} ${f(y0 + oh * 1.3)} ${f(x1)} ${y0}Z`;
      set("mouth", "d", d);
      set("mouthClip", "d", d);
      set("mouthOpen", "opacity", f(clamp(m * 8)));
      set("smile", "opacity", f(1 - clamp(m * 8)));
      set("tongue", "cx", f(120 + noise(t * 2, 3) * 1.5));
      set("tongue", "cy", f(y0 + oh * 0.82));
      set("tongue", "rx", f(hw * 0.62));
      set("tongue", "ry", f(Math.max(0.01, oh * 0.3)));

      /* ── thought bubble ── */
      set("think", "opacity", f(s.think));
      for (let i = 0; i < 3; i++) set(`dot${i}`, "opacity", f(s.think * (0.45 + 0.55 * Math.sin(t * 4 - i * 1.2))));

      schedule();
    };

    return () => {
      cancelFrame();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibilityChange);
      window.removeEventListener("pointermove", onMove);
    };
  }, []);

  const c = PALETTES[palette];
  const id = (n: string) => `${n}${uid}`;
  const url = (n: string) => `url(#${id(n)})`;
  const ink = "#4a2a24";
  const HEAD = "M44 118 C44 70 78 52 120 52 C162 52 196 70 196 118 C196 160 164 184 120 184 C76 184 44 160 44 118 Z";

  return (
    <svg
      ref={root}
      viewBox="0 0 240 270"
      width={size}
      height={(size * 270) / 240}
      role="img"
      aria-label="Yappy, a talking pet"
      className={className}
      style={{ overflow: "visible", cursor: "pointer", touchAction: "manipulation", ...style }}
      onPointerDown={() => {
        pokeRef.current = true;
        onPoke?.();
      }}
      onPointerEnter={() => (hoverRef.current = true)}
      onPointerLeave={() => (hoverRef.current = false)}
    >
      <defs>
        <radialGradient id={id("head")} cx="36%" cy="26%" r="85%">
          <stop offset="0" stopColor={c.light} />
          <stop offset="0.55" stopColor={c.mid} />
          <stop offset="1" stopColor={c.edge} />
        </radialGradient>
        <linearGradient id={id("body")} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={c.mid} />
          <stop offset="1" stopColor={c.edge} />
        </linearGradient>
        <clipPath id={id("headClip")}><path d={HEAD} /></clipPath>
        <clipPath id={id("mouthClipId")}><path ref={r("mouthClip")} d="M120 142Z" /></clipPath>
        <filter id={id("soft")} x="-30%" y="-30%" width="160%" height="160%"><feGaussianBlur stdDeviation="2.2" /></filter>
      </defs>

      <ellipse ref={r("shadow")} cx="120" cy="250" rx="66" ry="8" fill="#000" opacity="0.16" />

      <g ref={r("char")}>
        {/* tail */}
        <path ref={r("tail")} d="M168 212 Q206 216 204 176" fill="none" stroke={c.ear} strokeWidth="16" strokeLinecap="round" />

        {/* body */}
        <ellipse cx="120" cy="196" rx="52" ry="46" fill={url("body")} />
        <ellipse cx="120" cy="208" rx="30" ry="28" fill={c.muzzle} opacity="0.9" />
        <ellipse cx="94" cy="236" rx="17" ry="11" fill={c.mid} stroke={c.edge} strokeWidth="1.5" />
        <ellipse cx="146" cy="236" rx="17" ry="11" fill={c.mid} stroke={c.edge} strokeWidth="1.5" />
        <path d="M90 232 v8 M98 232 v8 M142 232 v8 M150 232 v8" stroke={c.edge} strokeWidth="1.6" strokeLinecap="round" />

        {/* collar + tag */}
        <path d="M76 170 Q120 194 164 170 L162 184 Q120 208 78 184 Z" fill={c.collar} />
        <g ref={r("tag")}>
          <line x1="120" y1="192" x2="120" y2="198" stroke="#e0a82e" strokeWidth="2" />
          <circle cx="120" cy="207" r="9" fill="#ffd35a" stroke="#e0a82e" strokeWidth="1.5" />
          <path d="M120 212 C113 207 114 202 118 202 C119.5 202 120 203.5 120 203.5 C120 203.5 120.5 202 122 202 C126 202 127 207 120 212Z" fill="#ff7a8a" />
        </g>

        {/* head */}
        <g ref={r("head")}>
          {/* floppy ears (behind the head) */}
          <g ref={r("earL")}>
            <path d="M70 58 C42 50 20 80 26 118 C30 142 56 142 62 118 C66 100 78 84 70 58 Z" fill={c.ear} stroke={c.edge} strokeWidth="2" />
            <path d="M58 82 C46 90 42 108 46 122" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="4" strokeLinecap="round" />
          </g>
          <g ref={r("earR")}>
            <path d="M170 58 C198 50 220 80 214 118 C210 142 184 142 178 118 C174 100 162 84 170 58 Z" fill={c.ear} stroke={c.edge} strokeWidth="2" />
            <path d="M182 82 C194 90 198 108 194 122" fill="none" stroke="#fff" strokeOpacity="0.25" strokeWidth="4" strokeLinecap="round" />
          </g>

          <path d={HEAD} fill={url("head")} />
          <g clipPath={url("headClip")}>
            {/* spot over one eye */}
            <ellipse cx="160" cy="100" rx="30" ry="34" fill={c.patch} opacity="0.5" transform="rotate(-14 160 100)" />
          </g>
          {/* hair tuft */}
          <path d="M112 56 C106 40 124 34 124 48 M122 54 C128 42 140 44 134 56" fill="none" stroke={c.patch} strokeWidth="4" strokeLinecap="round" />
          {/* muzzle */}
          <ellipse cx="120" cy="143" rx="38" ry="27" fill={c.muzzle} />

          {/* cheeks */}
          <g ref={r("cheeks")} opacity="0.4">
            <ellipse cx="62" cy="140" rx="13" ry="8" fill="#ff8fa3" />
            <ellipse cx="178" cy="140" rx="13" ry="8" fill="#ff8fa3" />
          </g>

          {/* eyes */}
          <g ref={r("eyes")}>
            {([["eyeL", 84], ["eyeR", 156]] as const).map(([k, cx]) => (
              <g key={k} ref={r(k)}>
                <ellipse cx={cx} cy="112" rx="11.5" ry="14" fill="#241518" />
                <ellipse cx={cx} cy="117" rx="6.5" ry="4.5" fill="#8a4b3a" opacity="0.7" />
                <circle cx={cx - 3.5} cy="107" r="4.4" fill="#fff" />
                <circle cx={cx + 3.5} cy="117.5" r="2" fill="#fff" opacity="0.85" />
              </g>
            ))}
          </g>
          <g ref={r("arcs")} opacity="0" fill="none" stroke="#241518" strokeWidth="4.5" strokeLinecap="round">
            <path d="M73 116 Q84 100 95 116" />
            <path d="M145 116 Q156 100 167 116" />
          </g>

          {/* brows */}
          <line ref={r("browL")} x1="-7" y1="0" x2="7" y2="0" stroke={c.patch} strokeWidth="4" strokeLinecap="round" transform="translate(84 89) rotate(-6)" />
          <line ref={r("browR")} x1="-7" y1="0" x2="7" y2="0" stroke={c.patch} strokeWidth="4" strokeLinecap="round" transform="translate(156 89) rotate(6)" />

          {/* nose */}
          <path d="M109 125 Q120 118 131 125 Q128 135 120 136 Q112 135 109 125Z" fill={ink} />
          <ellipse cx="115" cy="124.5" rx="3.4" ry="1.7" fill="#fff" opacity="0.6" />
          <line x1="120" y1="136" x2="120" y2="142" stroke={ink} strokeWidth="2.5" strokeLinecap="round" />

          {/* mouth: resting smile + open mouth with tongue */}
          <path ref={r("smile")} d="M104 143 Q112 153 120 143 Q128 153 136 143" fill="none" stroke={ink} strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" />
          <g ref={r("mouthOpen")} opacity="0">
            <path ref={r("mouth")} d="M110 142Z" fill="#5a1f2a" stroke={ink} strokeWidth="2.6" strokeLinejoin="round" />
            <g clipPath={url("mouthClipId")}>
              <ellipse ref={r("tongue")} cx="120" cy="150" rx="6" ry="3" fill="#ff7f93" />
            </g>
          </g>

          {/* glossy shine */}
          <ellipse cx="82" cy="78" rx="22" ry="10" fill="#fff" opacity="0.38" transform="rotate(-28 82 78)" filter={url("soft")} />
          <circle cx="58" cy="96" r="2.6" fill="#fff" opacity="0.55" />

          {/* thought bubble */}
          <g ref={r("think")} opacity="0">
            <circle ref={r("dot0")} cx="192" cy="58" r="3" fill="#fff" stroke="#000" strokeOpacity="0.3" />
            <circle ref={r("dot1")} cx="203" cy="44" r="4.5" fill="#fff" stroke="#000" strokeOpacity="0.3" />
            <circle ref={r("dot2")} cx="218" cy="24" r="12" fill="#fff" stroke="#000" strokeOpacity="0.3" />
            <text x="218" y="30" textAnchor="middle" fontSize="16" fontWeight="700" fill={c.patch} fontFamily="system-ui, sans-serif">?</text>
          </g>
        </g>
      </g>
    </svg>
  );
}

/* ───────────────────────── speech hook (optional) ─────────────────────────
 * Fetches audio from your TTS server, plays it, and exposes an AnalyserNode
 * you can hand straight to <YappyPet analyser={analyser} />.
 *
 *   const { speak, analyser, loading } = useSpeech({ endpoint: "http://localhost:8000/tts" });
 *
 * Call speak() from a click handler (browsers require a user gesture for audio).
 */

export interface UseSpeechOptions {
  endpoint: string;
  voice?: string;
  /** Override the request if your server wants a different body/route shape. */
  buildRequest?: (text: string) => RequestInit;
}

export function useSpeech({ endpoint, voice = "alba", buildRequest }: UseSpeechOptions) {
  const ctxRef = useRef<AudioContext | null>(null);
  const anRef = useRef<AnalyserNode | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const [analyser, setAnalyser] = useState<AnalyserNode | null>(null);
  const [speaking, setSpeaking] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const stop = useCallback(() => {
    audioRef.current?.pause();
    audioRef.current = null;
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    setSpeaking(false);
  }, []);

  const speak = useCallback(
    async (text: string) => {
      stop();
      setError(null);
      setLoading(true);
      try {
        let ctx = ctxRef.current;
        if (!ctx) {
          ctx = new AudioContext();
          const an = ctx.createAnalyser();
          an.fftSize = 1024;
          an.smoothingTimeConstant = 0.2;
          an.connect(ctx.destination);
          ctxRef.current = ctx;
          anRef.current = an;
          setAnalyser(an);
        }
        if (ctx.state === "suspended") await ctx.resume();

        const res = await fetch(
          endpoint,
          buildRequest?.(text) ?? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ text, voice }),
          },
        );
        if (!res.ok) throw new Error(`TTS request failed (${res.status})`);

        const url = URL.createObjectURL(await res.blob());
        urlRef.current = url;
        const audio = new Audio(url);
        audioRef.current = audio;
        ctx.createMediaElementSource(audio).connect(anRef.current!);
        audio.onended = () => stop();
        await audio.play();
        setSpeaking(true);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        setSpeaking(false);
      } finally {
        setLoading(false);
      }
    },
    [endpoint, voice, buildRequest, stop],
  );

  useEffect(
    () => () => {
      stop();
      ctxRef.current?.close();
    },
    [stop],
  );

  return { speak, stop, analyser, speaking, loading, error };
}

export default YappyPet;
