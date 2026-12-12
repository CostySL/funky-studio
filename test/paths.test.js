const assert = require('node:assert/strict');
const path = require('node:path');
const { dataRoot } = require('../dist-electron/electron/paths.js');
const w = path.win32;

// dev: project folder
assert.equal(dataRoot({ packaged: false, execPath: 'C:\\x\\electron.exe', appPath: 'D:\\Vid Editor' }, w), 'D:\\Vid Editor');
// built app in <project>\release\<folder>: shares the project folder with dev mode
assert.equal(dataRoot({ packaged: true, execPath: 'D:\\Vid Editor\\release\\Vid Editor-win32-x64\\Vid Editor.exe', appPath: 'x' }, w), 'D:\\Vid Editor');
assert.equal(dataRoot({ packaged: true, execPath: 'D:\\Vid Editor\\Release\\Vid Editor-win32-x64\\Vid Editor.exe', appPath: 'x' }, w), 'D:\\Vid Editor', 'case-insensitive');
// copied somewhere else: next to the exe
assert.equal(dataRoot({ packaged: true, execPath: 'E:\\Tools\\VidEditor\\Vid Editor.exe', appPath: 'x' }, w), 'E:\\Tools\\VidEditor');
console.log('paths: all tests passed');
