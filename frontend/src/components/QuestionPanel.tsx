import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { previewQuestion } from "../api";
import { SPACE_MAX, buildPreviewQuestion } from "../editorState";
import { FOOTER_LEFT_PT, PAGE_SIZES, layoutOnPage, type PageFormat } from "../exportLayout";
import { questionColor } from "../palette";
import type { DocEntry, EditorQuestion, Selection } from "../types";

interface Props {
  questions: EditorQuestion[];
  docs: DocEntry[];
  /** 全局题目留白(导出设置);题目未单独设置 `space` 时使用。 */
  bottomSpace: number;
  /** 以下两项仅用于页面预览,与导出设置同源。 */
  footerText: string;
  footerSize: number;
  footerColor: string;
  selection: Selection | null;
  /** 触控界面:改为按住手柄拖动排序(HTML5 拖拽在触屏上要长按才触发,且各浏览器表现不一)。 */
  touchUI: boolean;
  onSelectQuestion: (questionId: string) => void;
  onToggleExcluded: (questionId: string) => void;
  onDeleteQuestion: (questionId: string) => void;
  /** 调整某题单独的留白(拖动中高频触发);传 null = 恢复跟随全局。 */
  onQuestionSpaceChange: (questionId: string, space: number | null) => void;
  /** 一次滑块调整结束(松手 / 松键 / 失焦),用于把整次拖动合并成一步撤销。 */
  onQuestionSpaceCommit: () => void;
  onMoveQuestion: (fromIndex: number, toIndex: number) => void;
}

/** 缩略图显示方式:裁剪原图,或按导出排版放到 PDF / PPT 页面上。 */
type ViewMode = "crop" | PageFormat;

const VIEW_MODES: { mode: ViewMode; label: string; title: string }[] = [
  { mode: "crop", label: "裁剪", title: "只看裁剪结果,便于检查框选范围" },
  // 顺序与顶栏导出按钮一致:先 PPT 后 PDF
  { mode: "pptx", label: "PPT", title: "按导出排版预览 16:9 幻灯片" },
  { mode: "pdf", label: "PDF", title: "按导出排版预览横版 A4 页面" },
];

type Status = "idle" | "loading" | "ok" | "empty" | "error";

interface Entry {
  url: string | null;
  status: Status;
  message?: string;
  fingerprint: string;
}

const DEBOUNCE_MS = 300;

/** 拖动排序时,手指距列表上下边缘多近开始自动滚动 / 每帧滚动量(px)。 */
const EDGE_SCROLL_ZONE = 60;
const EDGE_SCROLL_STEP = 10;

/**
 * 右侧题目面板:每题一张卡片,常驻实时渲染缩略图(替代旧版预览弹窗)。
 *
 * - 缩略图 = 后端 `/api/preview` 的裁剪结果,所见即所得(框多大就裁多大);
 *   可切换为 PDF / PPT 页面预览,排版由前端按导出算法本地计算,调滑块即时生效;
 * - PDF / PPT 预览下每张卡片带「留白」滑块,可让这一题(= 导出的这一页)不跟随全局留白;
 *   裁剪预览看不出留白效果,所以该模式下不显示滑块;
 * - 卡片可拖拽重排(导出顺序;触控下按住左上角手柄拖动)、勾选"导出"、删除、单击跳转画布;
 * - 预览请求串行 + 防抖 + fingerprint 比对,拖动画布中的框不会打爆后端。
 */
