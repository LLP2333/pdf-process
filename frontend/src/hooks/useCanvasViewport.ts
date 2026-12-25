import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { anchorAt, anchorScrollDelta, fitZoom, pinchZoom, stepZoom, type ZoomAnchor } from "../viewport";

/** 用户选择的缩放:具体数值,或始终适应画布宽度(旋转屏幕、开合侧栏后自动重算)。 */
type ZoomPref = number | "fit";

/** 两指间距变化超过这个比例才算缩放,否则当作平移,避免双指滚动时页面忽大忽小。 */
const PINCH_THRESHOLD = 0.08;

interface TwoFingers {
  x: number;
  y: number;
  distance: number;
}

interface Gesture {
  mode: "pan" | "zoom";
  start: TwoFingers;
  scrollLeft: number;
  scrollTop: number;
  /** 以下仅缩放阶段使用。 */
  startZoom: number;
  anchor: ZoomAnchor | null;
  targetZoom: number;
}

/**
 * 画布视口:缩放值、适应宽度,以及双指平移 / 缩放手势。
 *
 * Why 自己处理双指:框选模式下单指要留给画框,页面必须关掉浏览器的触摸滚动
 * (`touch-action: none`),双指滚动也随之失效;而放开浏览器自带的双指缩放
 * 会把顶栏和侧栏一起放大。
 *
 * 缩放过程只改 CSS transform,松手后才更新 `zoom` 重绘 Konva 画布,保证跟手。
 */
