import pkg from '../../package.json';

const FEATURES = [
  ['Cut and arrange', 'Split, join, merge, copy, paste and repeat clips on a multi-track timeline, and remove a file from your Media list with the − button.'],
  ['Made for short video', 'TikTok, Shorts, Reels, YouTube and square or 4:5 presets, with safe zones and a blurred or cropped fit.'],
  ['Captions and voices', 'Plain and TikTok-style captions, automatic captions from speech, six natural offline voices, and an option to speak captions without showing them on the video.'],
  ['Pictures to video', 'Turn pictures and music into a slideshow, timed equally across the sound.'],
  ['Transitions and looks', '41 transition styles, speed and slow motion, colour looks and zoom and pan motion.'],
  ['Animations', 'Animated emojis and your own GIFs on top of the video: size, position, speed, see-through, loop or play once, and a picture-quality boost.'],
  ['Remove', 'Hide a caption, logo or watermark that is burned into a clip: draw a box, fill, blur or cover it, check one frame, and optionally add your own caption in its place.'],
  ['Sound', 'Add music, fade, loop, set volume and let the music duck under speech.'],
  ['Screen recording', 'Record the whole screen, one window or a drawn area (one or several monitors) to MP4: 30 to 360 fps, 720p to 4K, with a size estimate and a recommendation for your screen. Computer sound, microphone, both or none. Start, pause and stop with your own shortcut keys, a 3-2-1 countdown and a red dot that is not in the video. Saved to the recordings folder.'],
  ['Make it yours', '20 colour themes, from White and Dark to Blue, Red, Nord and Dracula.'],
  ['Extras', 'Watermarks and fast exports that use your graphics card.'],
];

const NEW = [
  ['0.11', 'Recording page: screen, window or area recording with sound, shortcut keys, size estimates and a 5-second test. Remove tab: a live preview of the boxes and better watermark removal.'],
  ['0.10', 'Animations tab with GIFs (loop, play once, size, speed, quality). Tabs are now in alphabetical order.'],
  ['0.9', 'Remove tab: hide or replace burned-in captions, logos and watermarks.'],
  ['0.8', 'Icon rail for the tabs, 20 themes, this About page, the new name, hidden captions and the − button for media.'],
  ['0.7', 'Pictures tab for slideshows, and 41 transitions.'],
];

const CREDITS = [
  ['FFmpeg', 'video and audio engine'],
  ['Kokoro', 'the offline voices'],
  ['whisper.cpp', 'automatic captions'],
  ['Electron and React', 'the app itself'],
];

export default function AboutView() {
  return (
    <div className="page about">
      <div className="about-hero">
        <span className="brand-mark big" aria-hidden>F</span>
        <div>
          <h1>MrFreeman's Funky Studio</h1>
          <p className="muted">Version {pkg.version}</p>
        </div>
      </div>
      <p className="lead">A free video editor that runs on your own computer, made for quickly putting together videos for TikTok, YouTube and more. Your files never leave your machine, and the voices and editing work without a subscription.</p>
      <section>
        <h2>What it does</h2>
        <ul className="about-list">
          {FEATURES.map(([t, d]) => <li key={t}><b>{t}</b><span className="muted">{d}</span></li>)}
        </ul>
      </section>
      <section>
        <h2>What's new</h2>
        <ul className="about-list">
          {NEW.map(([v, d]) => <li key={v}><b>Version {v}</b><span className="muted">{d}</span></li>)}
        </ul>
      </section>
      <section>
        <h2>Built with</h2>
        <p className="muted">{CREDITS.map(([n, d]) => `${n} (${d})`).join(' · ')}. Thanks to the people behind these free tools.</p>
      </section>
      <section>
        <h2>Your data</h2>
        <p className="muted">Projects, sounds, exports, recordings and cache live in the app's own folders, which you can change in Settings. Nothing is uploaded; the only downloads are the tools and voice models you choose to install.</p>
      </section>
    </div>
  );
}
