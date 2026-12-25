/** 画布视口的纯计算:缩放档位、适应宽度、缩放锚点。与 DOM / React 无关,便于单测。 */

/** 画布基准宽度(zoom=1 时页面显示宽度,px)。 */
export const PAGE_BASE_WIDTH = 880;

export const ZOOM_MIN = 0.5;
export const ZOOM_MAX = 2;
const ZOOM_STEP = 0.25;

/** 「适应宽度」允许小于 ZOOM_MIN:平板分屏时画布可能只有三四百 px。 */
const FIT_ZOOM_MIN = 0.3;
/** 「适应宽度」时页面左右各留的空隙(px)。 */
const FIT_GUTTER = 12;

/** 缩放按钮:从任意值(双指缩放 / 适应宽度会产生非整档值)走到相邻的 25% 整档。 */
export function stepZoom(zoom: number, direction: 1 | -1): number {
  const steps = zoom / ZOOM_STEP;
  const next = direction === 1 ? Math.floor(steps + 1e-6) + 1 : Math.ceil(steps - 1e-6) - 1;
  return Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, next * ZOOM_STEP));
}

/** 让页面宽度刚好放进视口的缩放值。 */
export function fitZoom(viewportWidth: number): number {
  const zoom = (viewportWidth - FIT_GUTTER * 2) / PAGE_BASE_WIDTH;
  return Math.max(FIT_ZOOM_MIN, Math.min(ZOOM_MAX, zoom));
}

/** 双指缩放的目标值;下限放宽到「适应宽度」,否则分屏时一捏合就被弹回 50%。 */
export function pinchZoom(startZoom: number, scale: number, fit: number): number {
  return Math.max(Math.min(ZOOM_MIN, fit), Math.min(ZOOM_MAX, startZoom * scale));
}

interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** 缩放锚点:屏幕上的一个点,以及它落在第几页的什么相对位置。 */
export interface ZoomAnchor {
  pageIndex: number;
  fx: number;
  fy: number;
  clientX: number;
  clientY: number;
}

/**
 * 记录屏幕点 (x, y) 对应的页内相对位置;落在页间空隙时取纵向最近的一页。
 *
 * Why 按页记录:页标题与页间距不随缩放变化,按整体内容等比换算会越往后偏得越多。
 */
export function anchorAt(pages: Box[], x: number, y: number): ZoomAnchor | null {
  let best = -1;
  let bestDistance = Infinity;
  pages.forEach((p, i) => {
    const distance = Math.max(p.top - y, y - (p.top + p.height), 0);
    if (distance < bestDistance) {
      best = i;
      bestDistance = distance;
    }
  });
  if (best === -1) return null;
  const page = pages[best];
  if (page.width <= 0 || page.height <= 0) return null;
  return {
    pageIndex: best,
    fx: (x - page.left) / page.width,
    fy: (y - page.top) / page.height,
    clientX: x,
    clientY: y,
  };
}

/** 缩放后让锚点回到原来的屏幕位置,需要追加的滚动量。 */
export function anchorScrollDelta(anchor: ZoomAnchor, page: Box): { dx: number; dy: number } {
  return {
    dx: page.left + anchor.fx * page.width - anchor.clientX,
    dy: page.top + anchor.fy * page.height - anchor.clientY,
  };
}
