// Builds ONE offline installer: "MrFreemans-Funky-Studio-Setup-<version>.exe".
// It packs the program plus everything its features need (ffmpeg, the voices, the caption engine and its model),
// so on another computer you only double-click it. Run it with make-installer.bat on the computer where the app already works.
const fs = require('fs');
const os = require('os');
const path = require('path');
const https = require('https');
const { spawnSync } = require('child_process');

const root = path.resolve(__dirname, '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const NAME = 'MrFreemans Funky Studio';
const appDir = process.env.INSTALLER_APPDIR || path.join(root, 'release', `${NAME}-win32-x64`);
const vendor = process.env.INSTALLER_VENDOR || path.join(root, 'vendor');
const outDir = path.join(root, 'installer-out');
const work = path.join(root, 'installer');
const MAX_BYTES = 1.9 * 1024 ** 3;       // the installer format cannot go past 2 GB

const say = m => console.log(m);
const die = m => { console.error('\n' + m + '\n'); process.exit(1); };
const gb = n => (n / 1024 ** 3).toFixed(2) + ' GB';

function walk(dir, fn) {
  if (!fs.existsSync(dir)) return;
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, fn); else fn(p, fs.statSync(p).size);
  }
}
const sizeOf = dir => { let n = 0; walk(dir, (_, s) => { n += s; }); return n; };
const find = (dir, test) => { let hit = null; walk(dir, (p, s) => { if (!hit && test(path.basename(p).toLowerCase(), s)) hit = p; }); return hit; };

function download(url, dest, redirects = 0) {
  return new Promise((resolve, reject) => {
    https.get(url, { headers: { 'user-agent': 'funky-studio-installer' } }, res => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        if (redirects > 6) return reject(new Error('too many redirects'));
        return resolve(download(new URL(res.headers.location, url).toString(), dest, redirects + 1));
      }
      if (res.statusCode !== 200) { res.resume(); return reject(new Error('HTTP ' + res.statusCode)); }
      const f = fs.createWriteStream(dest + '.part');
      res.pipe(f);
      f.on('finish', () => f.close(() => { fs.renameSync(dest + '.part', dest); resolve(); }));
      f.on('error', reject);
    }).on('error', reject);
  });
}

function findMakensis() {
  const candidates = [process.env.MAKENSIS, 'C:\\Program Files (x86)\\NSIS\\makensis.exe', 'C:\\Program Files\\NSIS\\makensis.exe'].filter(Boolean);
  for (const c of candidates) if (fs.existsSync(c)) return c;
  const w = spawnSync(process.platform === 'win32' ? 'where' : 'which', ['makensis'], { encoding: 'utf8' });
  if (w.status === 0) return w.stdout.split(/\r?\n/)[0].trim();
  return null;
}

