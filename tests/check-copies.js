const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const root = path.resolve(__dirname, '..');
const a = fs.readFileSync(path.join(root, 'index.html'));
const b = fs.readFileSync(path.join(root, 'assets', 'www', 'index.html'));
const sw1 = fs.readFileSync(path.join(root, 'sw.js'), 'utf8');
const sw2 = fs.readFileSync(path.join(root, 'assets', 'www', 'sw.js'), 'utf8');
const h = (x) => crypto.createHash('sha256').update(x).digest('hex');
const info = {
  rootBytes: a.length,
  apkBytes: b.length,
  identical: h(a) === h(b),
  swIdentical: h(sw1) === h(sw2),
  swCacheRoot: (sw1.match(/evaluacion-practicas-v\d+/) || [null])[0],
  swCacheApk: (sw2.match(/evaluacion-practicas-v\d+/) || [null])[0]
};
console.log(JSON.stringify(info, null, 2));
if (!info.identical || !info.swIdentical || !info.swCacheRoot || info.swCacheRoot !== info.swCacheApk) {
  process.exit(1);
}
console.log('COPIES OK');
