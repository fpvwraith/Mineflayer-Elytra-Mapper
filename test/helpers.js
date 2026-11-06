'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');

function tmpDir(prefix = 'elytra-mapper-test') {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix + '-'));
}
function rmDir(d) { fs.rmSync(d, { recursive: true, force: true }); }

module.exports = { tmpDir, rmDir };
