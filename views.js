// Everything drawn against time: the waveform, the spectrogram and the playhead.
import WaveSurfer from './vendor/wavesurfer/wavesurfer.esm.js';
import Spectrogram from './vendor/wavesurfer/spectrogram.esm.js';

const SPECTROGRAM = { height: 230, low: 60, high: 10000 }; // height in px, range in Hz

const $ = (id) => document.getElementById(id);

/** Black film to bone white, by way of a cold blue-green: 256 [r, g, b, a] steps from 0 to 1. */
function filmColours() {
  const stops = [
    [0, [7, 12, 15]],
    [0.3, [14, 42, 52]],
    [0.6, [52, 116, 124]],
    [0.82, [160, 200, 190]],
    [1, [255, 252, 240]],
  ];
  return Array.from({ length: 256 }, (_, i) => {
    const at = i / 255;
    const upper = Math.max(1, stops.findIndex(([position]) => position >= at));
    const [from, a] = stops[upper - 1];
    const [to, b] = stops[upper];
    const mix = (at - from) / (to - from);
    return [...a.map((value, k) => (value + (b[k] - value) * mix) / 255), 1];
  });
}

/** Brightness for this song, in dB: quiet recordings are lifted so they show as clearly as loud ones. */
function exposure(samples) {
  const block = 4096;
  const levels = [];
  for (let start = 0; start + block <= samples.length; start += block * 8) {
    let sum = 0;
    for (let i = start; i < start + block; i++) sum += samples[i] ** 2;
    levels.push(sum / block);
  }
  levels.sort((a, b) => a - b);
  const loud = levels[Math.floor(levels.length * 0.9)] || 0;
  return Math.min(60, 4 - 10 * Math.log10(loud + 1e-7));
}

/** Frequency labels beside the spectrogram, on the same logarithmic scale it is drawn with. */
function drawFrequencyScale() {
  const { low, high } = SPECTROGRAM;
  $('frequencies').replaceChildren(...[100, 300, 1000, 3000].map((hz) => {
    const label = document.createElement('span');
    label.textContent = hz < 1000 ? `${hz} Hz` : `${hz / 1000} kHz`;
    label.style.bottom = `${(100 * Math.log(hz / low)) / Math.log(high / low)}%`;
    return label;
  }));
}

export function createViews({ player, samples, duration, onTime }) {
  const wave = WaveSurfer.create({
    container: $('waveform'),
    media: player,
    url: player.src,
    // Handing over the decoded samples stops wavesurfer from decoding the file a second time.
    peaks: [samples],
    duration,
    height: 130,
    minPxPerSec: 80,
    waveColor: '#5f7578',
    progressColor: '#e4ebe7',
    cursorWidth: 0, // one shared playhead is drawn over every lane instead
    autoScroll: true,
    autoCenter: true,
    hideScrollbar: false,
    plugins: [
      Spectrogram.create({
        height: SPECTROGRAM.height,
        scale: 'logarithmic',
        frequencyMin: SPECTROGRAM.low,
        frequencyMax: SPECTROGRAM.high,
        fftSamples: 4096, noverlap: 3072,
        noverlap: 3072,
        // Drawn piece by piece around the playhead, so a long song neither waits nor freezes.
        rendering: 'windowed',
        gainDB: exposure(samples),
        rangeDB: 62,
        preEmphasis: 2,
        colorMap: filmColours(),
        useWebWorker: true,
        workerTimeout: 0,
        fallbackToMainThread: false,
      }),
    ],
  });
  drawFrequencyScale();

  function draw() {
    const x = (wave.getCurrentTime() / duration) * wave.getWrapper().offsetWidth - wave.getScroll();
    $('playhead').style.transform = `translateX(${x}px)`;
    onTime(wave.getCurrentTime());
  }
  for (const event of ['timeupdate', 'seeking', 'scroll', 'redraw', 'ready']) wave.on(event, draw);

  return {
    destroy() {
      wave.destroy();
    },
  };
}
