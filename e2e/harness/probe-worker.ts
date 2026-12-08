/// <reference lib="webworker" />
// Tries to send data out of a worker; the CSP header must stop it.

interface ProbeResult {
  rejected: boolean;
  violatedDirective: string | null;
}

let violation: string | null = null;
self.addEventListener('securitypolicyviolation', (e) => {
  violation = (e as SecurityPolicyViolationEvent).effectiveDirective;
});

self.addEventListener('message', async (e: MessageEvent<string>) => {
  let rejected = false;
  try {
    await fetch(e.data, { method: 'POST', body: 'secret document bytes' });
  } catch {
    rejected = true;
  }
  // Give the violation event a tick to arrive.
  await new Promise((r) => setTimeout(r, 50));
  const result: ProbeResult = { rejected, violatedDirective: violation };
  self.postMessage(result);
});
