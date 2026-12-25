import { forwardRef, useEffect, useRef, useState } from "react";
import { Stage, Layer, Rect, Group, Label, Tag, Text, Transformer } from "react-konva";
import Konva from "konva";
import type { EditorRegion, PageInfo, Selection } from "../types";
import { MIN_REGION_SIZE_PT } from "../editorState";
import { COARSE_POINTER, matchesMedia } from "../hooks/useInputMode";
import { PAGE_BASE_WIDTH } from "../viewport";

// Why 平板降低叠加层像素比:iPad Safari 的画布总内存有上限,超出后画布直接变空白;
// 这一层只画框和题号,1.5 倍已经足够清晰(试卷本身是 <img>,不受影响)
if (matchesMedia(COARSE_POINTER)) {
  Konva.pixelRatio = Math.min(window.devicePixelRatio || 1, 1.5);
}

/** 移动超过这个距离(px)才算拖拽,避免"手抖点击"移动区域;手指比鼠标抖得多。 */
const DRAG_DISTANCE = { mouse: 3, touch: 8 };

/** 触控时框的边长(px)小于此值就不显示该边中点的手柄,给"拖动整个框"留出位置。 */
const TOUCH_MID_ANCHOR_MIN = 90;

const CORNER_ANCHORS = ["top-left", "top-right", "bottom-left", "bottom-right"];
const HORIZONTAL_EDGE_ANCHORS = ["top-center", "bottom-center"];
const VERTICAL_EDGE_ANCHORS = ["middle-left", "middle-right"];

/** 画布上一个可交互区域的展示信息(由 App 从题目列表推导)。 */
export interface CanvasRegion {
  region: EditorRegion;
  questionId: string;
  /** 题目在列表中的下标(题号 = 下标 + 1,颜色也由它决定)。 */
  questionIndex: number;
  /** 该区域是题目内的第几段(0 起);>0 时label 带"·n"后缀。 */
  regionIndex: number;
  color: string;
}

interface Props {
  page: PageInfo;
  zoom: number;
  regions: CanvasRegion[];
  selection: Selection | null;
  /** "追加画框"模式(按住 Shift,或触控点了「补区域」):区域层放行事件,任意位置都可画框。 */
  appendMode: boolean;
  /** "移动"模式:单指滑动翻页,只能点选,不能画框或拖动框。 */
  panMode: boolean;
  /** 触控界面:放大手柄与拖拽判定距离。 */
  touchUI: boolean;
  /** 画完一个新框(pt 坐标,已归一);append=true 表示追加到当前选中题。 */
  onDrawRegion: (
    rect: { page: number; x1: number; y1: number; x2: number; y2: number },
    append: boolean,
  ) => void;
  onSelectRegion: (selection: Selection) => void;
  onDeselect: () => void;
  /** 移动/缩放手势结束,提交区域的最终几何(pt 坐标)。 */
  onRegionCommit: (
    regionId: string,
    rect: { x1: number; y1: number; x2: number; y2: number },
  ) => void;
}

