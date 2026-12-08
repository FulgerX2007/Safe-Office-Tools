#!/usr/bin/env node
// Regenerates the PDF fixtures in e2e/fixtures/. Output is committed.
// Needs: Node, python3 with Pillow (JPEG 2000 support), qpdf.
// Usage: node scripts/make-fixtures.mjs
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { degrees, PDFDocument, PDFName, PDFString, rgb, StandardFonts } from 'pdf-lib';

const OUT = fileURLToPath(new URL('../e2e/fixtures/', import.meta.url));
const FIXED_DATE = new Date('2026-01-01T00:00:00Z');
const A4 = [595.28, 841.89];

function newDoc() {
  return PDFDocument.create().then((doc) => {
    doc.setCreationDate(FIXED_DATE);
    doc.setModificationDate(FIXED_DATE);
    doc.setProducer('safe-office-tools fixtures');
    doc.setCreator('scripts/make-fixtures.mjs');
    return doc;
  });
}

const save = (doc) => doc.save({ useObjectStreams: false, updateFieldAppearances: false });

async function sample() {
  const doc = await newDoc();
  doc.setTitle('Sample 3 pages');
  const font = await doc.embedFont(StandardFonts.Helvetica); // not embedded → pdf.js loads standard_fonts
  const pages = [
    { size: A4, label: 'Page 1 - A4 portrait', rotate: 0 },
    { size: [A4[1], A4[0]], label: 'Page 2 - A4 landscape', rotate: 0 },
    { size: A4, label: 'Page 3 - portrait with /Rotate 90', rotate: 90 },
  ];
  for (const p of pages) {
    const page = doc.addPage(p.size);
    if (p.rotate) page.setRotation(degrees(p.rotate));
    page.drawRectangle({ x: 40, y: p.size[1] - 140, width: p.size[0] - 80, height: 100, color: rgb(0.06, 0.46, 0.43) });
    page.drawText(p.label, { x: 56, y: p.size[1] - 100, size: 28, font, color: rgb(1, 1, 1) });
    for (let i = 0; i < 12; i++) {
      page.drawText(`Line ${i + 1}: The quick brown fox jumps over the lazy dog.`, { x: 56, y: p.size[1] - 200 - i * 24, size: 14, font });
    }
  }
  return save(doc);
}

// 250 A4 pages sharing one content stream: small file, many pages (memory warning, cancel).
async function many(count = 250) {
  const doc = await newDoc();
  doc.setTitle(`${count} pages`);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  for (let i = 1; i <= count; i++) {
    const page = doc.addPage(A4);
    page.drawText(`Page ${i} of ${count}`, { x: 56, y: A4[1] - 100, size: 28, font });
  }
  return save(doc);
}

function jp2Bytes(dir) {
  const path = join(dir, 'tile.jp2');
  execFileSync('python3', ['-I', '-c', `
from PIL import Image
img = Image.new('RGB', (64, 64))
for x in range(64):
    for y in range(64):
        img.putpixel((x, y), (x * 4, y * 4, 128))
img.save(${JSON.stringify(path)}, 'JPEG2000', irreversible=False)
`]);
  return readFileSync(path);
}

// Images for JPG → PDF (Pillow). Colours make orientation checkable after rendering.
function images() {
  execFileSync('python3', ['-I', '-c', `
from PIL import Image
out = ${JSON.stringify(OUT)}
# Stored 60x40 (landscape) with a red stripe along the TOP edge, EXIF orientation 6
# (rotate 90° clockwise to display) → displayed 40x60 portrait, red stripe on the RIGHT.
im = Image.new('RGB', (60, 40), (255, 255, 255))
for x in range(60):
    for y in range(10):
        im.putpixel((x, y), (220, 0, 0))
exif = Image.Exif()
exif[0x0112] = 6
im.save(out + 'photo-exif6.jpg', 'JPEG', quality=95, exif=exif.tobytes())
# Plain landscape JPEG, green.
Image.new('RGB', (80, 40), (0, 160, 0)).save(out + 'landscape.jpg', 'JPEG', quality=95)
# PNG with transparency: left half opaque blue, right half fully transparent.
png = Image.new('RGBA', (40, 40), (0, 0, 0, 0))
for x in range(20):
    for y in range(40):
        png.putpixel((x, y), (0, 0, 200, 255))
png.save(out + 'alpha.png', 'PNG')
`]);
  writeFileSync(join(OUT, 'not-an-image.jpg'), Buffer.from('this is plain text, not a JPEG\n'));
}

