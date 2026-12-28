// Listens to the whole song off the main thread and reports what it hears.
// Receives { samples } (mono, 44.1 kHz) and posts back { type, ... } messages as each answer is ready.
import { EssentiaWASM } from './vendor/essentia/essentia-wasm.es.js';
import Essentia from './vendor/essentia/essentia.js-core.es.min.js';

const SAMPLE_RATE = 44100;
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
  return { bpm: rhythm.bpm, confidence: rhythm.confidence, beats };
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
    self.postMessage({ type: 'done' });
  } catch (error) {
    self.postMessage({ type: 'error', message: String(error?.message ?? error) });
  }
};
