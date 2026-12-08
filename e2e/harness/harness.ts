// Test-only entry. Built only with `vite build --mode e2e`; never in production.
import { openPdf } from '../../src/tools/pdf-to-jpg/pdf-loader';

interface ProbeResult {
  rejected: boolean;
  violatedDirective: string | null;
}

function probeWorkerFetch(url: string): Promise<ProbeResult> {
  const worker = new Worker(new URL('./probe-worker.ts', import.meta.url), { type: 'module' });
  return new Promise((resolve, reject) => {
    worker.onmessage = (e: MessageEvent<ProbeResult>) => {
      worker.terminate();
      resolve(e.data);
    };
    worker.onerror = (e) => {
      worker.terminate();
      reject(new Error(e.message));
    };
    worker.postMessage(url);
  });
}

interface OpenResult {
  pageCount?: number;
  encrypted?: boolean;
  error?: string;
  message?: string;
  asked: string[];
}

/** Open a PDF and parse every page (fonts, cMaps, images) without drawing. */
async function open(bytes: number[], passwords: string[] = []): Promise<OpenResult> {
  const queue = [...passwords];
  const asked: string[] = [];
  try {
    const pdf = await openPdf(new Blob([new Uint8Array(bytes)]), {
      askPassword: async (reason) => {
        asked.push(reason);
        return queue.shift() ?? null;
      },
    });
    for (let n = 1; n <= pdf.pageCount; n++) {
      const page = await pdf.doc.getPage(n);
      await page.getOperatorList();
      page.cleanup();
    }
    const result = { pageCount: pdf.pageCount, encrypted: pdf.encrypted, asked };
    await pdf.destroy();
    return result;
  } catch (e) {
    const err = e as Error;
    return { error: err.name, message: err.message, asked };
  }
}

const harness = { probeWorkerFetch, open };
declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
document.getElementById('status')!.textContent = 'ready';
