import { describe, it, expect } from "vitest";
import { anchorAt, anchorScrollDelta, fitZoom, pinchZoom, stepZoom } from "../src/viewport";

describe("stepZoom", () => {
  it("整档之间按 25% 走,并夹在 50% - 200%", () => {
    expect(stepZoom(1, 1)).toBe(1.25);
    expect(stepZoom(1, -1)).toBe(0.75);
    expect(stepZoom(2, 1)).toBe(2);
    expect(stepZoom(0.5, -1)).toBe(0.5);
  });

  it("非整档值(双指缩放 / 适应宽度)走到相邻整档", () => {
    expect(stepZoom(0.83, 1)).toBe(1);
    expect(stepZoom(0.83, -1)).toBe(0.75);
  });
});

describe("fitZoom / pinchZoom", () => {
  it("适应宽度后页面不超出视口;极窄时有下限", () => {
    expect(fitZoom(820) * 880).toBeLessThanOrEqual(820);
    expect(fitZoom(820)).toBeCloseTo(0.9, 1);
    expect(fitZoom(100)).toBe(0.3);
  });

  it("双指缩放夹在上下限内;分屏时下限放宽到适应宽度", () => {
    expect(pinchZoom(1, 1.5, 0.9)).toBe(1.5);
    expect(pinchZoom(1, 5, 0.9)).toBe(2);
    expect(pinchZoom(1, 0.1, 0.9)).toBe(0.5);
    expect(pinchZoom(1, 0.1, 0.4)).toBe(0.4);
  });
});

describe("缩放锚点", () => {
  const pages = [
    { left: 10, top: 0, width: 100, height: 200 },
    { left: 10, top: 230, width: 100, height: 200 },
  ];

  it("记录手指落在哪一页的什么位置,缩放后滚回手指下方", () => {
    const anchor = anchorAt(pages, 60, 330)!;
    expect(anchor).toMatchObject({ pageIndex: 1, fx: 0.5, fy: 0.5 });
    // 放大一倍后第 2 页的新位置
    const zoomed = { left: 0, top: 430, width: 200, height: 400 };
    expect(anchorScrollDelta(anchor, zoomed)).toEqual({ dx: 40, dy: 300 });
  });

  it("落在页间空隙取最近的一页;没有页面返回 null", () => {
    expect(anchorAt(pages, 60, 205)?.pageIndex).toBe(0);
    expect(anchorAt(pages, 60, 226)?.pageIndex).toBe(1);
    expect(anchorAt([], 60, 100)).toBeNull();
  });
});
