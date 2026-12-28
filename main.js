// Loading and playback. The song is decoded here, on this device, and never leaves it.
import WebAudioPlayer from './vendor/wavesurfer/webaudio.js';
import { createViews } from './views.js';

const SAMPLE_RATE = 44100;

const $ = (id) => document.getElementById(id);
let song = null; // { context, player, url, views, worker }

function showError(message) {
  $('error').textContent = message;
  $('error').hidden = !message;
}

function show(screen) {
  $('intake').hidden = screen !== 'intake';
  $('film').hidden = screen !== 'film';
}

function closeSong() {
  if (!song) return;
  const closing = song;
  song = null;
  closing.worker?.terminate();
  closing.views?.destroy();
  closing.player.destroy();
  closing.context.close().catch(() => {});
  URL.revokeObjectURL(closing.url);
}

function mixToMono(channels) {
  if (channels.length === 1) return channels[0].slice();
  const mono = new Float32Array(channels[0].length);
  for (const channel of channels) {
    for (let i = 0; i < mono.length; i++) mono[i] += channel[i] / channels.length;
  }
  return mono;
}

const clock = (seconds) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, '0')}`;

/** Tempo is often heard at half or double speed, so offer the other reading when the figure is extreme. */
function otherTempo(bpm) {
  if (bpm >= 140) return `or ${Math.round(bpm / 2)}, felt at half speed`;
  if (bpm < 70) return `or ${Math.round(bpm * 2)}, felt at double speed`;
  return '';
}

/** Matching neighbours share the same notes, and are the usual way for an estimate to be wrong. */
function relativeKey(key, scale) {
  const names = ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'];
  const semitone = { C: 0, 'C#': 1, Db: 1, D: 2, 'D#': 3, Eb: 3, E: 4, F: 5, 'F#': 6, Gb: 6, G: 7, 'G#': 8, Ab: 8, A: 9, 'A#': 10, Bb: 10, B: 11 }[key];
  return scale === 'major'
    ? { name: `${names[semitone]} major`, relative: `${names[(semitone + 9) % 12]} minor` }
    : { name: `${names[semitone]} minor`, relative: `${names[(semitone + 3) % 12]} major` };
}

const onAnswer = {
  progress({ step, done }) {
    $('scan-step').textContent = step;
    $('scan-progress').value = done;
  },
  tempo({ bpm, confidence }) {
    const heard = bpm > 0 && confidence > 0.3;
    $('tempo').textContent = heard ? `${Math.round(bpm)} BPM` : 'No steady beat';
    $('tempo-note').textContent = heard ? otherTempo(bpm) : '';
  },
  key({ key, scale }) {
    const { name, relative } = relativeKey(key, scale);
    $('key').textContent = name;
    $('key-note').textContent = `same notes as ${relative}`;
  },
  chords({ chords }) {
    song.views.setChords(chords);
  },
  done() {
    $('scan').hidden = true;
  },
  error({ message }) {
    console.error('Analysis failed:', message);
    $('scan-step').textContent = 'The analysis stopped before it finished. You can still play the song.';
    $('scan-progress').hidden = true;
  },
};

/** Hand a copy of the song to the worker and show each answer as it arrives. */
function analyse(opened, samples) {
  for (const id of ['tempo', 'key', 'chord-now']) $(id).textContent = '…';
  for (const id of ['tempo-note', 'key-note']) $(id).textContent = '';
  $('scan').hidden = false;
  $('scan-progress').hidden = false;
  onAnswer.progress({ step: 'Warming up', done: 0 });

  const worker = new Worker('./analysis-worker.js', { type: 'module' });
  opened.worker = worker;
  worker.onmessage = ({ data }) => {
    onAnswer[data.type](data);
    if (data.type === 'done' || data.type === 'error') worker.terminate();
  };
  worker.onerror = (event) => onAnswer.error({ message: event.message });
  const copy = samples.slice();
  worker.postMessage({ samples: copy }, [copy.buffer]);
}

/** Decode a file into a player that behaves like an <audio> element. */
function decode(file) {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const player = new WebAudioPlayer(context);
  const url = URL.createObjectURL(file);
  const opened = { context, player, url, views: null, worker: null };
  const ready = new Promise((resolve, reject) => {
    player.addEventListener('canplay', resolve, { once: true });
    player.addEventListener('error', reject, { once: true });
  });
  player.src = url;
  return { opened, ready };
}

async function openSong(file) {
  closeSong();
  showError('');
  const { opened, ready } = decode(file);
  song = opened;
  try {
    await ready;
  } catch {
    if (song !== opened) return;
    closeSong();
    show('intake');
    showError(`${file.name} could not be read as audio. Try an MP3, WAV, M4A, FLAC or OGG file.`);
    return;
  }
  if (song !== opened) return; // another song was opened meanwhile

  const { player } = opened;
  const samples = mixToMono(player.getChannelData());
  $('song-name').textContent = file.name.replace(/\.[^.]+$/, '');
  show('film');
  opened.views = createViews({ player, samples, duration: player.duration, onTime: showTime });
  const showState = () => { $('play').textContent = player.paused ? 'Play' : 'Pause'; };
  player.addEventListener('play', showState);
  player.addEventListener('pause', showState);
  showState();
  showTime(0);
  analyse(opened, samples);
}

function showTime(time) {
  if (song) $('time').textContent = `${clock(time)} / ${clock(song.player.duration)}`;
}

function togglePlay() {
  if (!song?.views) return;
  if (song.player.paused) song.player.play();
  else song.player.pause();
}

$('choose').addEventListener('click', () => $('file').click());
$('file').addEventListener('change', (event) => {
  const [file] = event.target.files;
  event.target.value = ''; // so the same file can be picked twice
  if (file) openSong(file);
});
$('play').addEventListener('click', togglePlay);

addEventListener('dragover', (event) => {
  event.preventDefault();
  document.body.classList.add('dragging');
});
addEventListener('dragleave', (event) => {
  if (!event.relatedTarget) document.body.classList.remove('dragging');
});
addEventListener('drop', (event) => {
  event.preventDefault();
  document.body.classList.remove('dragging');
  const [file] = event.dataTransfer.files;
  if (file) openSong(file);
});
