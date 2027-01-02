const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

// Windows only grants symlink creation to elevated processes, or to normal
// processes when Developer Mode is enabled. Probe once so symlink path-guard
// tests can report a skip instead of failing with EPERM on stock Windows.
const canCreateTestSymlinks = (() => {
  if (process.platform !== 'win32') {
    return true;
  }
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sp-symlink-probe-'));
  try {
    const target = path.join(dir, 'target.txt');
    fs.writeFileSync(target, '');
    fs.symlinkSync(target, path.join(dir, 'link.txt'), 'file');
    return true;
  } catch {
    return false;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})();

module.exports = { canCreateTestSymlinks };
