// Listens to the whole song off the main thread and reports what it hears.
// Receives { samples } (mono, 44.1 kHz) and posts back { type, ... } messages as each answer is ready.
import { EssentiaWASM } from './vendor/essentia/essentia-wasm.es.js';
import Essentia from './vendor/essentia/essentia.js-core.es.min.js';

const SAMPLE_RATE = 44100;
const FRAME = 8192; // long enough to tell neighbouring bass notes apart
const HOP = 4096;
const PITCHES = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
const essentia = new Essentia(EssentiaWASM);

function findKey(signal) {
  const { key, scale, strength } = essentia.KeyExtractor(signal);
  return { key, scale, strength };
}

function findTempo(signal) {
  const rhythm = essentia.RhythmExtractor2013(signal, 208, 'multifeature', 40);
  const beats = rhythm.ticks.size() ? Array.from(essentia.vectorToArray(rhythm.ticks)) : [];
  rhythm.ticks.delete();
  rhythm.estimates.delete();
  rhythm.bpmIntervals.delete();
  // The average gap between beats is finer than essentia's own rounded figure.
  const gaps = beats.slice(1).map((time, i) => time - beats[i]);
  const middle = [...gaps].sort((a, b) => a - b)[Math.floor(gaps.length / 2)];
  const even = gaps.filter((gap) => Math.abs(gap - middle) < middle * 0.12);
  const bpm = even.length ? (60 * even.length) / even.reduce((sum, gap) => sum + gap, 0) : rhythm.bpm;
  return { bpm, confidence: rhythm.confidence, beats };
}

// ---------- Frame by frame: which notes sound, and with what texture ----------

/** Loud spectral peaks of one frame, plus its texture (MFCCs) and level. The caller frees nothing. */
function readFrame(samples, start) {
  const frame = essentia.arrayToVector(samples.subarray(start, start + FRAME));
  const windowed = essentia.Windowing(frame, true, FRAME, 'blackmanharris62').frame;
  const spectrum = essentia.Spectrum(windowed, FRAME).spectrum;
  const peaks = essentia.SpectralPeaks(spectrum, 1e-6, 4000, 80, 50, 'frequency', SAMPLE_RATE);
  const mel = essentia.MFCC(spectrum, 2, 11000, FRAME / 2 + 1);
  const result = {
    frequencies: toArray(peaks.frequencies),
    magnitudes: toArray(peaks.magnitudes),
    texture: toArray(mel.mfcc),
    level: 0,
  };
  let sum = 0;
  for (let i = start; i < start + FRAME; i++) sum += samples[i] ** 2;
  result.level = 10 * Math.log10(sum / FRAME + 1e-10);
  for (const vector of [frame, windowed, spectrum, peaks.frequencies, peaks.magnitudes, mel.mfcc, mel.bands]) vector.delete();
  return result;
}

// essentia's own vectorToArray throws on empty vectors, which silent frames produce.
const toArray = (vector) => (vector.size() ? essentia.vectorToArray(vector) : new Float32Array(0));

/** How far the recording sits from A = 440 Hz, as a fraction of a semitone from -0.5 to 0.5. */
function findTuning(frames) {
  let x = 0;
  let y = 0;
  for (const { frequencies, magnitudes } of frames) {
    for (let i = 0; i < frequencies.length; i++) {
      if (frequencies[i] < 200 || frequencies[i] > 2000) continue;
      const angle = 2 * Math.PI * 12 * Math.log2(frequencies[i] / 440);
      x += magnitudes[i] * Math.cos(angle);
      y += magnitudes[i] * Math.sin(angle);
    }
  }
  return Math.atan2(y, x) / (2 * Math.PI);
}

/** Strength of each of the 12 pitch classes, C first, for the peaks between two frequencies. */
function pitchClasses({ frequencies, magnitudes }, reference, low, high, harmonics) {
  if (!frequencies.length) return new Float32Array(12);
  const f = essentia.arrayToVector(frequencies);
  const m = essentia.arrayToVector(magnitudes.map(Math.sqrt)); // so one loud note does not hide the others
  const { hpcp } = essentia.HPCP(f, m, false, 500, harmonics, high, false, low, false, 'none', reference, SAMPLE_RATE, 12, 'cosine', 1);
  const fromA = toArray(hpcp);
  for (const vector of [f, m, hpcp]) vector.delete();
  return Float32Array.from({ length: 12 }, (_, pitch) => fromA[(pitch + 3) % 12]); // essentia starts at A
}

function readFrames(samples, onProgress) {
  const frames = [];
  for (let start = 0; start + FRAME <= samples.length; start += HOP) {
    frames.push(readFrame(samples, start));
    if (frames.length % 100 === 0) onProgress(start / samples.length);
  }
  const reference = 440 * 2 ** (findTuning(frames) / 12);
  for (const frame of frames) {
    frame.notes = pitchClasses(frame, reference, 100, 4000, 4);
    frame.bass = pitchClasses(frame, reference, 50, 260, 0);
    delete frame.frequencies;
    delete frame.magnitudes;
  }
  return frames;
}

