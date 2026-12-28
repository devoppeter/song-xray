// Everything drawn against time: the waveform and the playhead.
import WaveSurfer from './vendor/wavesurfer/wavesurfer.esm.js';

const $ = (id) => document.getElementById(id);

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
  });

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
