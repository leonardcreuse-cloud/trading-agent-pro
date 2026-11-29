'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const pdf = require('../js/pdf.js');

const FIX = process.env.HW_FIXTURES || path.join(__dirname, 'fixtures');
function fixture(name) { const p = path.join(FIX, name); return fs.existsSync(p) ? new Uint8Array(fs.readFileSync(p)) : null; }
const py = (code, ...args) => execFileSync('python3', ['-I', '-c', code, ...args], { encoding: 'utf8' });

test('PDF : structure valide, N pages, tailles et images lisibles', (t) => {
  const jpeg = fixture('t.jpg');
  if (!jpeg) return t.skip('fixture t.jpg absente');
  const out = pdf.buildPdf([{ jpeg, w: 300, h: 400, wPt: 595.28, hPt: 841.89 }, { jpeg, w: 300, h: 400, wPt: 595.28, hPt: 793.7 }, { jpeg, w: 300, h: 400, wPt: 595.28, hPt: 841.89 }], { title: 'Test é' });
  const f = path.join(os.tmpdir(), 'hw_test.pdf'); fs.writeFileSync(f, out);
  const r = py('import sys,pypdf\nr=pypdf.PdfReader(sys.argv[1])\nprint(len(r.pages), [round(float(p.mediabox.height),1) for p in r.pages], [len(p.images) for p in r.pages])', f);
  assert.strictEqual(r.trim(), '3 [841.9, 793.7, 841.9] [1, 1, 1]');
});

test('ZIP : lisible et contenu identique', (t) => {
  const a = new Uint8Array([1, 2, 3, 4, 5]), b = new Uint8Array(100000).map((_, i) => (i * 7) & 255);
  const z = pdf.buildZip([{ name: 'page-1.png', data: a }, { name: 'page-2.png', data: b }]);
  const f = path.join(os.tmpdir(), 'hw_test.zip'); fs.writeFileSync(f, z);
  const r = py('import sys,zipfile\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(z.namelist(), len(z.read("page-2.png")), z.read("page-1.png").hex())', f);
  assert.match(r, /page-1\.png.*page-2\.png.* 100000 0102030405/);
});

test('PNG : résolution (pHYs) ajoutée, image intacte', (t) => {
  const png = fixture('t.png');
  if (!png) return t.skip('fixture t.png absente');
  const out = pdf.pngWithDpi(png, 300);
  const f = path.join(os.tmpdir(), 'hw_test.png'); fs.writeFileSync(f, out);
  const r = py('import sys\nfrom PIL import Image\nim=Image.open(sys.argv[1]); im.load()\nprint(im.size, [round(x) for x in im.info["dpi"]])', f);
  assert.strictEqual(r.trim(), '(300, 400) [300, 300]');
});

test('CRC32 : valeur de référence', () => {
  assert.strictEqual(pdf.crc32(new TextEncoder().encode('123456789')), 0xcbf43926);
});

test('PDF : pages A4 exactes avec image calée sur un fond uni', (t) => {
  const jpeg = fixture('t.jpg');
  if (!jpeg) return t.skip('fixture t.jpg absente');
  const imgH = (595.28 * 400) / 300;
  const out = pdf.buildPdf([{ jpeg, w: 300, h: 400, wPt: 595.28, hPt: 841.89, imgW: 595.28, imgH, x: 0, y: (841.89 - imgH) / 2, bg: [246, 246, 244] }]);
  const f = path.join(os.tmpdir(), 'hw_test_a4.pdf'); fs.writeFileSync(f, out);
  const r = py('import sys,pypdf\nr=pypdf.PdfReader(sys.argv[1])\np=r.pages[0]\nprint(round(float(p.mediabox.width),2), round(float(p.mediabox.height),2), len(p.images), " rg " in p.get_contents().get_data().decode("latin1"))', f);
  assert.strictEqual(r.trim(), '595.28 841.89 1 True');
});