// ---------- Beat by beat ----------

/** Beat times covering the whole song. Falls back to an even half-second grid when no beat was found. */
function beatGrid(beats, duration) {
  const steady = beats.length > 8;
  const step = steady ? (beats[beats.length - 1] - beats[0]) / (beats.length - 1) : 0.5;
  const grid = steady ? beats.filter((time) => time < duration) : [0];
  while (grid[0] - step > 0) grid.unshift(grid[0] - step);
  if (grid[0] > 0.05) grid.unshift(0);
  else grid[0] = 0;
  while (grid[grid.length - 1] + step < duration) grid.push(grid[grid.length - 1] + step);
  return grid;
}

function mean(vectors) {
  const total = new Float32Array(vectors[0].length);
  for (const vector of vectors) for (let i = 0; i < total.length; i++) total[i] += vector[i] / vectors.length;
  return total;
}

function normalise(vector) {
  const length = Math.hypot(...vector);
  return length > 1e-9 ? vector.map((value) => value / length) : vector;
}

function averagePerBeat(frames, grid, duration) {
  const middle = (index) => (index * HOP + FRAME / 2) / SAMPLE_RATE;
  let cursor = 0;
  return grid.map((start, i) => {
    const end = grid[i + 1] ?? duration;
    while (cursor < frames.length - 1 && middle(cursor) < start) cursor++;
    const inside = [frames[cursor]];
    for (let k = cursor + 1; k < frames.length && middle(k) < end; k++) inside.push(frames[k]);
    return {
      start,
      end,
      notes: normalise(mean(inside.map((frame) => frame.notes))),
      bass: normalise(mean(inside.map((frame) => frame.bass))),
      texture: mean(inside.map((frame) => frame.texture)),
      level: inside.reduce((sum, frame) => sum + frame.level, 0) / inside.length,
    };
  });
}

// ---------- Chords ----------

const TRIADS = PITCHES.flatMap((name, root) => [
  { name, root, notes: [root, (root + 4) % 12, (root + 7) % 12] },
  { name: `${name}m`, root, notes: [root, (root + 3) % 12, (root + 7) % 12] },
]);

/** Best path through the major and minor triads: a chord must fit clearly better before it replaces the last one. */
function findChords(beats) {
  const CHANGE = 0.16;
  const quiet = Math.max(...beats.map((beat) => beat.level)) - 45;
  const fits = beats.map((beat) => {
    const centre = beat.notes.reduce((sum, value) => sum + value, 0) / 12;
    const scores = TRIADS.map(({ root, notes }) => (
      notes.reduce((sum, note) => sum + beat.notes[note] - centre, 0) / Math.sqrt(3) + 0.2 * beat.bass[root]
    ));
    scores.push(beat.level < quiet ? 2 : 0.15); // the last state means "no chord"
    return scores;
  });

  let best = fits[0];
  const steps = [];
  for (let i = 1; i < fits.length; i++) {
    const leader = best.indexOf(Math.max(...best));
    const from = best.map((score, state) => (score >= best[leader] - CHANGE ? state : leader));
    steps.push(from);
    best = fits[i].map((fit, state) => fit + Math.max(best[state], best[leader] - CHANGE));
  }
  const path = [best.indexOf(Math.max(...best))];
  for (let i = steps.length - 1; i >= 0; i--) path.unshift(steps[i][path[0]]);

  const chords = [];
  path.forEach((state, i) => {
    const name = TRIADS[state]?.name ?? null;
    const last = chords[chords.length - 1];
    if (last && last.name === name) last.end = beats[i].end;
    else chords.push({ start: beats[i].start, end: beats[i].end, name });
  });
  return chords;
}

self.onmessage = ({ data: { samples } }) => {
  try {
    const signal = essentia.arrayToVector(samples);
    self.postMessage({ type: 'progress', step: 'Finding the key', done: 0.05 });
    self.postMessage({ type: 'key', ...findKey(signal) });
    self.postMessage({ type: 'progress', step: 'Counting the beat', done: 0.15 });
    const { bpm, confidence, beats } = findTempo(signal);
    signal.delete();
    self.postMessage({ type: 'tempo', bpm, confidence, beats });

    const frames = readFrames(samples, (part) => {
      self.postMessage({ type: 'progress', step: 'Listening for chords', done: 0.5 + part * 0.45 });
    });
    const duration = samples.length / SAMPLE_RATE;
    const perBeat = averagePerBeat(frames, beatGrid(beats, duration), duration);
    const chords = findChords(perBeat);
    self.postMessage({ type: 'chords', chords });
    self.postMessage({ type: 'done' });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
