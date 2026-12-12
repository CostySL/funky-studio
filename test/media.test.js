const assert = require('node:assert/strict');
const { parseProbe, proxyReasons, proxyFilter, kindFromExt, parseFps } = require('../dist-electron/shared/media.js');

assert.equal(kindFromExt('.MP4'), 'video'); assert.equal(kindFromExt('wav'), 'audio');
assert.equal(kindFromExt('png'), 'image'); assert.equal(kindFromExt('txt'), null);
assert.ok(Math.abs(parseFps('30000/1001') - 29.97) < 0.01);

// 4K 240fps HEVC phone clip, rotated portrait, HDR
const phone = parseProbe({
  format: { duration: '12.5' },
  streams: [
    { codec_type: 'video', codec_name: 'hevc', width: 3840, height: 2160, pix_fmt: 'yuv420p10le',
      avg_frame_rate: '240/1', r_frame_rate: '240/1', color_transfer: 'arib-std-b67',
      side_data_list: [{ rotation: -90 }] },
    { codec_type: 'audio', codec_name: 'aac', channels: 2, sample_rate: '48000' },
  ] }, 'video');
assert.equal(phone.width, 2160); assert.equal(phone.height, 3840); // swapped for rotation
assert.equal(phone.fps, 240); assert.equal(phone.hdr, true); assert.equal(phone.bitDepth, 10);
assert.deepEqual(proxyReasons(phone), ['4K', '240 fps', 'HEVC', 'HDR']);
assert.equal(proxyFilter(phone, 720), 'scale=720:-2,fps=60,format=yuv420p'); // portrait: width = 720

// Plain 1080p30 h264 needs nothing
const plain = parseProbe({ format: { duration: '5' }, streams: [
  { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p', avg_frame_rate: '30/1', r_frame_rate: '30/1' }] }, 'video');
assert.deepEqual(proxyReasons(plain), []);

// Variable frame rate flagged, filter forces CFR
const vfr = parseProbe({ format: { duration: '5' }, streams: [
  { codec_type: 'video', codec_name: 'h264', width: 1920, height: 1080, pix_fmt: 'yuv420p', avg_frame_rate: '2997/100', r_frame_rate: '60/1' }] }, 'video');
assert.deepEqual(proxyReasons(vfr), ['variable frame rate']);
assert.equal(proxyFilter(vfr, 720), 'scale=-2:720,fps=29.970,format=yuv420p');

// Landscape 1440p60 -> shorter side 720
assert.equal(proxyFilter({ width: 2560, height: 1440, fps: 60, vfr: false }, 720), 'scale=-2:720,format=yuv420p');
// Small clip is never upscaled
assert.equal(proxyFilter({ width: 640, height: 360, fps: 30, vfr: false }, 720), 'format=yuv420p');

// MP3 with cover art is audio, not video
const mp3 = parseProbe({ format: { duration: '180' }, streams: [
  { codec_type: 'audio', codec_name: 'mp3', channels: 2, sample_rate: '44100' },
  { codec_type: 'video', codec_name: 'mjpeg', width: 500, height: 500, disposition: { attached_pic: 1 } }] }, 'audio');
assert.equal(mp3.kind, 'audio'); assert.equal(mp3.hasAudio, true);

// Extension lies: .mp4 that is actually audio-only is rejected
assert.equal(parseProbe({ streams: [{ codec_type: 'audio', codec_name: 'aac' }] }, 'video'), null);

console.log('media: all tests passed');
