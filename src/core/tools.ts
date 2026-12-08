/** Releases everything a mounted view holds. */
export type Unmount = () => void;
/** Renders a view into `el` and returns its cleanup. */
export type Mount = (el: HTMLElement) => Unmount;

export type ToolStatus = 'ready' | 'soon';

export interface Tool {
  /** URL-safe id, used as the route: `#/<id>`. */
  readonly id: string;
  readonly title: string;
  readonly description: string;
  /** MIME types the tool accepts, e.g. `application/pdf`. */
  readonly accepts: readonly string[];
  readonly status: ToolStatus;
  /** Present for `ready` tools only. */
  readonly mount?: Mount;
}

const ID_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export class ToolRegistry {
  private readonly tools = new Map<string, Tool>();

  register(tool: Tool): void {
    if (!ID_RE.test(tool.id)) throw new Error(`Invalid tool id "${tool.id}"`);
    if (this.tools.has(tool.id)) throw new Error(`Tool "${tool.id}" is already registered`);
    if (tool.status === 'ready' && !tool.mount) throw new Error(`Ready tool "${tool.id}" has no mount()`);
    this.tools.set(tool.id, tool);
  }

  get(id: string): Tool | undefined {
    return this.tools.get(id);
  }

  /** In registration order. */
  list(): Tool[] {
    return [...this.tools.values()];
  }
}
