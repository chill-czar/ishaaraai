import { afterEach, describe, expect, it, vi } from "vitest";
import { createAvatarPlayer } from "./player";

interface FakeElement {
  tagName: string;
  style: { cssText: string };
  textContent: string | null;
  width: number;
  height: number;
  clientWidth: number;
  clientHeight: number;
  removed: boolean;
  remove: () => void;
  getContext?: (kind: string) => unknown;
}

function setupDomHarness(options: { has2d: boolean }) {
  const children: FakeElement[] = [];
  const rafCallbacks: FrameRequestCallback[] = [];

  const gradStub = { addColorStop: vi.fn() };
  const ctx2dMock = {
    fillStyle: "",
    strokeStyle: "",
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    globalAlpha: 1,
    createLinearGradient: vi.fn(() => gradStub),
    createRadialGradient: vi.fn(() => gradStub),
    fillRect: vi.fn(),
    beginPath: vi.fn(),
    closePath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    quadraticCurveTo: vi.fn(),
    bezierCurveTo: vi.fn(),
    arc: vi.fn(),
    ellipse: vi.fn(),
    fill: vi.fn(),
    stroke: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
  };

  const makeEl = (tag: string): FakeElement => {
    const el: FakeElement = {
      tagName: tag.toUpperCase(),
      style: { cssText: "" },
      textContent: null,
      width: 0,
      height: 0,
      clientWidth: 320,
      clientHeight: 240,
      removed: false,
      remove: () => {
        el.removed = true;
        const idx = children.indexOf(el);
        if (idx >= 0) children.splice(idx, 1);
      },
      ...(tag === "canvas"
        ? {
            getContext: (kind: string) => {
              if (kind === "webgl2") return null;
              if (kind === "2d" && options.has2d) return ctx2dMock;
              return null;
            },
          }
        : {}),
    };
    return el;
  };

  const container = {
    append: (...nodes: FakeElement[]) => {
      children.push(...nodes);
    },
  } as unknown as HTMLElement;

  vi.stubGlobal("document", {
    hidden: false,
    createElement: (tag: string) => makeEl(tag),
  });
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal(
    "IntersectionObserver",
    class {
      observe = vi.fn();
      disconnect = vi.fn();
    },
  );
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    rafCallbacks.push(cb);
    return rafCallbacks.length;
  });
  vi.stubGlobal("cancelAnimationFrame", vi.fn());

  return { container, children, rafCallbacks, ctx2dMock };
}

describe("createAvatarPlayer 2D canvas fallback", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("falls back to animated 2D canvas rendering when WebGL2 is unavailable", () => {
    const { container, children, rafCallbacks, ctx2dMock } = setupDomHarness({ has2d: true });

    const player = createAvatarPlayer(container, { showGloss: true, avatar: 1 });
    expect(children.map((c) => c.tagName)).toEqual(["CANVAS", "DIV"]);
    expect(rafCallbacks.length).toBeGreaterThan(0);

    player.load([{ gloss: "THANK-YOU", start: 0.2, duration: 1.0 }]);
    player.tick(0.5);
    const frameCb = rafCallbacks[0]!;
    frameCb(performance.now() + 20);

    expect(ctx2dMock.fillRect).toHaveBeenCalled();
    expect(ctx2dMock.arc).toHaveBeenCalled();
    expect(children[1]?.textContent).toBe("THANK-YOU");

    player.destroy();
    expect(children).toHaveLength(0);
  });

  it("uses crisp 2D renderer directly when renderMode is '2d'", () => {
    const { container, children, rafCallbacks, ctx2dMock } = setupDomHarness({ has2d: true });

    const player = createAvatarPlayer(container, { showGloss: true, avatar: 1, renderMode: "2d" });
    expect(children.map((c) => c.tagName)).toEqual(["CANVAS", "DIV"]);
    player.load([{ gloss: "FEVER", start: 0.1, duration: 0.8 }]);
    player.tick(0.3);
    rafCallbacks[0]!(performance.now() + 20);

    expect(ctx2dMock.fillRect).toHaveBeenCalled();
    expect(children[1]?.textContent).toBe("FEVER");
    player.destroy();
  });

  it("removes both canvas and label when both WebGL2 and 2D contexts fail", () => {
    const { container, children } = setupDomHarness({ has2d: false });

    const player = createAvatarPlayer(container, { showGloss: true });
    expect(children).toHaveLength(1);
    expect(children[0]?.tagName).toBe("P");

    player.destroy();
    expect(children).toHaveLength(0);
  });
});