(async () => {
  say(`\nBuilding the installer for ${pkg.version}\n`);

  // 1. the program itself, built fresh so it matches the source
  if (!process.env.SKIP_PACKAGE) {
    say('Step 1 of 4: building the program (a few minutes)...');
    const r = spawnSync('npm', ['run', 'package'], { cwd: root, stdio: 'inherit', shell: process.platform === 'win32' });
    if (r.status !== 0) die('Building the program failed. Fix that first (see the messages above).');
  }
  if (!fs.existsSync(path.join(appDir, `${NAME}.exe`))) die(`The built program was not found in:\n${appDir}`);

  // 2. everything the features need must already be on this computer
  say('Step 2 of 4: checking the tools that go inside...');
  const missing = [];
  if (!fs.existsSync(path.join(vendor, 'ffmpeg', 'bin', 'ffmpeg.exe')) || !fs.existsSync(path.join(vendor, 'ffmpeg', 'bin', 'ffprobe.exe')))
    missing.push('ffmpeg: open the program, go to Settings and install ffmpeg.');
  if (!find(path.join(vendor, 'whisper', 'bin'), n => n === 'whisper-cli.exe'))
    missing.push('Automatic captions engine: open the program, go to Settings, turn on automatic captions and press the install button.');
  if (!find(path.join(vendor, 'whisper', 'models'), (n, s) => /^ggml-.*\.bin$/.test(n) && s > 10_000_000))
    missing.push('Automatic captions model: same place as above, download the speech model.');
  if (!find(path.join(vendor, 'kokoro', 'models'), n => n.endsWith('.onnx')))
    missing.push('The voices: open the program, go to the Voice tab and press "Download the voices".');
  if (!fs.existsSync(path.join(root, 'kokoro-runtime', 'node_modules')) && !process.env.INSTALLER_VENDOR)
    missing.push('The voice engine is missing from this folder. Run build-app.bat once.');
  // Screen recording needs the fast screen reader (ddagrab) and a graphics-card encoder inside ffmpeg.
  const ff = path.join(vendor, 'ffmpeg', 'bin', 'ffmpeg.exe');
  if (process.platform === 'win32' && fs.existsSync(ff)) {
    const f = spawnSync(ff, ['-hide_banner', '-filters'], { encoding: 'utf8' });
    const e = spawnSync(ff, ['-hide_banner', '-encoders'], { encoding: 'utf8' });
    if (f.status === 0 && !/\bddagrab\b/.test(f.stdout))
      missing.push('Screen recording: this ffmpeg has no "ddagrab" screen reader (it is too old or a cut-down build). Delete the folder vendor\\ffmpeg, open the program, go to System and install ffmpeg again.');
    if (e.status === 0 && !/h264_nvenc/.test(e.stdout) && !/h264_amf/.test(e.stdout))
      say('   Note: this ffmpeg has no NVIDIA/AMD encoders, so recording on other PCs will use the processor only.');
    else if (f.status === 0) say('   Screen recording check: OK (ddagrab and graphics-card encoders found).');
  }
  if (missing.length) die('Some tools are not on this computer yet, so they cannot go in the installer:\n\n - ' + missing.join('\n - ') +
    `\n\nOpen the program from:\n${appDir}\nset those up once, close it, then run make-installer.bat again.`);

  const total = sizeOf(appDir) + sizeOf(vendor);
  say(`   program + tools: ${gb(total)} before compression`);
  if (total > MAX_BYTES * 1.6) die('This is too big for one installer file. In the program folder "vendor\\whisper\\models", keep just one speech model (ggml-base.en.bin) and run again.');

  // 3. the Microsoft runtime that the voice engine needs on a clean PC (optional; skipped if it cannot be downloaded)
  say('Step 3 of 4: getting the Microsoft Visual C++ runtime...');
  fs.mkdirSync(work, { recursive: true });
  const vc = path.join(work, 'vc_redist.x64.exe');
  if (!fs.existsSync(vc) || fs.statSync(vc).size < 5_000_000) {
    try { await download('https://aka.ms/vs/17/release/vc_redist.x64.exe', vc); } catch (e) { say('   Could not download it (' + e.message + '). The installer will still work on most PCs.'); }
  }
  const haveVc = fs.existsSync(vc) && fs.statSync(vc).size > 5_000_000;

  // 4. pack it
  say('Step 4 of 4: packing the installer (this can take several minutes)...');
  let nsis = findMakensis();
  if (!nsis && process.platform === 'win32') {
    say('   Installing the installer-maker (NSIS) with winget...');
    spawnSync('winget', ['install', '--id', 'NSIS.NSIS', '-e', '--silent', '--accept-package-agreements', '--accept-source-agreements'], { stdio: 'inherit', shell: true });
    nsis = findMakensis();
  }
  if (!nsis) die('The installer-maker (NSIS) is not installed. Install it from https://nsis.sourceforge.io/Download or run:\n   winget install NSIS.NSIS\nthen run make-installer.bat again.');

  const marker = path.join(work, 'bundled.marker');
  fs.writeFileSync(marker, 'This install includes ffmpeg, the voices and the caption engine.\n');
  fs.mkdirSync(outDir, { recursive: true });
  const out = path.join(outDir, `MrFreemans-Funky-Studio-Setup-${pkg.version}.exe`);
  fs.rmSync(out, { force: true });
  const args = ['-V2', `-DVERSION=${pkg.version}`, `-DOUTFILE=${out}`, `-DAPPDIR=${appDir}`, `-DVENDOR=${vendor}`, `-DICON=${path.join(root, 'build', 'icon.ico')}`, `-DMARKER=${marker}`];
  if (haveVc) args.push(`-DVCREDIST=${vc}`);
  args.push(path.join(work, 'installer.nsi'));
  const m = spawnSync(nsis, args, { stdio: 'inherit' });
  if (m.status !== 0 || !fs.existsSync(out)) die('Packing the installer failed (see the messages above).');

  say(`\nDone. The installer is ${gb(fs.statSync(out).size)}:\n  ${out}\n`);
  say('Copy that one file to any Windows PC and double-click it.');
})().catch(e => die('Something went wrong: ' + (e.message || e)));