export default function QuestionPanel({
  questions,
  docs,
  bottomSpace,
  footerText,
  footerSize,
  footerColor,
  selection,
  touchUI,
  onSelectQuestion,
  onToggleExcluded,
  onDeleteQuestion,
  onQuestionSpaceChange,
  onQuestionSpaceCommit,
  onMoveQuestion,
}: Props) {
  // 按住留白滑块时临时关掉卡片拖拽,否则拖滑块会被当成拖卡片重排
  const [sliderHeld, setSliderHeld] = useState(false);
  const [viewMode, setViewMode] = useState<ViewMode>("crop");
  const [entries, setEntries] = useState<Record<string, Entry>>({});
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  /** 手柄拖动中的指针位置;null = 没在拖。 */
  const gripRef = useRef<{ pointerId: number; x: number; y: number } | null>(null);
  // Why ref 镜像:React 18 的 setState updater 惰性执行,串行加载循环里
  // 需要"当下就能读"的最新条目做指纹跳过与过期响应判定,不能依赖 state 闭包。
  const entriesRef = useRef<Record<string, Entry>>({});
  const urlsRef = useRef<Set<string>>(new Set());
  const debounceRef = useRef<number | null>(null);
  const validDocIds = useMemo(() => docs.map((d) => d.docId), [docs]);
  const validDocKey = validDocIds.join(",");

  const patchEntry = useCallback((id: string, entry: Entry | null) => {
    const next = { ...entriesRef.current };
    if (entry === null) delete next[id];
    else next[id] = entry;
    entriesRef.current = next;
    setEntries(next);
  }, []);

  const loadAll = useCallback(async () => {
    // 清理已删除题目的条目与 object URL
    const alive = new Set(questions.map((q) => q.id));
    for (const [id, entry] of Object.entries(entriesRef.current)) {
      if (!alive.has(id)) {
        releaseUrl(urlsRef.current, entry.url);
        patchEntry(id, null);
      }
    }

    for (const q of questions) {
      const fingerprint = fingerprintOf(q, validDocKey);
      const old = entriesRef.current[q.id];
      if (old && old.fingerprint === fingerprint && (old.status === "ok" || old.status === "empty")) {
        continue; // 指纹未变且已有结果 → 跳过,避免无谓重渲染
      }
      patchEntry(q.id, { url: old?.url ?? null, status: "loading", fingerprint });

      const payload = buildPreviewQuestion(q, validDocIds);
      if (!payload) {
        releaseUrl(urlsRef.current, old?.url);
        patchEntry(q.id, { url: null, status: "empty", fingerprint });
        continue;
      }
      try {
        const { url, empty } = await previewQuestion({ question: payload });
        const current = entriesRef.current[q.id];
        if (current?.fingerprint !== fingerprint) {
          // 等待期间题目又变了(或被删):丢弃过期响应
          URL.revokeObjectURL(url);
          continue;
        }
        urlsRef.current.add(url);
        releaseUrl(urlsRef.current, current.url);
        patchEntry(q.id, { url, status: empty ? "empty" : "ok", fingerprint });
      } catch (e: unknown) {
        if (entriesRef.current[q.id]?.fingerprint !== fingerprint) continue;
        patchEntry(q.id, {
          url: null,
          status: "error",
          message: e instanceof Error ? e.message : "预览失败",
          fingerprint,
        });
      }
    }
  }, [questions, validDocIds, validDocKey, patchEntry]);

  useEffect(() => {
    if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(() => {
      loadAll();
    }, DEBOUNCE_MS);
    return () => {
      if (debounceRef.current !== null) window.clearTimeout(debounceRef.current);
    };
  }, [loadAll]);

  useEffect(() => {
    return () => {
      urlsRef.current.forEach((u) => URL.revokeObjectURL(u));
      urlsRef.current.clear();
    };
  }, []);

  // ---- 触控排序:按住手柄拖动 ----

  const endDrag = useCallback(() => {
    gripRef.current = null;
    setDragIndex(null);
    setDropIndex(null);
  }, []);

  /** 更新落点:手指下方的卡片;落在卡片间隙时保持上一个落点。 */
  const updateDropTarget = useCallback(() => {
    const grip = gripRef.current;
    if (!grip) return;
    const card = document
      .elementFromPoint(grip.x, grip.y)
      ?.closest<HTMLElement>("[data-question-index]");
    if (card) setDropIndex(Number(card.dataset.questionIndex));
  }, []);

  const gripDragging = touchUI && dragIndex !== null;
  useEffect(() => {
    if (!gripDragging) return;
    // 靠近边缘时持续滚动:手指停住不动也要能滚到屏幕外的题目
    let frame = requestAnimationFrame(function tick() {
      const body = bodyRef.current;
      const grip = gripRef.current;
      if (body && grip) {
        const box = body.getBoundingClientRect();
        const before = body.scrollTop;
        if (grip.y < box.top + EDGE_SCROLL_ZONE) body.scrollTop -= EDGE_SCROLL_STEP;
        else if (grip.y > box.bottom - EDGE_SCROLL_ZONE) body.scrollTop += EDGE_SCROLL_STEP;
        if (body.scrollTop !== before) updateDropTarget();
      }
      frame = requestAnimationFrame(tick);
    });
    return () => cancelAnimationFrame(frame);
  }, [gripDragging, updateDropTarget]);

  const includedCount = questions.reduce((n, q) => (q.excluded ? n : n + 1), 0);
  const multiDoc = docs.length > 1;

  return (
    <aside className="qpanel">
      <div className="qpanel-head">
        <strong>题目</strong>
        <span className="qpanel-count">
          {includedCount === questions.length
            ? `${questions.length} 题`
            : `${includedCount} / ${questions.length} 题将导出`}
        </span>
      </div>
      <div className="qpanel-view" role="group" aria-label="预览方式">
        {VIEW_MODES.map(({ mode, label, title }) => (
          <button
            key={mode}
            className={"qpanel-view-btn" + (viewMode === mode ? " on" : "")}
            aria-pressed={viewMode === mode}
            title={title}
            onClick={() => setViewMode(mode)}
          >
            {label}
          </button>
        ))}
      </div>
      <div className="qpanel-body" ref={bodyRef}>
        {questions.length === 0 && (
          <div className="qpanel-empty">
            还没有题目。
            <br />
            {touchUI ? (
              <>
                在试卷上<b>用一根手指拖动</b>,框住一道题的范围即可。
                <br />
                <span className="hint">
                  两根手指可以翻页和缩放。跨页/跨栏的题:点选该题的框,再点下方「补区域」。
                </span>
              </>
            ) : (
              <>
                在中间画布上<b>按住鼠标拖拽</b>,框住一道题的范围即可。
                <br />
                <span className="hint">
                  跨页/跨栏的题:先选中该题任意框,再按住 <kbd>Shift</kbd> 拖拽补一块区域。
                </span>
              </>
            )}
          </div>
        )}
        {questions.map((q, index) => {
          const entry = entries[q.id];
          const color = questionColor(index);
          const active = selection?.questionId === q.id;
          const docLabels = Array.from(
            new Set(
              q.regions.map((r) => {
                const di = docs.findIndex((d) => d.docId === r.docId);
                return di === -1 ? "?" : String.fromCharCode(65 + (di % 26));
              }),
            ),
          );
          const ownSpace = q.space !== undefined;
          const space = q.space ?? bottomSpace;
          const firstRegion = q.regions[0];
          const meta = [
            multiDoc ? `卷 ${docLabels.join("+")}` : null,
            firstRegion ? `第 ${firstRegion.page + 1} 页` : null,
            q.regions.length > 1 ? `${q.regions.length} 块区域` : null,
          ]
            .filter(Boolean)
            .join(" · ");
          return (
            <div
              key={q.id}
              data-question-index={index}
              className={
                "qcard" +
                (gripDragging && dragIndex === index ? " dragging" : "") +
                (active ? " active" : "") +
                (q.excluded ? " excluded" : "") +
                (dropIndex === index && dragIndex !== null && dragIndex !== index
                  ? // 往下拖时会落在目标卡片之后,提示线要画在下边
                    " drop-target" + (dragIndex < index ? " after" : "")
                  : "")
              }
              draggable={!touchUI && !sliderHeld}
              onDragStart={(e) => {
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                e.preventDefault();
                if (dropIndex !== index) setDropIndex(index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== index) onMoveQuestion(dragIndex, index);
                setDragIndex(null);
                setDropIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDropIndex(null);
              }}
              onClick={() => onSelectQuestion(q.id)}
            >
              <div className="qcard-head">
                <span
                  className="qcard-grip"
                  title="拖拽调整题目顺序"
                  aria-hidden="true"
                  onClick={(e) => touchUI && e.stopPropagation()}
                  onPointerDown={(e) => {
                    if (!touchUI || !e.isPrimary) return;
                    e.currentTarget.setPointerCapture(e.pointerId);
                    gripRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
                    setDragIndex(index);
                    setDropIndex(index);
                  }}
                  onPointerMove={(e) => {
                    if (gripRef.current?.pointerId !== e.pointerId) return;
                    gripRef.current = { pointerId: e.pointerId, x: e.clientX, y: e.clientY };
                    updateDropTarget();
                  }}
                  onPointerUp={(e) => {
                    if (gripRef.current?.pointerId !== e.pointerId) return;
                    if (dragIndex !== null && dropIndex !== null && dragIndex !== dropIndex) {
                      onMoveQuestion(dragIndex, dropIndex);
                    }
                    endDrag();
                  }}
                  onPointerCancel={endDrag}
                >
                  ⠿
                </span>
                <span className="qcard-no" style={{ background: color }}>
                  {index + 1}
                </span>
                <span className="qcard-meta">{meta}</span>
                <span className="qcard-actions">
                  <label
                    className="qcard-toggle"
                    title={q.excluded ? "勾选以加入导出" : "取消勾选则不导出本题"}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      checked={!q.excluded}
                      onChange={() => onToggleExcluded(q.id)}
                      aria-label={`第 ${index + 1} 题是否导出`}
                    />
                  </label>
                  <button
                    className="qcard-delete"
                    title="删除本题(可撤销)"
                    aria-label={`删除第 ${index + 1} 题`}
                    onClick={(e) => {
                      e.stopPropagation();
                      onDeleteQuestion(q.id);
                    }}
                  >
                    ×
                  </button>
                </span>
              </div>
              <div className="qcard-thumb">
                {entry?.url && entry.status === "ok" &&
                  (viewMode === "crop" ? (
                    <img src={entry.url} alt={`第 ${index + 1} 题预览`} />
                  ) : (
                    <PagePreview
                      url={entry.url}
                      alt={`第 ${index + 1} 题预览`}
                      format={viewMode}
                      space={space}
                      footerText={footerText.trim()}
                      footerSize={footerSize}
                      footerColor={footerColor}
                    />
                  ))}
                {entry?.status === "empty" && (
                  <div className="qcard-fallback">区域太小或已失效,无可预览内容</div>
                )}
                {entry?.status === "error" && (
                  <div className="qcard-fallback err">{entry.message ?? "预览失败"}</div>
                )}
                {(!entry || entry.status === "loading") && (
                  <div className={"qcard-fallback" + (entry?.url ? " overlay" : "")}>渲染中…</div>
                )}
                {q.excluded && <div className="qcard-skip-badge">不导出</div>}
              </div>
              {viewMode !== "crop" && (
                <div
                  className={"qcard-space" + (ownSpace ? " own" : "")}
                  title="只调整这一题(这一页)的留白;不调则跟随「导出设置」里的全局留白"
                  onClick={(e) => e.stopPropagation()}
                >
                  <span className="qcard-space-label">留白</span>
                  <input
                    type="range"
                    min={0}
                    max={SPACE_MAX}
                    step={1}
                    value={space}
                    aria-label={`第 ${index + 1} 题留白`}
                    onPointerDown={() => setSliderHeld(true)}
                    onPointerUp={() => {
                      setSliderHeld(false);
                      onQuestionSpaceCommit();
                    }}
                    onPointerCancel={() => {
                      setSliderHeld(false);
                      onQuestionSpaceCommit();
                    }}
                    onKeyUp={onQuestionSpaceCommit}
                    onBlur={() => {
                      setSliderHeld(false);
                      onQuestionSpaceCommit();
                    }}
                    onChange={(e) => onQuestionSpaceChange(q.id, Number(e.target.value))}
                  />
                  <span className="qcard-space-value">{space}%</span>
                  {ownSpace ? (
                    <button
                      className="qcard-space-reset"
                      title="恢复跟随全局留白"
                      aria-label={`第 ${index + 1} 题留白恢复跟随全局`}
                      onClick={() => onQuestionSpaceChange(q.id, null)}
                    >
                      重置
                    </button>
                  ) : (
                    <span className="qcard-space-auto">全局</span>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </aside>
  );
}

interface PagePreviewProps {
  url: string;
  alt: string;
  format: PageFormat;
  space: number;
  footerText: string;
  footerSize: number;
  footerColor: string;
}

/** 把裁剪图按导出排版放到一张缩小的页面上;尺寸以百分比定位,随面板宽度自适应。 */
function PagePreview({
  url,
  alt,
  format,
  space,
  footerText,
  footerSize,
  footerColor,
}: PagePreviewProps) {
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const page = PAGE_SIZES[format];
  const box = natural ? layoutOnPage(natural.w, natural.h, format, space) : null;
  return (
    <div className="page-preview" style={{ aspectRatio: `${page.width} / ${page.height}` }}>
      <img
        src={url}
        alt={alt}
        style={
          box
            ? { left: `${box.left}%`, top: `${box.top}%`, width: `${box.width}%`, height: `${box.height}%` }
            : { visibility: "hidden" }
        }
        onLoad={(e) =>
          setNatural({ w: e.currentTarget.naturalWidth, h: e.currentTarget.naturalHeight })
        }
      />
      {footerText && (
        <span
          className="page-preview-footer"
          style={{
            left: `${(FOOTER_LEFT_PT / page.width) * 100}%`,
            // 字号按页宽等比缩放(cqw = 容器宽的 1%),与导出页上的 pt 字号同比例
            fontSize: `${(footerSize / page.width) * 100}cqw`,
            color: footerColor,
          }}
        >
          {footerText}
        </span>
      )}
    </div>
  );
}

function releaseUrl(pool: Set<string>, url: string | null | undefined): void {
  if (!url) return;
  URL.revokeObjectURL(url);
  pool.delete(url);
}

function fingerprintOf(q: EditorQuestion, docKey: string): string {
  const regions = q.regions
    .map(
      (r) =>
        `${r.docId}:${r.page}:${r.x1.toFixed(2)},${r.y1.toFixed(2)}-${r.x2.toFixed(2)},${r.y2.toFixed(2)}`,
    )
    .join("|");
  return `${docKey}#${regions}`;
}
