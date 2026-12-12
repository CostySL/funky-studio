import * as nodePath from 'path';

/**
 * Where the app keeps its data folders (cache, sounds, projects, exports, ffmpeg).
 *
 *  - running with `npm run dev`:                      the project folder, e.g. D:\Vid Editor
 *  - the built app in <project>\release\<app folder>: the same project folder, so the .exe and
 *                                                     `npm run dev` share ffmpeg, projects and settings
 *  - the built app copied anywhere else:              the folder the .exe sits in
 */
export function dataRoot(opts: { packaged: boolean; execPath: string; appPath: string }, p: typeof nodePath = nodePath): string {
  if (!opts.packaged) return opts.appPath;
  const execDir = p.dirname(opts.execPath);
  const releaseDir = p.dirname(execDir);
  return p.basename(releaseDir).toLowerCase() === 'release' ? p.dirname(releaseDir) : execDir;
}
