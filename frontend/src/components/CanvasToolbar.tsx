import { ZOOM_MAX, ZOOM_MIN } from "../viewport";

/** 画布工具:框选(单指 / 鼠标画框)或移动(单指滑动翻页)。 */
export type CanvasTool = "draw" | "pan";

/** 侧栏收成抽屉时,工具条上的开关按钮。 */
interface DrawerToggle {
  open: boolean;
  count: number;
  onToggle: () => void;
}

interface Props {
  touchUI: boolean;
  tool: CanvasTool;
  onToolChange: (tool: CanvasTool) => void;
  zoom: number;
  isFit: boolean;
  onZoomBy: (direction: 1 | -1) => void;
  onZoomToFit: () => void;
  /** 对应侧栏常驻显示时传 null。 */
  docsDrawer: DrawerToggle | null;
  questionsDrawer: DrawerToggle | null;
}

const TOOLS: { tool: CanvasTool; label: string }[] = [
  { tool: "draw", label: "框选" },
  { tool: "pan", label: "移动" },
];

/** 画布工具条:侧栏开关 + 框选 / 移动切换(触控)+ 缩放 + 操作提示。 */
export default function CanvasToolbar({
  touchUI,
  tool,
  onToolChange,
  zoom,
  isFit,
  onZoomBy,
  onZoomToFit,
  docsDrawer,
  questionsDrawer,
}: Props) {
  return (
    <div className="canvas-toolbar">
      {docsDrawer && <DrawerButton label="文档" {...docsDrawer} />}
      {touchUI && (
        <div className="tool-switch" role="group" aria-label="单指操作">
          {TOOLS.map((t) => (
            <button
              key={t.tool}
              className={"tool-btn" + (tool === t.tool ? " on" : "")}
              aria-pressed={tool === t.tool}
              onClick={() => onToolChange(t.tool)}
            >
              {t.label}
            </button>
          ))}
        </div>
      )}
      <div className="zoom-ctl">
        <button
          className="icon-btn"
          onClick={() => onZoomBy(-1)}
          disabled={zoom <= ZOOM_MIN}
          aria-label="缩小"
        >
          −
        </button>
        <span className="zoom-val">{Math.round(zoom * 100)}%</span>
        <button
          className="icon-btn"
          onClick={() => onZoomBy(1)}
          disabled={zoom >= ZOOM_MAX}
          aria-label="放大"
        >
          +
        </button>
        <button
          className={"btn ghost zoom-fit" + (isFit ? " on" : "")}
          aria-pressed={isFit}
          title="让页面宽度适应画布"
          onClick={onZoomToFit}
        >
          适宽
        </button>
      </div>
      {touchUI ? (
        <div className="canvas-hint">
          {tool === "draw" ? "单指画框 · 双指翻页、缩放" : "单指翻页 · 点一下选中框"}
        </div>
      ) : (
        <div className="canvas-hint">
          拖拽 = 框选一题 · <kbd>Shift</kbd>+拖拽 = 给选中题补区域 · <kbd>Delete</kbd> = 删除 ·
          方向键 = 微调
        </div>
      )}
      {questionsDrawer && <DrawerButton label="题目" {...questionsDrawer} />}
    </div>
  );
}

function DrawerButton({ label, open, count, onToggle }: DrawerToggle & { label: string }) {
  return (
    <button
      className={"btn ghost drawer-btn" + (open ? " on" : "")}
      aria-expanded={open}
      onClick={onToggle}
    >
      {label}
      <span className="drawer-btn-count">{count}</span>
    </button>
  );
}
