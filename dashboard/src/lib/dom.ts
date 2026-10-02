// Tiny element builder. Text always goes in through text nodes, so data from Firestore can never
// be interpreted as HTML. Attributes that could run code are refused outright, so a future
// change can't open an XSS hole by passing data into the wrong attribute.
type Child = Node | string | null | undefined | false;

const URL_ATTRIBUTES = new Set(["href", "src", "action", "formaction", "xlink:href", "poster", "cite"]);

/** Throws for event handlers, inline styles (blocked by our CSP anyway), srcdoc and script URLs. */
export function assertSafeAttribute(name: string, value: string): void {
  const key = name.toLowerCase();
  if (key.startsWith("on")) throw new Error(`el(): "${name}" would run code. Use addEventListener.`);
  if (key === "style") throw new Error('el(): inline styles are blocked by the Content-Security-Policy. Use a class.');
  if (key === "srcdoc") throw new Error('el(): "srcdoc" can carry HTML.');
  // Browsers ignore control characters and spaces inside the scheme, so strip them before checking.
  // eslint-disable-next-line no-control-regex -- matching control characters is the point here
  const scheme = value.replace(/[\u0000- ]/g, "").toLowerCase();
  if (URL_ATTRIBUTES.has(key) && /^(javascript|vbscript|data):/.test(scheme)) {
    throw new Error(`el(): unsafe URL in "${name}".`);
  }
}

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined) continue;
    assertSafeAttribute(key, value);
    if (key === "class") node.className = value;
    else node.setAttribute(key, value);
  }
  for (const child of children) {
    if (child === null || child === undefined || child === false) continue;
    node.append(typeof child === "string" ? document.createTextNode(child) : child);
  }
  return node;
}

/** Shows or hides an element without touching inline styles. */
export function setHidden(node: HTMLElement, hidden: boolean): void {
  node.hidden = hidden;
}

/** Calls each cleanup once, newest first. Used by every view to stop listeners when it goes away. */
export class Cleanup {
  private readonly tasks: (() => void)[] = [];

  add(task: () => void): void {
    this.tasks.push(task);
  }

  listen<K extends keyof WindowEventMap>(target: Window, type: K, handler: (e: WindowEventMap[K]) => void): void;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void;
  listen(target: EventTarget, type: string, handler: (e: Event) => void): void {
    target.addEventListener(type, handler);
    this.add(() => target.removeEventListener(type, handler));
  }

  run(): void {
    while (this.tasks.length > 0) {
      try {
        this.tasks.pop()?.();
      } catch (e) {
        console.error("Cleanup step failed", e);
      }
    }
  }
}