async function jpx(dir) {
  const doc = await newDoc();
  doc.setTitle('JPEG 2000 image');
  const page = doc.addPage(A4);
  const bytes = jp2Bytes(dir);
  const stream = doc.context.stream(bytes, {
    Type: 'XObject',
    Subtype: 'Image',
    Width: 64,
    Height: 64,
    Filter: 'JPXDecode',
  });
  const ref = doc.context.register(stream);
  const name = page.node.newXObject('Jpx', ref);
  const ops = `q 400 0 0 400 97 300 cm /${name.asString().slice(1)} Do Q`;
  const content = doc.context.register(doc.context.stream(ops));
  page.node.set(PDFName.of('Contents'), content);
  return save(doc);
}

async function cjk() {
  const doc = await newDoc();
  doc.setTitle('CJK text with predefined CMap');
  const page = doc.addPage(A4);
  const ctx = doc.context;
  // Non-embedded CID font with a predefined CMap → pdf.js must fetch UniJIS-UCS2-H.bcmap.
  const descriptor = ctx.obj({ Type: 'FontDescriptor', FontName: 'KozMinPr6N-Regular', Flags: 6, FontBBox: [-195, -272, 1110, 1075], ItalicAngle: 0, Ascent: 880, Descent: -120, CapHeight: 740, StemV: 86 });
  const cidFont = ctx.obj({
    Type: 'Font',
    Subtype: 'CIDFontType0',
    BaseFont: 'KozMinPr6N-Regular',
    CIDSystemInfo: { Registry: PDFString.of('Adobe'), Ordering: PDFString.of('Japan1'), Supplement: 6 },
    FontDescriptor: ctx.register(descriptor),
    DW: 1000,
  });
  const font = ctx.obj({ Type: 'Font', Subtype: 'Type0', BaseFont: 'KozMinPr6N-Regular-UniJIS-UCS2-H', Encoding: 'UniJIS-UCS2-H', DescendantFonts: [ctx.register(cidFont)] });
  const fontName = page.node.newFontDictionary('Cjk', ctx.register(font));
  // "こんにちは" as UCS-2 big endian.
  const ops = `BT /${fontName.asString().slice(1)} 36 Tf 72 700 Td <30533093306B3061306F> Tj ET`;
  page.node.set(PDFName.of('Contents'), ctx.register(ctx.stream(ops)));
  return save(doc);
}

const dir = mkdtempSync(join(tmpdir(), 'fixtures-'));
try {
  const samplePdf = await sample();
  writeFileSync(join(OUT, 'sample-3p.pdf'), samplePdf);
  writeFileSync(join(OUT, 'jpx.pdf'), await jpx(dir));
  writeFileSync(join(OUT, 'cjk.pdf'), await cjk());
  writeFileSync(join(OUT, 'not-a-pdf.pdf'), Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from('this is not a pdf body\n'.repeat(20))]));
  writeFileSync(join(OUT, 'empty.pdf'), Buffer.alloc(0));
  writeFileSync(join(OUT, 'many-250p.pdf'), await many());
  images();
  writeFileSync(join(OUT, 'truncated.pdf'), Buffer.from(samplePdf).subarray(0, Math.floor(samplePdf.length * 0.6)));
  // AES-256, password "test123". The file key is random, so protected.pdf differs on every run
  // (all other fixtures are byte-identical); --static-id/--static-aes-iv keep the rest stable.
  execFileSync('qpdf', ['--static-id', '--static-aes-iv', '--encrypt', 'test123', 'owner-test123', '256', '--', join(OUT, 'sample-3p.pdf'), join(OUT, 'protected.pdf')]);
  console.log('fixtures written to', OUT);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
