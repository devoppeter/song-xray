# Song X-ray

Drop in a song and watch its insides light up in time with the music.

- **Waveform:** click anywhere to jump there
- **Spectrogram:** a scrolling picture of which frequencies are playing
- **Tempo and key**
- **Chords:** the current one lights up during playback
- **Sections:** coloured blocks showing where the music changes. Parts that sound alike share a letter.

The song is analysed in the browser and never uploaded anywhere. There is no server, build step or paid service.

Tempo, key, chords and sections are estimates. Chords are matched to plain major and minor triads, so sevenths and
other extended chords show as the closest triad, and busy mixes are the hardest to read. Tempo can come out at half or
double the speed you would tap.

## Run it on your computer

Browsers block modules and workers on pages opened straight from a folder, so serve the folder instead:

    python3 -m http.server

Then open http://localhost:8000.

## Put it online

In the repository, open Settings, then Pages, and deploy the `main` branch from `/ (root)`.

## Files

| File | What it holds |
| --- | --- |
| `index.html` | Layout, styles and the drop area |
| `main.js` | Loading, playback and starting the analysis |
| `views.js` | Waveform, spectrogram, chord strip and section map |
| `analysis-worker.js` | Tempo, key, chords and sections, off the main thread |
| `demo/` | Where the demo track goes |
| `vendor/` | Unmodified copies of the libraries and fonts below |

## Licence

AGPL-3.0, see [LICENSE](LICENSE). It includes:

- [essentia.js](https://github.com/MTG/essentia.js) 0.1.3, AGPL-3.0
- [wavesurfer.js](https://github.com/katspaugh/wavesurfer.js) 8.1.7, BSD-3-Clause
- [Barlow](https://github.com/jpt/barlow) fonts, SIL Open Font License 1.1
