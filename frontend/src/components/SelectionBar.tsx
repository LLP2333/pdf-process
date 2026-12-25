import { useEffect, useRef } from "react";

interface Props {
  /** 选中题的题号(1 起)。 */
  questionNo: number;
  /** 选中的是该题第几块区域(1 起)/ 共几块。 */
  regionNo: number;
  regionCount: number;
  /** 正在等待用户画"补充区域"。 */
  appendArmed: boolean;
  onAppendToggle: () => void;
  /** 微调一步(单位 pt);长按期间高频触发。 */
  onNudge: (dx: number, dy: number) => void;
  /** 一次微调结束(松手),用于把整次长按合并成一步撤销。 */
  onNudgeEnd: () => void;
  onDelete: () => void;
  onClose: () => void;
}

const NUDGE_BUTTONS = [
  { label: "左移", icon: "←", dx: -1, dy: 0 },
  { label: "上移", icon: "↑", dx: 0, dy: -1 },
  { label: "下移", icon: "↓", dx: 0, dy: 1 },
  { label: "右移", icon: "→", dx: 1, dy: 0 },
];

/** 长按多久后开始连续微调 / 连续微调的间隔(ms)。 */
const REPEAT_DELAY = 350;
const REPEAT_INTERVAL = 50;

/**
 * 选中框的操作条,仅触控界面显示。
 *
 * 平板没有键盘,这里提供电脑端快捷键的等价操作:
 * 方向键 → 微调按钮,Shift+拖拽 → 「补区域」,Delete → 「删除」,Esc → 关闭。
 */
export default function SelectionBar({
  questionNo,
  regionNo,
  regionCount,
  appendArmed,
  onAppendToggle,
  onNudge,
  onNudgeEnd,
  onDelete,
  onClose,
}: Props) {
  const timerRef = useRef<number | undefined>(undefined);
  const holdingRef = useRef(false);
  // 长按期间父组件会重渲染,定时器须始终调用最新的回调
  const callbacksRef = useRef({ onNudge, onNudgeEnd });
  callbacksRef.current = { onNudge, onNudgeEnd };

  const startHold = (dx: number, dy: number) => {
    window.clearTimeout(timerRef.current);
    holdingRef.current = true;
    callbacksRef.current.onNudge(dx, dy);
    const repeat = () => {
      callbacksRef.current.onNudge(dx, dy);
      timerRef.current = window.setTimeout(repeat, REPEAT_INTERVAL);
    };
    timerRef.current = window.setTimeout(repeat, REPEAT_DELAY);
  };
  const endHold = () => {
    window.clearTimeout(timerRef.current);
    if (!holdingRef.current) return;
    holdingRef.current = false;
    callbacksRef.current.onNudgeEnd();
  };

  // 长按中途操作条消失(如选中项被撤销)时也要收尾
  useEffect(() => endHold, []);

  if (appendArmed) {
    return (
      <div className="selection-bar appending" role="toolbar" aria-label="补区域">
        <span className="selection-bar-text">
          给<b>第 {questionNo} 题</b>补一块:在任意页拖一个框,双指可翻页
        </span>
        <button className="sel-btn" onClick={onAppendToggle}>
          取消
        </button>
      </div>
    );
  }

  return (
    <div className="selection-bar" role="toolbar" aria-label="选中框操作">
      <span className="selection-bar-text">
        <b>第 {questionNo} 题</b>
        {regionCount > 1 && (
          <span className="selection-bar-sub">
            {regionNo}/{regionCount} 块
          </span>
        )}
      </span>
      <span className="selection-bar-nudge" role="group" aria-label="微调位置">
        {NUDGE_BUTTONS.map(({ label, icon, dx, dy }) => (
          <button
            key={label}
            className="sel-btn icon"
            aria-label={label}
            onPointerDown={() => startHold(dx, dy)}
            onPointerUp={endHold}
            onPointerCancel={endHold}
            onPointerLeave={endHold}
            onContextMenu={(e) => e.preventDefault()}
            onClick={(e) => {
              // detail 为 0 = 键盘 / 读屏触发,没有 pointer 事件
              if (e.detail !== 0) return;
              onNudge(dx, dy);
              onNudgeEnd();
            }}
          >
            {icon}
          </button>
        ))}
      </span>
      <button className="sel-btn" onClick={onAppendToggle}>
        补区域
      </button>
      <button className="sel-btn danger" onClick={onDelete}>
        删除
      </button>
      <button className="sel-btn icon" aria-label="取消选中" onClick={onClose}>
        ×
      </button>
    </div>
  );
}
