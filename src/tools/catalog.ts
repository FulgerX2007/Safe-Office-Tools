import { ToolRegistry } from '../core/tools';
import { pdfToJpg } from './pdf-to-jpg';

/** Every tool the portal knows about. Adding a converter = one line here. */
export function createCatalog(): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(pdfToJpg);
  registry.register({ id: 'jpg-to-pdf', title: 'JPG → PDF', description: 'Собрать картинки в один PDF.', accepts: ['image/jpeg', 'image/png'], status: 'soon' });
  registry.register({ id: 'compress-pdf', title: 'Сжать PDF', description: 'Уменьшить размер PDF для почты.', accepts: ['application/pdf'], status: 'soon' });
  registry.register({ id: 'merge-pdf', title: 'Объединить PDF', description: 'Склеить несколько PDF в один.', accepts: ['application/pdf'], status: 'soon' });
  return registry;
}
