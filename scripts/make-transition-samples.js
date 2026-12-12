// Makes the little animated previews shown in the transition picker. Run once: node scripts/make-transition-samples.js
// Needs ffmpeg on PATH. The results are kept in public/transitions.
const { execFileSync } = require('child_process');
const fs = require('fs'), path = require('path');
require('../dist-electron/shared/transitions.js');
const { TRANSITION_IDS } = require('../dist-electron/shared/transitions.js');
const out = path.resolve(__dirname, '..', 'public', 'transitions');
fs.mkdirSync(out, { recursive: true });
const A = 'color=c=0xf4a261:s=160x90:r=15:d=1.4,drawgrid=w=20:h=20:t=2:c=white@0.55,drawbox=x=55:y=25:w=50:h=40:color=white@0.9:t=fill,format=yuv420p';
const B = 'color=c=0x2a9d8f:s=160x90:r=15:d=1.4,drawgrid=w=10:h=10:t=1:c=black@0.45,drawbox=x=15:y=15:w=40:h=60:color=0x264653@0.95:t=fill,format=yuv420p';
for (const id of TRANSITION_IDS) {
  execFileSync('ffmpeg', ['-y', '-v', 'error', '-f', 'lavfi', '-i', A, '-f', 'lavfi', '-i', B,
    '-filter_complex', `[0][1]xfade=transition=${id}:duration=0.8:offset=0.5,format=yuv420p`,
    '-loop', '0', '-c:v', 'libwebp_anim', '-quality', '55', '-compression_level', '6', '-an', path.join(out, `${id}.webp`)]);
}
console.log(`Made ${TRANSITION_IDS.length} previews in ${out}`);
