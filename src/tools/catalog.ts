import type { Tool } from '../core/tools';
import { ToolRegistry } from '../core/tools';
import { t, type Messages } from '../i18n';
import { jpgToPdf } from './jpg-to-pdf';
import { mergePdf } from './merge-pdf';
import { pdfToJpg } from './pdf-to-jpg';

type SoonId = Exclude<keyof Messages['tools'], 'pdf-to-jpg' | 'jpg-to-pdf' | 'merge-pdf'>;

/** A tool announced but not built yet; title and description follow the current language. */
function soon(id: SoonId, accepts: string[]): Tool {
  return {
    id,
    get title() {
      return t().tools[id].title;
    },
    get description() {
      return t().tools[id].description;
    },
    accepts,
    status: 'soon',
  };
}

/** Every tool the portal knows about. Adding a converter = one line here (+ its texts in src/i18n). */
export function createCatalog(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(pdfToJpg);
  registry.register(jpgToPdf);
  registry.register(mergePdf);
  registry.register(soon('compress-pdf', ['application/pdf']));
  return registry;
}