interface Draft {
  append: boolean;
  pointerId: number;
  /** 是否手写笔:书写时手掌会碰到屏幕,不能因此打断。 */
  pen: boolean;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

/**
 * 单页 PDF + Konva 叠加层:框选交互的主战场。
 *
 * 交互模型:
 * - 空白处拖拽 = 画新框(一道新题);追加模式下拖拽 = 给选中题追加区域
 * - 单击区域 = 选中;拖动 = 移动;8 个手柄 = 缩放(Transformer)
 * - 单击空白(位移 < 最小框)= 取消选中
 * - 第二根手指落下 = 放弃进行中的画框 / 拖动 / 缩放,交给 `useCanvasViewport` 处理双指手势
 * - 删除 / 微调在 App 层处理(需要跨页状态)
 *
 * Konva 层只在页面接近可视区时挂载:每页约占几十 MB 画布内存,页数一多平板会吃不消。
 *
 * 用 `forwardRef` 暴露外层 DOM,方便题目面板点击后 `scrollIntoView`。
 */
const PageCanvas = forwardRef<HTMLDivElement, Props>(function PageCanvas(
  {
    page,
    zoom,
    regions,
    selection,
    appendMode,
    panMode,
    touchUI,
    onDrawRegion,
    onSelectRegion,
    onDeselect,
    onRegionCommit,
  },
  ref,
) {
  const displayWidth = PAGE_BASE_WIDTH * zoom;
  const displayHeight = displayWidth * (page.height / page.width);
  const pdfToDisplay = displayWidth / page.width;

  const stageRef = useRef<Konva.Stage>(null);
  const transformerRef = useRef<Konva.Transformer>(null);
  const groupRefs = useRef<Map<string, Konva.Group>>(new Map());

  const [draft, setDraftState] = useState<Draft | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const stopDraftRef = useRef<(() => void) | null>(null);
  // 双指手势打断了 Konva 的拖动 / 缩放 / 点按:随后的 end 事件要丢弃而不是提交
  const interruptedRef = useRef(false);
  // 手势回调经 ref 转发,window 级监听器总能读到最新的 props
  const callbacksRef = useRef({ onDrawRegion, onDeselect });
  callbacksRef.current = { onDrawRegion, onDeselect };
  const geomRef = useRef({ displayWidth, displayHeight, pdfToDisplay, pageIndex: page.index });
  geomRef.current = { displayWidth, displayHeight, pdfToDisplay, pageIndex: page.index };

  const setDraft = (d: Draft | null) => {
    draftRef.current = d;
    setDraftState(d);
  };

  const surfaceRef = useRef<HTMLDivElement>(null);
  const [nearViewport, setNearViewport] = useState(typeof IntersectionObserver === "undefined");
  useEffect(() => {
    const surface = surfaceRef.current;
    if (!surface || typeof IntersectionObserver === "undefined") return;
    const observer = new IntersectionObserver(
      (entries) => setNearViewport(entries[entries.length - 1].isIntersecting),
      { root: surface.closest(".canvas-scroll"), rootMargin: "50% 0px" },
    );
    observer.observe(surface);
    return () => observer.disconnect();
  }, []);

  // Transformer 跟随选中区域(选中区域不在本页时脱钩)
  const selectedRegionId =
    selection && regions.some((v) => v.region.id === selection.regionId)
      ? selection.regionId
      : null;
  useEffect(() => {
    const transformer = transformerRef.current;
    if (!transformer) return;
    const node = selectedRegionId ? groupRefs.current.get(selectedRegionId) : null;
    transformer.nodes(node ? [node] : []);
    transformer.getLayer()?.batchDraw();
  }, [selectedRegionId, regions, nearViewport]);

  // 第二根手指落下:放弃进行中的单指操作
  useEffect(() => {
    if (!nearViewport) return;
    // 新的一次操作开始(鼠标 / 第一根手指 / 笔)就解除"被打断"状态
    const onPointerDown = (e: PointerEvent) => {
      if (e.isPrimary) interruptedRef.current = false;
    };
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length < 2 || draftRef.current?.pen) return;
      interruptedRef.current = true;
      stopDraftRef.current?.();
      transformerRef.current?.stopTransform();
      groupRefs.current.forEach((group) => group.stopDrag());
    };
    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("touchstart", onTouchStart, true);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("touchstart", onTouchStart, true);
    };
  }, [nearViewport]);

  useEffect(() => () => stopDraftRef.current?.(), []);

  /**
   * 开始画框。手势期间在 window 上监听,指针滑出页面也能继续 / 正常结束。
   *
   * Why 用 Pointer 事件:鼠标、手指、手写笔走同一条路径。
   */
  const handleStagePointerDown = (evt: Konva.KonvaEventObject<PointerEvent>) => {
    const stage = evt.target.getStage();
    if (panMode || !stage || evt.target !== stage) return;
    const down = evt.evt;
    if (down.button !== 0 || !down.isPrimary) return;
    stopDraftRef.current?.();

    const container = stage.container();
    // 每次重新取位置:画框途中页面可能被滚轮滚动
    const toLocal = (ev: PointerEvent) => {
      const box = container.getBoundingClientRect();
      const { displayWidth: w, displayHeight: h } = geomRef.current;
      return { x: clamp(ev.clientX - box.left, 0, w), y: clamp(ev.clientY - box.top, 0, h) };
    };

    const stop = () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleUp);
      window.removeEventListener("pointercancel", handleCancel);
      stopDraftRef.current = null;
      setDraft(null);
    };
    const handleMove = (ev: PointerEvent) => {
      const current = draftRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;
      const p = toLocal(ev);
      setDraft({ ...current, x1: p.x, y1: p.y });
    };
    const handleCancel = (ev: PointerEvent) => {
      if (ev.pointerId === draftRef.current?.pointerId) stop();
    };
    const handleUp = (ev: PointerEvent) => {
      const current = draftRef.current;
      if (!current || ev.pointerId !== current.pointerId) return;
      stop();
      const { pdfToDisplay: s, pageIndex } = geomRef.current;
      const minPx = MIN_REGION_SIZE_PT * s;
      if (Math.abs(current.x1 - current.x0) < minPx || Math.abs(current.y1 - current.y0) < minPx) {
        // 位移太小视为"点击空白" → 取消选中
        callbacksRef.current.onDeselect();
        return;
      }
      callbacksRef.current.onDrawRegion(
        {
          page: pageIndex,
          x1: Math.min(current.x0, current.x1) / s,
          y1: Math.min(current.y0, current.y1) / s,
          x2: Math.max(current.x0, current.x1) / s,
          y2: Math.max(current.y0, current.y1) / s,
        },
        current.append,
      );
    };

    const p = toLocal(down);
    setDraft({
      append: down.shiftKey || appendMode,
      pointerId: down.pointerId,
      pen: down.pointerType === "pen",
      x0: p.x,
      y0: p.y,
      x1: p.x,
      y1: p.y,
    });
    stopDraftRef.current = stop;
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleUp);
    window.addEventListener("pointercancel", handleCancel);
  };

  /** 被双指手势打断时,把节点还原到手势前的几何。 */
  const restoreNode = (group: Konva.Group, r: EditorRegion) => {
    group.position({ x: r.x1 * pdfToDisplay, y: r.y1 * pdfToDisplay });
    group.scale({ x: 1, y: 1 });
    group.getLayer()?.batchDraw();
  };

  /** 手势结束后从 Konva 节点读回最终几何(考虑 Transformer 留下的 scale)并提交。 */
  const commitFromNode = (group: Konva.Group, region: EditorRegion) => {
    if (interruptedRef.current) {
      restoreNode(group, region);
      return;
    }
    const rectNode = group.findOne<Konva.Rect>(".region-rect");
    if (!rectNode) return;
    const w = rectNode.width() * group.scaleX();
    const h = rectNode.height() * group.scaleY();
    group.scaleX(1);
    group.scaleY(1);
    const x1 = clamp(group.x(), 0, displayWidth);
    const y1 = clamp(group.y(), 0, displayHeight);
    const x2 = clamp(group.x() + w, 0, displayWidth);
    const y2 = clamp(group.y() + h, 0, displayHeight);
    onRegionCommit(region.id, {
      x1: x1 / pdfToDisplay,
      y1: y1 / pdfToDisplay,
      x2: x2 / pdfToDisplay,
      y2: y2 / pdfToDisplay,
    });
  };

  const selectedRegion = regions.find((v) => v.region.id === selectedRegionId)?.region;
  const enabledAnchors = [...CORNER_ANCHORS];
  if (
    !touchUI ||
    (selectedRegion &&
      (selectedRegion.x2 - selectedRegion.x1) * pdfToDisplay >= TOUCH_MID_ANCHOR_MIN)
  ) {
    enabledAnchors.push(...HORIZONTAL_EDGE_ANCHORS);
  }
  if (
    !touchUI ||
    (selectedRegion &&
      (selectedRegion.y2 - selectedRegion.y1) * pdfToDisplay >= TOUCH_MID_ANCHOR_MIN)
  ) {
    enabledAnchors.push(...VERTICAL_EDGE_ANCHORS);
  }

  return (
    <div ref={ref} className="page-canvas" data-page={page.index}>
      <div className="page-canvas-head">
        <span className="page-canvas-no">第 {page.index + 1} 页</span>
      </div>
      <div
        ref={surfaceRef}
        className={
          "page-canvas-stage" +
          (appendMode ? " append-mode" : "") +
          (panMode ? " pan-mode" : "")
        }
        style={{ width: displayWidth, height: displayHeight }}
      >
        <img
          className="page-canvas-img"
          src={page.image_url}
          alt={`第 ${page.index + 1} 页`}
          style={{ width: displayWidth, height: displayHeight }}
          draggable={false}
        />
        {nearViewport && (
          <Stage
            ref={stageRef}
            width={displayWidth}
            height={displayHeight}
            onPointerDown={handleStagePointerDown}
            onTap={(e) => {
              // 框选模式下"点空白"已由画框逻辑处理
              if (panMode && e.target === e.target.getStage()) onDeselect();
            }}
            className="page-canvas-overlay"
          >
            <Layer>
              {regions.map((view) => {
                const r = view.region;
                const isSelected = selection?.regionId === r.id;
                const x = r.x1 * pdfToDisplay;
                const y = r.y1 * pdfToDisplay;
                const w = (r.x2 - r.x1) * pdfToDisplay;
                const h = (r.y2 - r.y1) * pdfToDisplay;
                const label =
                  view.regionIndex === 0
                    ? `${view.questionIndex + 1}`
                    : `${view.questionIndex + 1} · ${view.regionIndex + 1}`;
                return (
                  <Group
                    key={r.id}
                    name="region-group"
                    ref={(node) => {
                      if (node) groupRefs.current.set(r.id, node);
                      else groupRefs.current.delete(r.id);
                    }}
                    x={x}
                    y={y}
                    draggable={!appendMode && !panMode}
                    listening={!appendMode}
                    dragDistance={touchUI ? DRAG_DISTANCE.touch : DRAG_DISTANCE.mouse}
                    dragBoundFunc={(pos) => ({
                      x: clamp(pos.x, 0, displayWidth - w),
                      y: clamp(pos.y, 0, displayHeight - h),
                    })}
                    onMouseDown={(e) => {
                      if (e.evt.button !== 0) return;
                      e.cancelBubble = true;
                      onSelectRegion({ questionId: view.questionId, regionId: r.id });
                    }}
                    onTap={(e) => {
                      e.cancelBubble = true;
                      if (interruptedRef.current) return;
                      onSelectRegion({ questionId: view.questionId, regionId: r.id });
                    }}
                    // 手指直接拖动未选中的框不会触发 tap,在这里补上选中
                    onDragStart={() =>
                      onSelectRegion({ questionId: view.questionId, regionId: r.id })
                    }
                    onDragEnd={(e) => commitFromNode(e.target as Konva.Group, r)}
                    onTransformEnd={(e) => commitFromNode(e.target as Konva.Group, r)}
                    onMouseEnter={(e) => {
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = "move";
                    }}
                    onMouseLeave={(e) => {
                      const container = e.target.getStage()?.container();
                      if (container) container.style.cursor = "";
                    }}
                  >
                    <Rect
                      name="region-rect"
                      // 移动模式下手指从框上划过也要能滚动页面
                      preventDefault={!panMode}
                      width={w}
                      height={h}
                      fill={view.color + (isSelected ? "3d" : "21")}
                      stroke={view.color}
                      strokeWidth={isSelected ? 2 : 1.4}
                      strokeScaleEnabled={false}
                      cornerRadius={2}
                    />
                    <Label x={0} y={0} listening={false}>
                      <Tag fill={view.color} cornerRadius={[2, 0, 4, 0]} opacity={0.92} />
                      <Text
                        text={label}
                        fontSize={12}
                        fontStyle="bold"
                        fill="#ffffff"
                        padding={4}
                      />
                    </Label>
                  </Group>
                );
              })}

              {/* 正在拖拽的画框草稿 */}
              {draft && (
                <Rect
                  x={Math.min(draft.x0, draft.x1)}
                  y={Math.min(draft.y0, draft.y1)}
                  width={Math.abs(draft.x1 - draft.x0)}
                  height={Math.abs(draft.y1 - draft.y0)}
                  stroke={draft.append ? "#a855f7" : "#3b82f6"}
                  strokeWidth={1.5}
                  dash={[6, 4]}
                  fill={draft.append ? "#a855f71a" : "#3b82f61a"}
                  listening={false}
                />
              )}

              <Transformer
                ref={transformerRef}
                rotateEnabled={false}
                keepRatio={false}
                ignoreStroke
                resizeEnabled={!panMode}
                enabledAnchors={enabledAnchors}
                anchorSize={touchUI ? 14 : 9}
                anchorStyleFunc={
                  touchUI ? (anchor: Konva.Rect) => anchor.hitStrokeWidth(28) : undefined
                }
                anchorCornerRadius={2}
                anchorStroke="#3b82f6"
                anchorFill="#ffffff"
                borderStroke="#3b82f6"
                borderDash={[4, 3]}
                boundBoxFunc={(oldBox, newBox) => {
                  const minPx = 8;
                  if (newBox.width < minPx || newBox.height < minPx) return oldBox;
                  if (
                    newBox.x < -0.5 ||
                    newBox.y < -0.5 ||
                    newBox.x + newBox.width > displayWidth + 0.5 ||
                    newBox.y + newBox.height > displayHeight + 0.5
                  ) {
                    return oldBox;
                  }
                  return newBox;
                }}
              />
            </Layer>
          </Stage>
        )}
      </div>
    </div>
  );
});

export default PageCanvas;