export function useCanvasViewport(startFitted: boolean) {
  const [scrollEl, setScrollEl] = useState<HTMLDivElement | null>(null);
  const pagesRef = useRef<HTMLDivElement>(null);
  const [pref, setPref] = useState<ZoomPref>(startFitted ? "fit" : 1);
  const [fit, setFit] = useState(1);
  const zoom = pref === "fit" ? fit : pref;

  const anchorRef = useRef<ZoomAnchor | null>(null);
  const latestRef = useRef({ zoom, fit });
  latestRef.current = { zoom, fit };

  const pageBoxes = () =>
    Array.from(pagesRef.current?.querySelectorAll(".page-canvas-stage") ?? []).map((el) =>
      el.getBoundingClientRect(),
    );

  /** 以画布视口中心为锚点,保证缩放后仍看着同一处内容。 */
  const anchorCenter = useCallback(() => {
    if (!scrollEl) return;
    const box = scrollEl.getBoundingClientRect();
    anchorRef.current = anchorAt(pageBoxes(), box.left + box.width / 2, box.top + box.height / 2);
  }, [scrollEl]);

  /** 撤掉缩放过程中的 transform,并把锚点滚回手指 / 视口中心所在位置。 */
  const settle = useCallback(() => {
    if (pagesRef.current) pagesRef.current.style.transform = "";
    const anchor = anchorRef.current;
    anchorRef.current = null;
    if (!anchor || !scrollEl) return;
    const page = pageBoxes()[anchor.pageIndex];
    if (!page) return;
    const { dx, dy } = anchorScrollDelta(anchor, page);
    scrollEl.scrollLeft += dx;
    scrollEl.scrollTop += dy;
  }, [scrollEl]);

  useLayoutEffect(settle, [zoom, settle]);

  // 适应宽度:首次在绘制前量好,之后随画布宽度变化
  useLayoutEffect(() => {
    if (!scrollEl) return;
    setFit(fitZoom(scrollEl.clientWidth));
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(() => {
      const next = fitZoom(scrollEl.clientWidth);
      if (next === latestRef.current.fit) return;
      anchorCenter();
      setFit(next);
    });
    observer.observe(scrollEl);
    return () => observer.disconnect();
  }, [scrollEl, anchorCenter]);

  useEffect(() => {
    if (!scrollEl) return;
    let gesture: Gesture | null = null;
    let penDown = false;

    const fingersOf = (e: TouchEvent): TwoFingers | null => {
      const inside = Array.from(e.touches).filter((t) => scrollEl.contains(t.target as Node));
      if (inside.length < 2) return null;
      const [a, b] = inside;
      return {
        x: (a.clientX + b.clientX) / 2,
        y: (a.clientY + b.clientY) / 2,
        distance: Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY),
      };
    };

    const onTouchStart = (e: TouchEvent) => {
      // 手写笔书写时手掌常会碰到屏幕,不能当成双指
      if (penDown) return;
      const fingers = fingersOf(e);
      // 不可取消 = 浏览器已经在单指滚动,此时接管不了
      if (!fingers || !e.cancelable) return;
      e.preventDefault();
      // 第二根手指不再交给 Konva,否则会被当成同时拖两个框
      e.stopPropagation();
      if (gesture) return;
      gesture = {
        mode: "pan",
        start: fingers,
        scrollLeft: scrollEl.scrollLeft,
        scrollTop: scrollEl.scrollTop,
        startZoom: latestRef.current.zoom,
        anchor: null,
        targetZoom: latestRef.current.zoom,
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      if (!gesture) return;
      e.stopPropagation();
      if (e.cancelable) e.preventDefault();
      const fingers = fingersOf(e);
      const pages = pagesRef.current;
      if (!fingers || !pages) return;

      if (gesture.mode === "pan") {
        const ratio = fingers.distance / Math.max(1, gesture.start.distance);
        if (Math.abs(ratio - 1) <= PINCH_THRESHOLD) {
          scrollEl.scrollLeft = gesture.scrollLeft - (fingers.x - gesture.start.x);
          scrollEl.scrollTop = gesture.scrollTop - (fingers.y - gesture.start.y);
          return;
        }
        // 转为缩放:以当前两指重新起算,避免阈值造成的跳变
        const box = pages.getBoundingClientRect();
        pages.style.transformOrigin = `${fingers.x - box.left}px ${fingers.y - box.top}px`;
        gesture.mode = "zoom";
        gesture.start = fingers;
        gesture.anchor = anchorAt(pageBoxes(), fingers.x, fingers.y);
      }

      const { start, startZoom, anchor } = gesture;
      gesture.targetZoom = pinchZoom(
        startZoom,
        fingers.distance / Math.max(1, start.distance),
        latestRef.current.fit,
      );
      if (anchor) gesture.anchor = { ...anchor, clientX: fingers.x, clientY: fingers.y };
      pages.style.transform =
        `translate(${fingers.x - start.x}px, ${fingers.y - start.y}px) ` +
        `scale(${gesture.targetZoom / startZoom})`;
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (!gesture || fingersOf(e)) return;
      const ended = gesture;
      gesture = null;
      if (ended.mode !== "zoom") return;
      anchorRef.current = ended.anchor;
      // 缩放值没变(例如已到上限)就不会触发重渲染,这里直接收尾
      if (ended.targetZoom === latestRef.current.zoom) settle();
      else setPref(ended.targetZoom);
    };

    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === "pen") penDown = true;
    };
    const onPointerEnd = (e: PointerEvent) => {
      if (e.pointerType === "pen") penDown = false;
    };

    const active = { capture: true, passive: false } as const;
    scrollEl.addEventListener("touchstart", onTouchStart, active);
    scrollEl.addEventListener("touchmove", onTouchMove, active);
    window.addEventListener("touchend", onTouchEnd, true);
    window.addEventListener("touchcancel", onTouchEnd, true);
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    return () => {
      scrollEl.removeEventListener("touchstart", onTouchStart, active);
      scrollEl.removeEventListener("touchmove", onTouchMove, active);
      window.removeEventListener("touchend", onTouchEnd, true);
      window.removeEventListener("touchcancel", onTouchEnd, true);
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
    };
  }, [scrollEl, settle]);

  const zoomBy = useCallback(
    (direction: 1 | -1) => {
      anchorCenter();
      setPref(stepZoom(latestRef.current.zoom, direction));
    },
    [anchorCenter],
  );

  const zoomToFit = useCallback(() => {
    anchorCenter();
    setPref("fit");
  }, [anchorCenter]);

  return { scrollRef: setScrollEl, pagesRef, zoom, isFit: pref === "fit", zoomBy, zoomToFit };
}
