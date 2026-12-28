// Loading and playback. The song is decoded here, on this device, and never leaves it.
import WebAudioPlayer from './vendor/wavesurfer/webaudio.js';
import { createViews } from './views.js';

const SAMPLE_RATE = 44100;

const $ = (id) => document.getElementById(id);
let song = null; // { context, player, url, views }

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

/** Decode a file into a player that behaves like an <audio> element. */
function decode(file) {
  const context = new AudioContext({ sampleRate: SAMPLE_RATE });
  const player = new WebAudioPlayer(context);
  const url = URL.createObjectURL(file);
  const opened = { context, player, url, views: null };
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
