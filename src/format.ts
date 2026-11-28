// Turns parameter values into the text shown under knobs.

import type { ParamInfo } from './engine/types.ts';

const trim = (s: string): string => (s.includes('.') ? s.replace(/\.?0+$/, '') : s);

/**
 * @param p      parameter description from the engine
 * @param plain  value in real units
 * @param label  translator for option names
 */
export function formatValue(p: ParamInfo, plain: number, label: (key: string) => string = (k) => k): string {
  switch (p.curve) {
    case 'bool':
      return plain >= 0.5 ? 'ON' : 'OFF';
    case 'enum':
      return label(p.options[Math.round(plain)] ?? '');
    default:
  }
  const v = plain;
  switch (p.unit) {
    case '%':
      return `${Math.round(v * 100)}%`;
    case 'Hz':
      if (v >= 1000) return `${trim((v / 1000).toFixed(v >= 10000 ? 1 : 2))} kHz`;
      return `${trim(v.toFixed(v < 10 ? 2 : v < 100 ? 1 : 0))} Hz`;
    case 's':
      if (v < 0.0005) return '0 ms';
      if (v < 1) return `${trim((v * 1000).toFixed(v < 0.01 ? 1 : 0))} ms`;
      return `${trim(v.toFixed(2))} s`;
    case 'ms':
      return `${trim(v.toFixed(v < 10 ? 1 : 0))} ms`;
    case 'dB':
      return `${v > 0 ? '+' : ''}${trim(v.toFixed(1))} dB`;
    case 'st':
      return `${v > 0 ? '+' : ''}${p.curve === 'int' ? Math.round(v) : trim(v.toFixed(1))} st`;
    case 'ct':
      return `${v > 0 ? '+' : ''}${Math.round(v)} ct`;
    case 'oct':
      return `${v > 0 ? '+' : ''}${Math.round(v)}`;
    case 'pan': {
      const n = Math.round(v * 100);
      return n === 0 ? 'C' : n < 0 ? `L${-n}` : `R${n}`;
    }
    case 'ab': {
      // Balance between the two lanes of the fork: which way the slider
      // leans, since the lanes have different names in each mode.
      const n = Math.round((v - 0.5) * 200);
      return n === 0 ? '0' : n < 0 ? `← ${-n}` : `${n} →`;
    }
    case 'curve':
      return `${v > 0 ? '+' : ''}${Math.round(v * 100)}`;
    case 'x':
      return `${trim(v.toFixed(1))}:1`;
    case 'bpm':
      return `${Math.round(v)}`;
    case 'note':
      return noteName(Math.round(v));
    default:
      return p.curve === 'int' ? String(Math.round(v)) : trim(v.toFixed(2));
  }
}

const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const NOTE_SEMITONES: Record<string, number> = { c: 0, d: 2, e: 4, f: 5, g: 7, a: 9, b: 11 };

export function noteName(note: number): string {
  return `${NOTE_NAMES[((note % 12) + 12) % 12]}${Math.floor(note / 12) - 1}`;
}

