import "@testing-library/jest-dom/vitest";

// jsdom 没实现 Object URL 一族;组件里预览图的建/销毁都依赖它,这里补最小桩
if (typeof URL.createObjectURL !== "function") {
  let objectUrlSeq = 0;
  URL.createObjectURL = () => `blob:jsdom-${++objectUrlSeq}`;
}
if (typeof URL.revokeObjectURL !== "function") {
  URL.revokeObjectURL = () => undefined;
}

// jsdom 没有 PointerEvent:Testing Library 会退化成普通 Event 并丢掉 pointerId 等字段
if (typeof window.PointerEvent !== "function") {
  class PointerEventStub extends MouseEvent {
    readonly pointerId: number;
    readonly pointerType: string;
    readonly isPrimary: boolean;
    constructor(type: string, init: PointerEventInit = {}) {
      super(type, init);
      this.pointerId = init.pointerId ?? 0;
      this.pointerType = init.pointerType ?? "";
      this.isPrimary = init.isPrimary ?? false;
    }
  }
  window.PointerEvent = PointerEventStub as unknown as typeof PointerEvent;
}
if (typeof Element.prototype.setPointerCapture !== "function") {
  Element.prototype.setPointerCapture = () => undefined;
}

// jsdom 没有布局,也就没有 scrollIntoView
if (typeof Element.prototype.scrollIntoView !== "function") {
  Element.prototype.scrollIntoView = () => undefined;
}
