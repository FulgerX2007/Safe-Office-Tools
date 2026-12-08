// Test-only entry. Built only with `vite build --mode e2e`; never in production.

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

const harness = { probeWorkerFetch };
declare global {
  interface Window {
    harness: typeof harness;
  }
}
window.harness = harness;
document.getElementById('status')!.textContent = 'ready';
