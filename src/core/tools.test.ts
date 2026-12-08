import { describe, expect, it } from 'vitest';
import { ToolRegistry, type Tool } from './tools';

const ready = (id: string): Tool => ({
  id,
  title: id,
  description: '',
  accepts: [],
  status: 'ready',
  mount: () => () => {},
});

describe('ToolRegistry', () => {
  it('registers and returns tools in registration order', () => {
    const r = new ToolRegistry();
    r.register(ready('b-tool'));
    r.register({ id: 'a-tool', title: 'A', description: '', accepts: [], status: 'soon' });
    expect(r.list().map((t) => t.id)).toEqual(['b-tool', 'a-tool']);
    expect(r.get('a-tool')?.status).toBe('soon');
  });

  it('rejects duplicate ids', () => {
    const r = new ToolRegistry();
    r.register(ready('x'));
    expect(() => r.register(ready('x'))).toThrow(/already registered/);
  });

  it('rejects ids that are not URL-safe', () => {
    const r = new ToolRegistry();
    expect(() => r.register(ready('PDF to JPG'))).toThrow(/Invalid tool id/);
    expect(() => r.register(ready('a/b'))).toThrow(/Invalid tool id/);
  });

  it('rejects a ready tool without mount', () => {
    const r = new ToolRegistry();
    expect(() => r.register({ id: 'x', title: '', description: '', accepts: [], status: 'ready' })).toThrow(/no mount/);
  });

  it('returns undefined for an unknown id', () => {
    expect(new ToolRegistry().get('nope')).toBeUndefined();
  });
});
