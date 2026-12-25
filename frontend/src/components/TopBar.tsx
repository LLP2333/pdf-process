import { useEffect, useRef, useState } from "react";
import type { ExportFormat } from "../api";
import { FOOTER_DEFAULT_COLOR } from "../exportLayout";

/** 署名颜色的常用预设;其它颜色用旁边的调色盘自选。 */
const FOOTER_COLOR_PRESETS = [
  { value: FOOTER_DEFAULT_COLOR, name: "灰(默认)" },
  { value: "#1f2430", name: "黑" },
  { value: "#dc2626", name: "红" },
  { value: "#2563eb", name: "蓝" },
  { value: "#16a34a", name: "绿" },
];

interface Props {
  hasDocs: boolean;
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
  /** 全局题目留白百分比(0-80):题目贴左上角并按此比例缩小,与后端 `bottom_space` 对齐;单题可在题目卡片上覆盖。 */
  bottomSpace: number;
  onBottomSpaceChange: (value: number) => void;
  footerText: string;
  onFooterTextChange: (value: string) => void;
  /** 署名字号(pt),与后端 `footer_size` 对齐(6-24)。 */
  footerSize: number;
  onFooterSizeChange: (value: number) => void;
  /** 署名颜色(`#RRGGBB`),与后端 `footer_color` 对齐。 */
  footerColor: string;
  onFooterColorChange: (value: string) => void;
  /** 将参与导出的题目数(排除 excluded 与空区域后)。 */
  includedCount: number;
  exportBusy: ExportFormat | null;
  onExport: (format: ExportFormat) => void;
}

/**
 * 顶栏:品牌 + 撤销/重做 + 导出设置(弹出面板)+ 导出按钮。
 *
 * 导出设置(题目留白 / 页脚署名及其字号、颜色)集中放在一个小弹层里,
 * 避免常驻表单挤占画布空间 —— 这些参数一次设置后很少反复改。
 */
export default function TopBar({
  hasDocs,
  canUndo,
  canRedo,
  onUndo,
  onRedo,
  bottomSpace,
  onBottomSpaceChange,
  footerText,
  onFooterTextChange,
  footerSize,
  onFooterSizeChange,
  footerColor,
  onFooterColorChange,
  includedCount,
  exportBusy,
  onExport,
}: Props) {
  const [settingsOpen, setSettingsOpen] = useState(false);
  const popoverRef = useRef<HTMLDivElement>(null);

  // 点击弹层外部时收起
  useEffect(() => {
    if (!settingsOpen) return;
    const onDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setSettingsOpen(false);
      }
    };
    // Why 不用 mousedown:手指点在画布上时 Konva 会阻止后续的模拟鼠标事件
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [settingsOpen]);

  // 没填署名时字号 / 颜色都不会生效,统一禁用
  const footerOff = footerText.trim() === "";
  const exportDisabled = includedCount === 0 || exportBusy !== null;

  return (
    <header className="topbar">
      <div className="brand">
        <span className="brand-logo">✂︎</span>
        <span className="brand-name">试卷切割重组</span>
      </div>

      {hasDocs && (
        <div className="topbar-history">
          <button
            className="icon-btn"
            onClick={onUndo}
            disabled={!canUndo}
            title="撤销 (Cmd/Ctrl+Z)"
            aria-label="撤销"
          >
            ↶
          </button>
          <button
            className="icon-btn"
            onClick={onRedo}
            disabled={!canRedo}
            title="重做 (Shift+Cmd/Ctrl+Z)"
            aria-label="重做"
          >
            ↷
          </button>
        </div>
      )}

      <div className="topbar-spacer" />

      {hasDocs && (
        <div className="topbar-export">
          <div className="settings-wrap" ref={popoverRef}>
            <button
              className={"btn ghost" + (settingsOpen ? " on" : "")}
              onClick={() => setSettingsOpen((v) => !v)}
              title="导出设置"
            >
              导出设置
            </button>
            {settingsOpen && (
              <div className="settings-pop">
                <label
                  className="settings-row settings-col"
                  title="题目固定在左上角;调大后题目按比例缩小,右侧和下方留出作答空间。某一题想单独调,用右侧题目卡片上的滑块"
                >
                  <span className="settings-range-head">
                    <span>题目留白</span>
                    <span className="settings-range-value">{bottomSpace}%</span>
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={80}
                    step={1}
                    value={bottomSpace}
                    aria-label="题目留白"
                    onChange={(e) => onBottomSpaceChange(Number(e.target.value))}
                  />
                </label>
                <div className="settings-group">
                  <label
                    className="settings-row settings-col"
                    title="每页左下角的署名;留空则不加"
                  >
                    <span>页脚署名(可选)</span>
                    <input
                      type="text"
                      maxLength={50}
                      placeholder="例:整理:张老师"
                      value={footerText}
                      onChange={(e) => onFooterTextChange(e.target.value)}
                    />
                  </label>
                  <label className="settings-row" title="署名文字的字号(pt),6-24;默认 8pt 小字">
                    <span>字号</span>
                    <span className="settings-size">
                      <input
                        type="range"
                        min={6}
                        max={24}
                        step={1}
                        value={footerSize}
                        disabled={footerOff}
                        aria-label="署名字号滑块"
                        onChange={(e) => onFooterSizeChange(Number(e.target.value))}
                      />
                      <input
                        type="number"
                        min={6}
                        max={24}
                        step={1}
                        value={footerSize}
                        disabled={footerOff}
                        aria-label="署名字号"
                        onChange={(e) =>
                          onFooterSizeChange(Math.max(6, Math.min(24, Number(e.target.value) || 8)))
                        }
                      />
                      <span className="settings-unit">pt</span>
                    </span>
                  </label>
                  <div className="settings-row" title="署名文字的颜色;点右侧色块打开调色盘">
                    <span>颜色</span>
                    <span className="settings-colors">
                      {FOOTER_COLOR_PRESETS.map(({ value, name }) => (
                        <button
                          key={value}
                          type="button"
                          className={
                            "color-dot" + (footerColor.toLowerCase() === value ? " on" : "")
                          }
                          style={{ background: value }}
                          title={name}
                          aria-label={`署名颜色:${name}`}
                          aria-pressed={footerColor.toLowerCase() === value}
                          disabled={footerOff}
                          onClick={() => onFooterColorChange(value)}
                        />
                      ))}
                      <input
                        type="color"
                        className="color-picker"
                        value={footerColor}
                        disabled={footerOff}
                        aria-label="署名颜色调色盘"
                        title="调色盘:自选任意颜色"
                        onChange={(e) => onFooterColorChange(e.target.value)}
                      />
                    </span>
                  </div>
                  {!footerOff && (
                    <div className="settings-footer-preview" aria-label="署名效果预览">
                      <span style={{ color: footerColor, fontSize: `${footerSize}pt` }}>
                        {footerText.trim()}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>
          <button
            className="btn"
            onClick={() => onExport("pptx")}
            disabled={exportDisabled}
            title={includedCount === 0 ? "请先框选至少一道题" : "导出 16:9 PPTX(一题一页)"}
          >
            {exportBusy === "pptx" ? "导出中…" : "PPTX"}
          </button>
          <button
            className="btn primary"
            onClick={() => onExport("pdf")}
            disabled={exportDisabled}
            title={includedCount === 0 ? "请先框选至少一道题" : "导出横版 A4 PDF(一题一页)"}
          >
            {exportBusy === "pdf" ? "导出中…" : `导出 PDF (${includedCount})`}
          </button>
        </div>
      )}
    </header>
  );
}