/** Normalises full-width ASCII digits/letters and common symbols from IME input. */
function normaliseInput(raw: string): string {
  return raw
    .trim()
    .replace(/[！-～]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
    .replace(/[−ー―]/g, '-')
    .replace(/,/g, '.')
    .replace(/♯/g, '#')
    .replace(/♭/g, 'b');
}

/**
 * Parses user-typed text into a plain engine value, matching the units shown
 * by `formatValue`. Returns `null` when the input cannot be understood.
 *
 * @param p            parameter description from the engine
 * @param raw          text typed by the user (e.g. "450 ms", "1.8k", "L50", "C4")
 * @param currentPlain current value in plain units (used to infer ms vs s when omitted)
 */
export function parseValue(p: ParamInfo, raw: string, currentPlain: number): number | null {
  if (p.curve === 'bool' || p.curve === 'enum') return null;
  const s = normaliseInput(raw);
  if (!s) return null;
  const clamp = (v: number) => {
    const rounded = p.curve === 'int' ? Math.round(v) : v;
    return Math.min(p.max, Math.max(p.min, rounded));
  };

  if (p.unit === 'note') {
    const m = /^([a-g])([#b]?)\s*(-?\d+)$/i.exec(s);
    if (m) {
      const semi = NOTE_SEMITONES[m[1].toLowerCase()] + (m[2] === '#' ? 1 : m[2] === 'b' ? -1 : 0);
      return clamp((Number(m[3]) + 1) * 12 + semi);
    }
  }

  if (p.unit === 'pan') {
    if (/^(c|center|centre)$/i.test(s)) return clamp(0);
    const lr = /^([lr])\s*([+-]?\d+(?:\.\d+)?)\s*%?$/i.exec(s);
    if (lr) {
      const dir = lr[1].toLowerCase() === 'l' ? -1 : 1;
      return clamp((dir * Number(lr[2])) / 100);
    }
    const bare = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*%?$/.exec(s);
    return bare ? clamp(Number(bare[1]) / 100) : null;
  }

  if (p.unit === 'ab') {
    const left = /^(?:←|a)\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*%?$/i.exec(s);
    if (left) return clamp(0.5 - Math.abs(Number(left[1])) / 200);
    const right = /^(?:b\s*([+-]?(?:\d+\.?\d*|\.\d+))\s*%?|([+-]?(?:\d+\.?\d*|\.\d+))\s*%?\s*→)$/i.exec(s);
    if (right) return clamp(0.5 + Math.abs(Number(right[1] ?? right[2])) / 200);
    const bare = /^([+-]?(?:\d+\.?\d*|\.\d+))\s*%?$/.exec(s);
    return bare ? clamp(0.5 + Number(bare[1]) / 200) : null;
  }

  if (p.unit === 'x') {
    const m = /^([+-]?(?:\d+\.?\d*|\.\d+))(?:\s*:\s*1)?$/.exec(s);
    return m ? clamp(Number(m[1])) : null;
  }

  const m = /^([+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z%]*)$/i.exec(s);
  if (!m) return null;
  const num = Number(m[1]);
  if (!Number.isFinite(num)) return null;
  const suffix = m[2].toLowerCase();

  switch (p.unit) {
    case '%':
    case 'curve':
      return suffix === '' || suffix === '%' ? clamp(num / 100) : null;
    case 'Hz':
      if (suffix === 'k' || suffix === 'khz') return clamp(num * 1000);
      if (suffix === 'hz') return clamp(num);
      if (suffix === '') {
        // On positive frequency ranges (e.g. 20 Hz .. 20 kHz), a tiny bare number
        // below the minimum Hz (like "1.8") is naturally meant as kHz.
        if (p.min > 0 && num > 0 && num < p.min && num * 1000 <= p.max) return clamp(num * 1000);
        return clamp(num);
      }
      return null;
    case 's':
      if (suffix === 'ms') return clamp(num / 1000);
      if (suffix === 's' || suffix === 'sec') return clamp(num);
      if (suffix === '') {
        // Without a unit, follow the currently displayed unit (ms when < 1 s),
        // or treat numbers above the second range (e.g. "450") as ms.
        return clamp(currentPlain < 1 || num > p.max ? num / 1000 : num);
      }
      return null;
    case 'ms':
      if (suffix === 's' || suffix === 'sec') return clamp(num * 1000);
      if (suffix === '' || suffix === 'ms') return clamp(num);
      return null;
    case 'dB':
      return suffix === '' || suffix === 'db' ? clamp(num) : null;
    case 'st':
      return suffix === '' || suffix === 'st' ? clamp(num) : null;
    case 'ct':
      return suffix === '' || suffix === 'ct' ? clamp(num) : null;
    case 'oct':
      return suffix === '' || suffix === 'oct' ? clamp(num) : null;
    case 'bpm':
      return suffix === '' || suffix === 'bpm' ? clamp(num) : null;
    default:
      return suffix === '' ? clamp(num) : null;
  }
}
