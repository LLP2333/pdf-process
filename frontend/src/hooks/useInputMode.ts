import { useEffect, useState } from "react";

/** jsdom 与极老的 WebView 没有 matchMedia,按"不匹配"处理。 */
export function matchesMedia(query: string): boolean {
  return typeof window.matchMedia === "function" && window.matchMedia(query).matches;
}

/** 主输入是手指 / 手写笔的设备(平板、手机)。 */
export const COARSE_POINTER = "(pointer: coarse)";

/** 订阅一条媒体查询。 */
export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() => matchesMedia(query));
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mql = window.matchMedia(query);
    const update = () => setMatches(mql.matches);
    update();
    mql.addEventListener("change", update);
    return () => mql.removeEventListener("change", update);
  }, [query]);
  return matches;
}

/**
 * 是否启用触控界面(大按钮、选区操作条、框选 / 移动切换)。
 *
 * 平板打开即启用。触屏笔记本、教室一体机的主输入可能报告为鼠标,
 * 所以第一次用手指或笔操作后再切换;切换后不再切回,避免界面来回跳。
 */
export function useTouchUI(): boolean {
  const [touch, setTouch] = useState(() => matchesMedia(COARSE_POINTER));
  useEffect(() => {
    if (touch) return;
    let timer: number | undefined;
    const onPointerEnd = (e: PointerEvent) => {
      if (e.pointerType !== "touch" && e.pointerType !== "pen") return;
      // Why 延后:等本次点按的 click 派发完再变布局,否则按钮会从手指下移走
      timer = window.setTimeout(() => setTouch(true));
    };
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
    };
  }, [touch]);
  return touch;
}
