// Run with: node --test
// The five Real Car host downloads must ship the offline server guide
// next to QUICKSTART.md, and the Quick Start's link to it must resolve.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const dir = path.join(__dirname, '..', 'real-car', 'downloads');
const zips = fs.readdirSync(dir).filter((n) => n.endsWith('.zip')).sort();

// Reads the central directory of a zip from its tail and returns its
// entries: { name, method, crc, size, compressed, offset }.
function entries(file) {
  const fd = fs.openSync(file, 'r');
  const size = fs.fstatSync(fd).size;
  const tail = Math.min(size, 65557);
  const buf = Buffer.alloc(tail);
  fs.readSync(fd, buf, 0, tail, size - tail);
  let eocd = -1;
  for (let i = tail - 22; i >= 0; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  assert.ok(eocd >= 0, file + ': no end of central directory');
  const count = buf.readUInt16LE(eocd + 10);
  const cdSize = buf.readUInt32LE(eocd + 12);
  const cdOffset = buf.readUInt32LE(eocd + 16);
  const cd = Buffer.alloc(cdSize);
  fs.readSync(fd, cd, 0, cdSize, cdOffset);
  const list = [];
  for (let i = 0, n = 0; n < count; n++) {
    assert.strictEqual(cd.readUInt32LE(i), 0x02014b50, file + ': bad entry');
    const nameLen = cd.readUInt16LE(i + 28);
    const extraLen = cd.readUInt16LE(i + 30);
    const commentLen = cd.readUInt16LE(i + 32);
    list.push({
      name: cd.toString('utf8', i + 46, i + 46 + nameLen),
      method: cd.readUInt16LE(i + 10),
      crc: cd.readUInt32LE(i + 16),
      compressed: cd.readUInt32LE(i + 20),
      size: cd.readUInt32LE(i + 24),
      offset: cd.readUInt32LE(i + 42)
    });
    i += 46 + nameLen + extraLen + commentLen;
  }
  fs.closeSync(fd);
  return list;
}

// Extracts one entry's text (deflate or stored).
function extract(file, entry) {
  const fd = fs.openSync(file, 'r');
  const head = Buffer.alloc(30);
  fs.readSync(fd, head, 0, 30, entry.offset);
  assert.strictEqual(head.readUInt32LE(0), 0x04034b50, file + ': bad local header');
  const start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  const raw = Buffer.alloc(entry.compressed);
  fs.readSync(fd, raw, 0, entry.compressed, start);
  fs.closeSync(fd);
  const out = entry.method === 8 ? zlib.inflateRawSync(raw) : raw;
  assert.strictEqual(out.length, entry.size, file + ': ' + entry.name + ' size');
  return out.toString('utf8');
}

test('all five host downloads are there', () => {
  assert.strictEqual(zips.length, 5);
});

for (const zip of zips) {
  test(zip + ': the guide sits next to QUICKSTART.md and its link resolves', () => {
    const file = path.join(dir, zip);
    const list = entries(file);
    const names = list.map((e) => e.name).sort();
    const exe = names.find((n) => /^real-car-host-/.test(n));
    assert.ok(exe, zip + ': no host program');
    for (const doc of ['QUICKSTART.md', 'README.md', 'ASSETS.md', 'NODE-LICENSE.txt']) {
      assert.ok(names.includes(doc), zip + ': missing ' + doc);
    }
    const quick = extract(file, list.find((e) => e.name === 'QUICKSTART.md'));
    const readme = extract(file, list.find((e) => e.name === 'README.md'));
    // The Quick Start points at README.md#dedicated-server...
    assert.ok(/README\.md#dedicated-server/.test(quick), zip + ': Quick Start link');
    // ...and the guide carries the heading that anchor opens.
    assert.ok(/^## Dedicated server\s*$/m.test(readme), zip + ': no Dedicated server heading');
    // The guide names the very program this download ships (the official
    // text shortens one name to its suffix, so either form counts).
    const short = exe.replace(/^real-car-host-/, '');
    assert.ok(readme.includes(exe) || readme.includes(short), zip + ': guide does not name ' + exe);
  });
}

test('all five guides are the same official text', () => {
  const texts = zips.map((zip) => {
    const file = path.join(dir, zip);
    return extract(file, entries(file).find((e) => e.name === 'README.md'));
  });
  for (const text of texts) assert.strictEqual(text, texts[0]);
});
