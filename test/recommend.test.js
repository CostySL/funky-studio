const assert = require('node:assert/strict');
const { recommend, activeEncoder } = require('../dist-electron/shared/recommend.js');

const probe = (ids) => ['h264_nvenc','hevc_nvenc','av1_nvenc','h264_amf','hevc_amf','av1_amf','libx264','libx265']
  .map(id => ({ id, available: ids.includes(id) }));

const nvHw = { cpuModel: 'x', cpuThreads: 24, ramGB: 64, os: 'win',
  gpus: [{ name: 'NVIDIA GeForce RTX 5070', vendor: 'nvidia', vramGB: 12, driverVersion: '1' }] };
const amdHw = { ...nvHw, cpuThreads: 8, ramGB: 16,
  gpus: [{ name: 'AMD Radeon RX 9070 XT', vendor: 'amd', vramGB: null, driverVersion: '1' }] };

// Nvidia workstation
let r = recommend(nvHw, probe(['h264_nvenc','hevc_nvenc','av1_nvenc','libx264','libx265']));
assert.equal(r.h264, 'h264_nvenc'); assert.equal(r.av1, 'av1_nvenc');
assert.equal(r.tier, 'high'); assert.equal(r.proxyHeight, 720); assert.equal(r.previewScale, 'full');

// AMD workstation, mid tier
r = recommend(amdHw, probe(['h264_amf','hevc_amf','av1_amf','libx264','libx265']));
assert.equal(r.h264, 'h264_amf'); assert.equal(r.tier, 'mid'); assert.equal(r.previewScale, 'half');

// Driver broken -> CPU fallback + warning
r = recommend(nvHw, probe(['libx264','libx265']));
assert.equal(r.h264, 'libx264'); assert.equal(r.hardwareEncoding, false);
assert.ok(r.notes.some(n => n.includes('No hardware encoder')));

// Low-spec machine
r = recommend({ ...nvHw, cpuThreads: 4, ramGB: 8 }, probe(['libx264','libx265']));
assert.equal(r.tier, 'low'); assert.equal(r.proxyHeight, 540); assert.equal(r.proxyJobs, 1);

// No ffmpeg yet
r = recommend(nvHw, null);
assert.equal(r.h264, 'libx264'); assert.ok(r.notes[0].includes('not installed'));

// Manual override wins
assert.equal(activeEncoder({ encoderOverride: 'hevc_amf' }, r), 'hevc_amf');
assert.equal(activeEncoder({ encoderOverride: 'auto' }, r), 'libx264');

console.log('recommend: all tests passed');

// A 32 GB machine reports ~31 GB under Windows: must still be high tier
r = recommend({ ...nvHw, ramGB: 31 }, probe(['h264_nvenc','hevc_nvenc','libx264','libx265']));
assert.equal(r.tier, 'high');
// A 16 GB machine reports ~15 GB: must still be mid tier, no low-RAM warning
r = recommend({ ...nvHw, ramGB: 15, cpuThreads: 8 }, probe(['h264_nvenc','libx264','libx265']));
assert.equal(r.tier, 'mid'); assert.ok(!r.notes.some(n => n.includes('Under 16')));
console.log('recommend: RAM threshold tests passed');
