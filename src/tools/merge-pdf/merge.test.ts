import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it, vi } from 'vitest';
import { inspectPdf, MergeError, mergedFileName, mergePdfs } from './merge';

const bytes = (name: string) => readFileSync(join(process.cwd(), 'e2e/fixtures', name));
const file = (name: string) => new File([bytes(name)], name, { type: 'application/pdf' });
const source = (name: string) => ({ name, file: file(name) });
const load = (pdf: Uint8Array) => PDFDocument.load(pdf, { updateMetadata: false });

describe('inspectPdf', () => {
  it('counts pages', async () => {
    expect(await inspectPdf(file('sample-3p.pdf'))).toEqual({ ok: true, pages: 3 });
    expect(await inspectPdf(file('cjk.pdf'))).toEqual({ ok: true, pages: 1 });
  });

  it.each([
    ['empty.pdf', 'empty'],
    ['not-a-pdf.pdf', 'corrupt'],
    ['landscape.jpg', 'notPdf'],
    ['protected.pdf', 'encrypted'],
  ])('%s → %s', async (name, reason) => {
    expect(await inspectPdf(file(name))).toEqual({ ok: false, reason });
  });
});

describe('mergePdfs', () => {
  it('all pages of every file, in order, keeping sizes and rotation', async () => {
    const onProgress = vi.fn();
    const pdf = await mergePdfs([source('cjk.pdf'), source('sample-3p.pdf')], { onProgress });
    const doc = await load(pdf);
    const pages = doc.getPages();
    expect(pages).toHaveLength(4);
    const sample = (await load(new Uint8Array(bytes('sample-3p.pdf')))).getPages();
    const cjk = (await load(new Uint8Array(bytes('cjk.pdf')))).getPages();
    const shape = (p: (typeof pages)[number]) => ({ ...p.getSize(), rotation: p.getRotation().angle });
    expect(pages.map(shape)).toEqual([...cjk, ...sample].map(shape));
    expect(pages[3]!.getRotation().angle).toBe(90);
    expect(onProgress.mock.calls).toEqual([
      [1, 2],
      [2, 2],
    ]);
  });

  it('metadata names the app and never the source files or their titles', async () => {
    const pdf = await mergePdfs([source('sample-3p.pdf'), source('cjk.pdf')]);
    const doc = await load(pdf);
    expect(doc.getProducer()).toBe('Safe Office Tools');
    expect(doc.getTitle()).toBeUndefined();
    const text = Buffer.from(pdf).toString('latin1');
    expect(text).not.toContain('Sample 3 pages'); // title of sample-3p.pdf
    expect(text).not.toContain('pdf-lib');
    expect(text).not.toContain('sample-3p');
  });

  it('a protected file is refused and named', async () => {
    const err = await mergePdfs([source('sample-3p.pdf'), source('protected.pdf')]).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(MergeError);
    expect(err).toMatchObject({ fileName: 'protected.pdf', reason: 'encrypted' });
  });

  it('stops when aborted', async () => {
    const ctrl = new AbortController();
    const promise = mergePdfs([source('sample-3p.pdf'), source('cjk.pdf')], { signal: ctrl.signal, onProgress: () => ctrl.abort() });
    await expect(promise).rejects.toMatchObject({ name: 'AbortError' });
  });
});

describe('mergedFileName', () => {
  it.each([
    ['Договор аренды.pdf', 'Договор_аренды_merged.pdf'],
    ['report.PDF', 'report_merged.pdf'],
    ['.pdf', 'merged_merged.pdf'],
  ])('%s → %s', (input, expected) => expect(mergedFileName(input)).toBe(expected));
});
