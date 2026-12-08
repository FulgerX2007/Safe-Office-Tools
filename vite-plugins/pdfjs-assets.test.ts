import { describe, expect, it } from 'vitest';
import { listPdfjsAssets } from './pdfjs-assets';

describe('listPdfjsAssets', () => {
  const files = listPdfjsAssets();
  const outs = files.map((f) => f.out);

  it('ships every resource folder pdf.js loads at runtime', () => {
    expect(outs).toContain('pdfjs/cmaps/UniJIS-UCS2-H.bcmap');
    expect(outs.some((o) => o.startsWith('pdfjs/standard_fonts/'))).toBe(true);
    expect(outs).toContain('pdfjs/wasm/openjpeg.wasm');
    expect(outs).toContain('pdfjs/wasm/qcms_bg.wasm');
    expect(outs).toContain('pdfjs/wasm/jbig2.wasm');
    expect(outs.some((o) => o.startsWith('pdfjs/iccs/') && o.endsWith('.icc'))).toBe(true);
  });

  it('keeps licenses', () => {
    expect(outs).toContain('pdfjs/wasm/LICENSE_OPENJPEG');
  });

  it('does not ship the PDF JavaScript engine', () => {
    expect(outs.filter((o) => /quickjs/i.test(o))).toEqual([]);
  });

  it('is sorted and stable', () => {
    expect(listPdfjsAssets().map((f) => f.out)).toEqual(outs);
  });
});
