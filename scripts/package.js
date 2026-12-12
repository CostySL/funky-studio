// Builds "MrFreemans Funky Studio.exe": a normal Windows program you can double-click.
// Run it with:  npm run package
const fs = require('fs');
const path = require('path');
const mod = require('@electron/packager');
const packager = mod.packager || mod.default || mod;

const root = path.resolve(__dirname, '..');
// Only these are needed at run time. Everything else (sources, tests, your data, ffmpeg) stays out of the app.
const KEEP = new Set(['package.json', 'dist', 'dist-electron', 'build']);

let finished = false;
process.on('exit', () => {
  if (!finished) console.error('\nPackaging stopped without finishing. This usually means the Electron download was blocked or cut off (firewall, VPN, work/school network, antivirus).\nSee the "Plan B" note in the README, or send this message to me.');
});

(async () => {
  for (const f of ['dist/index.html', 'dist-electron/electron/main.js', 'build/icon.png']) {
    if (!fs.existsSync(path.join(root, f))) throw new Error(`Missing ${f}. Run "npm run build" first.`);
  }
  const options = {
    dir: root,
    name: 'MrFreemans Funky Studio',   // no apostrophe in file and folder names; the window and shortcut show the real name
    platform: 'win32',
    arch: 'x64',
    out: path.join(root, 'release'),
    overwrite: true,
    // Plan B when the download is blocked: put electron-v33.4.11-win32-x64.zip in a folder and set ELECTRON_ZIP_DIR to it.
    ...(process.env.ELECTRON_ZIP_DIR ? { electronZipDir: process.env.ELECTRON_ZIP_DIR } : {}),
    extraResource: [path.join(root, 'kokoro-runtime')],      // the voice engine, outside the app archive so it can run
    asar: { unpackDir: 'dist/emoji' },
    prune: false,
    appCopyright: "MrFreeman's Funky Studio",
    win32metadata: { ProductName: "MrFreeman's Funky Studio", FileDescription: "MrFreeman's Funky Studio", CompanyName: 'MrFreeman' },
    ignore: file => {
      if (!file) return false;
      const top = file.replace(/\\/g, '/').replace(/^\//, '').split('/')[0];
      return top !== '' && !KEEP.has(top);
    },
  };
  // A copy of the app that is still open (or its recorder helper) keeps the release folder locked.
  if (process.platform === 'win32') {
    try { require('child_process').execSync('taskkill /F /IM "MrFreemans Funky Studio.exe"', { stdio: 'ignore' }); await new Promise(r => setTimeout(r, 1500)); } catch { /* it was not running */ }
  }
  const busy = e => /EBUSY|EPERM|ENOTEMPTY/.test(String(e && (e.code || e.message)));
  const pack = async opts => {
    try { return await packager(opts); } catch (e) {
      if (!busy(e)) throw e;
      console.warn('\nThe release folder is in use, trying again in a few seconds...');
      await new Promise(r => setTimeout(r, 4000));
      try { return await packager(opts); } catch (e2) {
        if (busy(e2)) throw new Error('The release folder is locked by another program. Close MrFreeman\'s Funky Studio, close any File Explorer window that is open inside the "release" folder, then run this again. If it still fails, restart the computer once.');
        throw e2;
      }
    }
  };
  let paths;
  try {
    paths = await pack({ ...options, icon: process.env.SKIP_ICON ? undefined : path.join(root, 'build', 'icon.ico') });
  } catch (e) {
    if (busy(e) || /locked by another program/.test(String(e.message))) throw e;
    // Putting the icon into the .exe needs a small download. If that fails, build without it rather than failing.
    console.warn('\nCould not add the icon (' + (e.message || e) + '). Building without it.');
    paths = await pack(options);
  }
  finished = true;
  console.log('\nBuilt:', paths.join('\n       '));
})().catch(e => { finished = true; console.error('\nPackaging failed:', e.message || e); process.exit(1); });
