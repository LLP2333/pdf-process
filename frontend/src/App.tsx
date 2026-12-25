import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { exportFile, uploadPdf, type ExportFormat } from "./api";
import CanvasToolbar, { type CanvasTool } from "./components/CanvasToolbar";
import DocumentRail from "./components/DocumentRail";
import PageCanvas, { type CanvasRegion } from "./components/PageCanvas";
import QuestionPanel from "./components/QuestionPanel";
import SelectionBar from "./components/SelectionBar";
import TopBar from "./components/TopBar";
import UploadPanel from "./components/UploadPanel";
import {
  addQuestionWithRegion,
  appendRegionToQuestion,
  buildExportQuestions,
  canRedo,
  canUndo,
  commit,
  commitFrom,
  deleteQuestion,
  deleteRegion,
  emptyHistory,
  moveQuestion,
  newId,
  redo,
  removeDocRegions,
  replacePresent,
  setQuestionSpace,
  toggleQuestionExcluded,
  undo,
  updateRegionRect,
  type History,
} from "./editorState";
import { FOOTER_DEFAULT_COLOR } from "./exportLayout";
import { useCanvasViewport } from "./hooks/useCanvasViewport";
import { useMediaQuery, useTouchUI } from "./hooks/useInputMode";
import { questionColor } from "./palette";
import type { DocEntry, EditorQuestion, EditorRegion, Selection } from "./types";

/** 窄于此宽度时两侧栏都收成抽屉(平板竖屏 / 分屏)。 */
const BOTH_DRAWERS = "(max-width: 900px)";
/** 触控横屏:只把文档栏收起,题目面板常驻,页面仍能接近原始大小。 */
const TOUCH_RAIL_DRAWER = "(max-width: 1300px)";

interface Toast {
  kind: "ok" | "err";
  text: string;
}

