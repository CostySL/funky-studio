// Installs the offline voice engine (kokoro-js) into ./kokoro-runtime and trims it to what Windows needs.
// It is copied next to the app by "npm run package". Safe to run again: it does nothing if already done.
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const dir = process.env.KOKORO_RUNTIME_DIR || path.resolve(__dirname, '..', 'kokoro-runtime');
const KEEP_PLATFORM = process.env.KOKORO_KEEP_PLATFORM || 'win32/x64';          // overridable for tests on other systems
const VOICES = ['af_heart', 'af_bella', 'af_nicole', 'am_fenrir', 'am_michael', 'am_puck'];
const marker = path.join(dir, '.ready');

fs.mkdirSync(dir, { recursive: true });
// our own two files are always refreshed, even when the packages are already installed
fs.copyFileSync(path.join(__dirname, 'kokoro-worker.mjs'), path.join(dir, 'worker.mjs'));
fs.copyFileSync(path.join(__dirname, 'kokoro-synth.mjs'), path.join(dir, 'synth.mjs'));
if (fs.existsSync(marker)) { console.log('Voice engine already prepared.'); process.exit(0); }

fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'kokoro-runtime', private: true, type: 'module', dependencies: { 'kokoro-js': '1.2.1' } }, null, 2));

console.log('Installing the voice engine (one time, needs internet)...');
const r = spawnSync('npm', ['install', '--omit=dev', '--ignore-scripts', '--no-audit', '--no-fund'], { cwd: dir, stdio: 'inherit', shell: process.platform === 'win32' });
if (r.status !== 0) { console.error('Could not install the voice engine.'); process.exit(1); }

const nm = path.join(dir, 'node_modules');
const rm = p => fs.rmSync(p, { recursive: true, force: true });
rm(path.join(nm, 'onnxruntime-web'));                                            // browser build, not used here
const napi = path.join(nm, 'onnxruntime-node', 'bin', 'napi-v3');
if (fs.existsSync(napi)) {
  for (const os of fs.readdirSync(napi)) for (const arch of fs.readdirSync(path.join(napi, os))) {
    if (`${os}/${arch}` !== KEEP_PLATFORM) rm(path.join(napi, os, arch));
  }
}
const vdir = path.join(nm, 'kokoro-js', 'voices');
if (fs.existsSync(vdir)) for (const f of fs.readdirSync(vdir)) if (!VOICES.includes(f.replace(/\.bin$/, ''))) rm(path.join(vdir, f));
(function stripMaps(d) {
  for (const e of fs.readdirSync(d, { withFileTypes: true })) {
    const p = path.join(d, e.name);
    if (e.isDirectory()) stripMaps(p); else if (e.name.endsWith('.map')) rm(p);
  }
})(nm);
fs.writeFileSync(marker, new Date().toISOString());
console.log('Voice engine ready.');
