import { cspHeader } from '../../security/csp';
import { APP_COMMIT, APP_VERSION, SOURCE_URL } from '../core/build-info';
import type { Mount } from '../core/tools';
import { t } from '../i18n';
import { h } from './dom';

/** Text with `backticks` → text nodes and <code> elements (no HTML parsing). */
export function rich(text: string): (Node | string)[] {
  return text.split('`').map((part, i) => (i % 2 === 1 ? h('code', {}, part) : part));
}

const section = (title: string, ...body: Node[]) => h('section', { class: 'doc-section' }, h('h2', {}, title), ...body);
const p = (text: string, ...extra: (Node | string)[]) => h('p', {}, ...rich(text), ...extra);
const ol = (items: readonly string[]) => h('ol', {}, ...items.map((item) => h('li', {}, ...rich(item))));

/** `#/security`: what happens to a file and how to check it yourself. */
export const securityPage: Mount = (el) => {
  const m = t().security;
  const sourceLink = h('a', { href: SOURCE_URL, rel: 'noopener noreferrer', target: '_blank' }, SOURCE_URL.replace('https://', ''));

  el.replaceChildren(
    h(
      'article',
      { class: 'doc' },
      h('h1', {}, m.title),
      h('p', { class: 'lead' }, m.lead),
      section(m.fileTitle, ol(m.fileSteps)),
      section(m.cspTitle, p(m.cspText), h('pre', { class: 'doc-code' }, cspHeader().split('; ').join(';\n')), p(m.cspHow)),
      section(m.counterTitle, p(m.counterText)),
      section(m.checkTitle, ol(m.checkSteps)),
      section(m.buildTitle, p(m.buildText), p(m.sriText), p(m.thisBuild, h('strong', { 'data-build': '' }, `${APP_VERSION} · ${APP_COMMIT}`), '.')),
      section(m.sourceTitle, p(m.sourceText, sourceLink, '.')),
    ),
  );
  return () => {};
};
