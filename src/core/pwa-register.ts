import { Workbox } from 'workbox-window';

/**
 * Service worker registration ("prompt" mode), equivalent to
 * `virtual:pwa-register` from vite-plugin-pwa. That module loads workbox-window
 * with a dynamic `import()`, i.e. as a separate chunk that Subresource
 * Integrity cannot cover; importing it statically keeps it in the main bundle.
 */
export interface RegisterOptions {
  immediate?: boolean;
  onNeedRefresh?: () => void;
  onOfflineReady?: () => void;
  onRegisteredSW?: (url: string, registration: ServiceWorkerRegistration | undefined) => void;
  onRegisterError?: (error: unknown) => void;
}

/** Returns a function that activates a waiting update (the page then reloads). */
export type RegisterFn = (options: RegisterOptions) => (reloadPage?: boolean) => Promise<void>;

const SW_URL = './sw.js';

export const registerSW: RegisterFn = ({ immediate = false, onNeedRefresh, onOfflineReady, onRegisteredSW, onRegisterError }) => {
  const wb = new Workbox(SW_URL, { scope: './' });
  let prompted = false;

  const prompt = () => {
    prompted = true;
    wb.addEventListener('controlling', (event) => {
      if (event.isUpdate) window.location.reload();
    });
    onNeedRefresh?.();
  };

  wb.addEventListener('installed', (event) => {
    if (event.isUpdate === undefined && event.isExternal) prompt();
    else if (!event.isUpdate && !prompted) onOfflineReady?.();
  });
  wb.addEventListener('waiting', prompt);

  const registered = wb.register({ immediate }).then(
    (registration) => onRegisteredSW?.(SW_URL, registration),
    (error: unknown) => onRegisterError?.(error),
  );

  return async () => {
    await registered;
    wb.messageSkipWaiting();
  };
};