export default function App() {
  const [docs, setDocs] = useState<DocEntry[]>([]);
  const [activeDocId, setActiveDocId] = useState<string | null>(null);
  const [history, setHistory] = useState<History>(() => emptyHistory());
  const [selection, setSelection] = useState<Selection | null>(null);
  const [shiftDown, setShiftDown] = useState(false);

  // 触控:单指工具、「补区域」等待状态(等价于按住 Shift)、收起的侧栏
  const touchUI = useTouchUI();
  const [tool, setTool] = useState<CanvasTool>("draw");
  const [appendArmed, setAppendArmed] = useState(false);
  const [drawer, setDrawer] = useState<"docs" | "questions" | null>(null);
  const panelIsDrawer = useMediaQuery(BOTH_DRAWERS);
  const railIsDrawer = useMediaQuery(touchUI ? TOUCH_RAIL_DRAWER : BOTH_DRAWERS);
  const drawerVisible =
    (drawer === "docs" && railIsDrawer) || (drawer === "questions" && panelIsDrawer);
  const { scrollRef, pagesRef, zoom, isFit, zoomBy, zoomToFit } = useCanvasViewport(touchUI);

  const [bottomSpace, setBottomSpace] = useState(20);
  const [footerText, setFooterText] = useState("");
  const [footerSize, setFooterSize] = useState(8);
  const [footerColor, setFooterColor] = useState(FOOTER_DEFAULT_COLOR);

  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [exportBusy, setExportBusy] = useState<ExportFormat | null>(null);
  const [toast, setToast] = useState<Toast | null>(null);

  const pageRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const pendingScrollRef = useRef<{ docId: string; page: number } | null>(null);
  // 微调手势(方向键 / 触控微调按钮):首次移动记住"变更前快照",松开时一次性入历史
  const nudgeGestureRef = useRef<EditorQuestion[] | null>(null);
  // 单题留白滑块手势:同上,拖动过程只改 present,松手时一次性入历史
  const spaceGestureRef = useRef<EditorQuestion[] | null>(null);

  const questions = history.present;
  const presentRef = useRef(questions);
  presentRef.current = questions;
  const activeDoc = docs.find((d) => d.docId === activeDocId) ?? null;
  const docOrder = useMemo(() => docs.map((d) => d.docId), [docs]);

  const exportQuestions = useMemo(
    () => buildExportQuestions(questions, docOrder),
    [questions, docOrder],
  );

  // ---------------------------------------------------------------------
  // 上传(首屏与文档栏共用)
  // ---------------------------------------------------------------------

  const handleFiles = useCallback(
    async (files: File[]) => {
      const pdfs = files.filter((f) => f.name.toLowerCase().endsWith(".pdf"));
      const skipped = files.length - pdfs.length;
      const errors: string[] = [];
      if (skipped > 0) {
        errors.push(`已跳过 ${skipped} 个非 PDF 文件(Word 请先「另存为 PDF」)`);
      }
      if (pdfs.length === 0) {
        if (docs.length === 0) setUploadError(errors[0] ?? "请选择 PDF 文件");
        else setToast({ kind: "err", text: errors[0] ?? "请选择 PDF 文件" });
        return;
      }
      setUploading(true);
      setUploadError(null);
      const added: DocEntry[] = [];
      for (const file of pdfs) {
        try {
          const resp = await uploadPdf(file);
          added.push({ docId: resp.doc_id, filename: resp.filename, pages: resp.pages });
        } catch (e: unknown) {
          errors.push(`${file.name}:${e instanceof Error ? e.message : "上传失败"}`);
        }
      }
      setUploading(false);
      if (added.length > 0) {
        setDocs((prev) => [...prev, ...added]);
        setActiveDocId((cur) => cur ?? added[0].docId);
      }
      if (errors.length > 0) {
        const text = errors.join(" ; ");
        if (docs.length === 0 && added.length === 0) setUploadError(text);
        else setToast({ kind: "err", text });
      }
    },
    [docs.length],
  );

  const handleRemoveDoc = useCallback(
    (docId: string) => {
      // 触控下 × 常驻显示、容易误触,而移除文档无法撤销,所以有题目时先确认
      const inUse = questions.some((q) => q.regions.some((r) => r.docId === docId));
      if (touchUI && inUse && !window.confirm("移除此文档会一并删除它的题目,且无法撤销。确定移除?")) {
        return;
      }
      const remaining = docs.filter((d) => d.docId !== docId);
      setDocs(remaining);
      if (activeDocId === docId) setActiveDocId(remaining[0]?.docId ?? null);
      // Why 重置历史:若保留撤销栈,undo 会复活引用已删文档的"孤儿区域"
      setHistory((h) => emptyHistory(removeDocRegions(h.present, docId)));
      setSelection(null);
    },
    [docs, activeDocId, questions, touchUI],
  );

  // ---------------------------------------------------------------------
  // 画布交互:画框 / 选中 / 移动缩放提交
  // ---------------------------------------------------------------------

  const handleDrawRegion = useCallback(
    (rect: { page: number; x1: number; y1: number; x2: number; y2: number }, append: boolean) => {
      if (!activeDocId) return;
      setAppendArmed(false);
      const region: EditorRegion = {
        id: newId("r"),
        docId: activeDocId,
        page: rect.page,
        x1: rect.x1,
        y1: rect.y1,
        x2: rect.x2,
        y2: rect.y2,
      };
      const appendTargetId =
        append && selection && questions.some((q) => q.id === selection.questionId)
          ? selection.questionId
          : null;
      if (appendTargetId) {
        setHistory((h) => commit(h, appendRegionToQuestion(h.present, appendTargetId, region)));
        setSelection({ questionId: appendTargetId, regionId: region.id });
        return;
      }
      const questionId = newId("q");
      setHistory((h) => commit(h, addQuestionWithRegion(h.present, region, questionId, docOrder)));
      setSelection({ questionId, regionId: region.id });
    },
    [activeDocId, selection, questions, docOrder],
  );

  const handleRegionCommit = useCallback(
    (regionId: string, rect: { x1: number; y1: number; x2: number; y2: number }) => {
      setHistory((h) => commit(h, updateRegionRect(h.present, regionId, rect)));
    },
    [],
  );

  const handleSelectRegion = useCallback((sel: Selection) => {
    setSelection(sel);
  }, []);

  // 等待补区域时误点空白不应丢掉选中的题
  const handleDeselect = useCallback(() => {
    if (!appendArmed) setSelection(null);
  }, [appendArmed]);

  const handleDeleteSelected = useCallback(() => {
    if (!selection) return;
    setHistory((h) => commit(h, deleteRegion(h.present, selection.regionId)));
    setSelection(null);
  }, [selection]);

  /** 微调选中框的位置(单位 pt,不出页面);长按期间不入历史,由 `flushNudge` 收尾。 */
  const nudgeSelected = useCallback(
    (dx: number, dy: number) => {
      if (!selection) return;
      if (nudgeGestureRef.current === null) nudgeGestureRef.current = presentRef.current;
      setHistory((h) => {
        const question = h.present.find((q) => q.id === selection.questionId);
        const region = question?.regions.find((r) => r.id === selection.regionId);
        if (!region) return h;
        const doc = docs.find((d) => d.docId === region.docId);
        const pageInfo = doc?.pages[region.page];
        if (!pageInfo) return h;
        const w = region.x2 - region.x1;
        const hgt = region.y2 - region.y1;
        const x1 = Math.max(0, Math.min(pageInfo.width - w, region.x1 + dx));
        const y1 = Math.max(0, Math.min(pageInfo.height - hgt, region.y1 + dy));
        if (x1 === region.x1 && y1 === region.y1) return h;
        return replacePresent(
          h,
          updateRegionRect(h.present, region.id, { x1, y1, x2: x1 + w, y2: y1 + hgt }),
        );
      });
    },
    [selection, docs],
  );

  const flushNudge = useCallback(() => {
    const before = nudgeGestureRef.current;
    if (before === null) return;
    nudgeGestureRef.current = null;
    setHistory((h) => commitFrom(h, before));
  }, []);

  // 选中项失效清理(撤销/删除后区域可能已不存在)
  useEffect(() => {
    if (!selection) return;
    const alive = questions.some(
      (q) => q.id === selection.questionId && q.regions.some((r) => r.id === selection.regionId),
    );
    if (!alive) setSelection(null);
  }, [questions, selection]);

  // 没有选中的题就没有"补区域"的对象
  useEffect(() => {
    if (!selection) setAppendArmed(false);
  }, [selection]);

  // ---------------------------------------------------------------------
  // 键盘:撤销重做 / 删除 / 方向键微调 / Shift 状态
  // ---------------------------------------------------------------------

  useEffect(() => {
    const isEditableTarget = (target: EventTarget | null): boolean => {
      if (!(target instanceof HTMLElement)) return false;
      return (
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable
      );
    };

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftDown(true);
      if (isEditableTarget(e.target)) return;

      const meta = e.metaKey || e.ctrlKey;
      if (meta && (e.key === "z" || e.key === "Z")) {
        e.preventDefault();
        setHistory((h) => (e.shiftKey ? redo(h) : undo(h)));
        return;
      }
      if (meta && (e.key === "y" || e.key === "Y")) {
        e.preventDefault();
        setHistory((h) => redo(h));
        return;
      }
      if (e.key === "Escape") {
        setDrawer(null);
        setSelection(null);
        return;
      }
      if (!selection) return;

      if (e.key === "Delete" || e.key === "Backspace") {
        e.preventDefault();
        handleDeleteSelected();
        return;
      }

      const arrows: Record<string, [number, number]> = {
        ArrowLeft: [-1, 0],
        ArrowRight: [1, 0],
        ArrowUp: [0, -1],
        ArrowDown: [0, 1],
      };
      const delta = arrows[e.key];
      if (!delta) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      nudgeSelected(delta[0] * step, delta[1] * step);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "Shift") setShiftDown(false);
      if (e.key.startsWith("Arrow")) flushNudge();
    };
    const onBlur = () => {
      setShiftDown(false);
      flushNudge();
    };

    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", onBlur);
    };
  }, [selection, handleDeleteSelected, nudgeSelected, flushNudge]);

  // ---------------------------------------------------------------------
  // 题目面板 → 画布联动
  // ---------------------------------------------------------------------

  const scrollToPage = useCallback(
    (docId: string, page: number) => {
      if (docId !== activeDocId) {
        pendingScrollRef.current = { docId, page };
        setActiveDocId(docId);
        return;
      }
      pageRefs.current[`${docId}:${page}`]?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    [activeDocId],
  );

  useEffect(() => {
    const pending = pendingScrollRef.current;
    if (!pending || pending.docId !== activeDocId) return;
    pendingScrollRef.current = null;
    requestAnimationFrame(() => {
      pageRefs.current[`${pending.docId}:${pending.page}`]?.scrollIntoView({ block: "start" });
    });
  }, [activeDocId]);

  const handleSelectQuestion = useCallback(
    (questionId: string) => {
      const question = questions.find((q) => q.id === questionId);
      const first = question?.regions[0];
      if (!question || !first) return;
      setSelection({ questionId, regionId: first.id });
      setDrawer(null);
      scrollToPage(first.docId, first.page);
    },
    [questions, scrollToPage],
  );

  const handleToggleExcluded = useCallback((questionId: string) => {
    setHistory((h) => commit(h, toggleQuestionExcluded(h.present, questionId)));
  }, []);

  /** 拖动单题留白滑块:实时生效但不入历史(传 null = 恢复跟随全局,直接入历史)。 */
  const handleQuestionSpaceChange = useCallback((questionId: string, space: number | null) => {
    setHistory((h) => {
      const next = setQuestionSpace(h.present, questionId, space);
      if (space === null) return commit(h, next);
      if (spaceGestureRef.current === null) spaceGestureRef.current = h.present;
      return replacePresent(h, next);
    });
  }, []);

  /** 滑块松手 / 失焦:把整次拖动合并成一步撤销。 */
  const handleQuestionSpaceCommit = useCallback(() => {
    setHistory((h) => {
      const before = spaceGestureRef.current;
      if (before === null) return h;
      return commitFrom(h, before);
    });
    // Why 延后清空:StrictMode 下 updater 会执行两次,清空放在 updater 里第二次就读不到快照
    queueMicrotask(() => {
      spaceGestureRef.current = null;
    });
  }, []);

  const handleDeleteQuestion = useCallback((questionId: string) => {
    setHistory((h) => commit(h, deleteQuestion(h.present, questionId)));
  }, []);

  const handleMoveQuestion = useCallback((fromIndex: number, toIndex: number) => {
    setHistory((h) => commit(h, moveQuestion(h.present, fromIndex, toIndex)));
  }, []);

  // ---------------------------------------------------------------------
  // 导出
  // ---------------------------------------------------------------------

  const doExport = useCallback(
    async (format: ExportFormat) => {
      if (exportBusy) return;
      if (exportQuestions.length === 0) {
        setToast({ kind: "err", text: "没有可导出的题目:请先在画布上框选题目" });
        return;
      }
      setExportBusy(format);
      try {
        const { blob, filename, count } = await exportFile({
          format,
          bottom_space: bottomSpace,
          footer_text: footerText.trim() || undefined,
          footer_size: footerSize,
          footer_color: footerColor,
          source_name: docs[0]?.filename,
          questions: exportQuestions,
        });
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        // Why 留足一分钟:iPad Safari 会先弹窗询问是否下载,确认前地址失效会导致下载失败
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
        setToast({ kind: "ok", text: `已导出 ${count} 道题:${filename}` });
      } catch (e: unknown) {
        setToast({ kind: "err", text: e instanceof Error ? e.message : "导出失败" });
      } finally {
        setExportBusy(null);
      }
    },
    [exportBusy, exportQuestions, bottomSpace, footerText, footerSize, footerColor, docs],
  );

  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(null), 5000);
    return () => window.clearTimeout(timer);
  }, [toast]);

  // ---------------------------------------------------------------------
  // 画布数据:当前文档每页的区域视图
  // ---------------------------------------------------------------------

  const regionsByPage = useMemo(() => {
    const map = new Map<number, CanvasRegion[]>();
    if (!activeDocId) return map;
    questions.forEach((q, qi) => {
      q.regions.forEach((r, ri) => {
        if (r.docId !== activeDocId) return;
        const list = map.get(r.page) ?? [];
        list.push({
          region: r,
          questionId: q.id,
          questionIndex: qi,
          regionIndex: ri,
          color: questionColor(qi),
        });
        map.set(r.page, list);
      });
    });
    return map;
  }, [questions, activeDocId]);

  const hasDocs = docs.length > 0;
  const selectedIndex = selection
    ? questions.findIndex((q) => q.id === selection.questionId)
    : -1;
  const selectedRegions = questions[selectedIndex]?.regions ?? [];
  const appendMode = shiftDown || appendArmed;

  const appClass = [
    "app",
    touchUI && "touch",
    railIsDrawer && "rail-drawer",
    panelIsDrawer && "panel-drawer",
    drawerVisible && `open-${drawer}`,
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div className={appClass}>
      <TopBar
        hasDocs={hasDocs}
        canUndo={canUndo(history)}
        canRedo={canRedo(history)}
        onUndo={() => setHistory(undo)}
        onRedo={() => setHistory(redo)}
        bottomSpace={bottomSpace}
        onBottomSpaceChange={setBottomSpace}
        footerText={footerText}
        onFooterTextChange={setFooterText}
        footerSize={footerSize}
        onFooterSizeChange={setFooterSize}
        footerColor={footerColor}
        onFooterColorChange={setFooterColor}
        includedCount={exportQuestions.length}
        exportBusy={exportBusy}
        onExport={doExport}
      />

      {!hasDocs ? (
        <main className="hero">
          <h1>框选题目,自由重组你的试卷</h1>
          <p>
            上传一份或多份 PDF 试卷,在页面上<b>拖拽画框</b>圈出每道题
            (支持左右分栏、跨页、跨试卷组题),右侧实时预览裁剪效果,
            一键导出<b>横版 A4 PDF</b> / <b>16:9 PPTX</b>,一题一页。
          </p>
          <UploadPanel
            uploading={uploading}
            error={uploadError}
            touchUI={touchUI}
            onFiles={handleFiles}
          />
        </main>
      ) : (
        <main className="workspace">
          <DocumentRail
            docs={docs}
            activeDocId={activeDocId}
            uploading={uploading}
            onSelectDoc={(id) => {
              setActiveDocId(id);
              setDrawer(null);
            }}
            onAddFiles={handleFiles}
            onRemoveDoc={handleRemoveDoc}
          />

          <section className="canvas-area">
            <CanvasToolbar
              touchUI={touchUI}
              tool={tool}
              onToolChange={setTool}
              zoom={zoom}
              isFit={isFit}
              onZoomBy={zoomBy}
              onZoomToFit={zoomToFit}
              docsDrawer={
                railIsDrawer
                  ? {
                      open: drawer === "docs",
                      count: docs.length,
                      onToggle: () => setDrawer((d) => (d === "docs" ? null : "docs")),
                    }
                  : null
              }
              questionsDrawer={
                panelIsDrawer
                  ? {
                      open: drawer === "questions",
                      count: questions.length,
                      onToggle: () => setDrawer((d) => (d === "questions" ? null : "questions")),
                    }
                  : null
              }
            />
            <div className="canvas-scroll" ref={scrollRef}>
              {/* 外层撑住滚动范围,内层在双指缩放时做 transform:否则缩小时滚动位置会被浏览器夹回 */}
              <div className="canvas-content">
                <div className="canvas-pages" ref={pagesRef}>
                  {activeDoc?.pages.map((p) => (
                    <PageCanvas
                      key={`${activeDoc.docId}:${p.index}`}
                      ref={(el) => {
                        pageRefs.current[`${activeDoc.docId}:${p.index}`] = el;
                      }}
                      page={p}
                      zoom={zoom}
                      regions={regionsByPage.get(p.index) ?? []}
                      selection={selection}
                      appendMode={appendMode}
                      panMode={touchUI && tool === "pan" && !appendMode}
                      touchUI={touchUI}
                      onDrawRegion={handleDrawRegion}
                      onSelectRegion={handleSelectRegion}
                      onDeselect={handleDeselect}
                      onRegionCommit={handleRegionCommit}
                    />
                  ))}
                </div>
              </div>
            </div>
            {touchUI && selectedIndex !== -1 && (
              <SelectionBar
                questionNo={selectedIndex + 1}
                regionNo={selectedRegions.findIndex((r) => r.id === selection?.regionId) + 1}
                regionCount={selectedRegions.length}
                appendArmed={appendArmed}
                onAppendToggle={() => setAppendArmed((v) => !v)}
                onNudge={nudgeSelected}
                onNudgeEnd={flushNudge}
                onDelete={handleDeleteSelected}
                onClose={() => setSelection(null)}
              />
            )}
          </section>

          <QuestionPanel
            questions={questions}
            docs={docs}
            bottomSpace={bottomSpace}
            footerText={footerText}
            footerSize={footerSize}
            footerColor={footerColor}
            selection={selection}
            touchUI={touchUI}
            onSelectQuestion={handleSelectQuestion}
            onToggleExcluded={handleToggleExcluded}
            onDeleteQuestion={handleDeleteQuestion}
            onQuestionSpaceChange={handleQuestionSpaceChange}
            onQuestionSpaceCommit={handleQuestionSpaceCommit}
            onMoveQuestion={handleMoveQuestion}
          />
          {drawerVisible && <div className="drawer-scrim" onClick={() => setDrawer(null)} />}
        </main>
      )}

      {toast && <div className={`toast toast-${toast.kind}`}>{toast.text}</div>}
    </div>
  );
}
