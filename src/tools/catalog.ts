import { ToolRegistry } from '../core/tools';
import { compressPdf } from './compress-pdf';
import { cropImage } from './crop-image';
import { jpgToPdf } from './jpg-to-pdf';
import { jpgToPng } from './jpg-to-png';
import { mergePdf } from './merge-pdf';
import { pdfToJpg } from './pdf-to-jpg';

/**
 * Every tool the portal knows about. Adding a converter = one line here (+ its
 * texts in src/i18n). A tool announced before it is built gets `status: 'soon'`
 * and no `mount`: it shows as a "soon" card on the home page.
 */
export function createCatalog(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(pdfToJpg);
  registry.register(jpgToPdf);
  registry.register(jpgToPng);
  registry.register(cropImage);
  registry.register(mergePdf);
  registry.register(compressPdf);
  return registry;
}
