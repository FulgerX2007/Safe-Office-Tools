import { Zip, ZipPassThrough } from 'fflate';

export interface ZipBuilder {
  /** Adds a file. Calls are applied in call order. */
  add(name: string, blob: Blob): Promise<void>;
  finish(): Promise<Blob>;
}

/**
 * Store-only ZIP (JPEG and PNG are already compressed). Streaming avoids a second copy
 * of every page, but the finished archive is still one Blob in memory.
 * To cancel, simply drop the builder.
 */
export function createZipBuilder(): ZipBuilder {
  const chunks: Uint8Array[] = [];
  let failure: Error | null = null;
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));

  const zip = new Zip((err, chunk, final) => {
    if (err) failure = err;
    else chunks.push(chunk);
    if (final || err) resolveDone();
  });

  let queue = Promise.resolve();
  let finished = false;

  return {
    add(name, blob) {
      if (finished) return Promise.reject(new Error('ZIP is already finished'));
      queue = queue.then(async () => {
        const data = new Uint8Array(await blob.arrayBuffer());
        const file = new ZipPassThrough(name);
        zip.add(file);
        file.push(data, true);
      });
      return queue;
    },
    async finish() {
      finished = true;
      await queue;
      zip.end();
      await done;
      if (failure) throw failure;
      return new Blob(chunks as Uint8Array<ArrayBuffer>[], { type: 'application/zip' });
    },
  };
}
