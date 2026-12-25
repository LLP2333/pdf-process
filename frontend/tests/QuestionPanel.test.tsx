import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, fireEvent } from "@testing-library/react";
import QuestionPanel from "../src/components/QuestionPanel";
import type { DocEntry, EditorQuestion } from "../src/types";

vi.mock("../src/api", () => ({
  previewQuestion: vi.fn(async () => ({ url: "blob:preview-1", empty: false })),
}));

import { previewQuestion } from "../src/api";

const DOC_A = "aaaaaaaaaaaaaaaa";
const DOC_B = "bbbbbbbbbbbbbbbb";

const docs: DocEntry[] = [
  {
    docId: DOC_A,
    filename: "a.pdf",
    pages: [
      { index: 0, width: 595, height: 842, image_url: "/a0", image_width: 10, image_height: 14 },
    ],
  },
  {
    docId: DOC_B,
    filename: "b.pdf",
    pages: [
      { index: 0, width: 595, height: 842, image_url: "/b0", image_width: 10, image_height: 14 },
    ],
  },
];

function makeQuestion(id: string, overrides: Partial<EditorQuestion> = {}): EditorQuestion {
  return {
    id,
    regions: [{ id: `${id}-r1`, docId: DOC_A, page: 0, x1: 10, y1: 10, x2: 200, y2: 100 }],
    ...overrides,
  };
}

function noop() {}

describe("QuestionPanel", () => {
  beforeEach(() => {
    vi.mocked(previewQuestion).mockClear();
  });

  it("无题目时显示框选引导文案", () => {
    render(
      <QuestionPanel
        questions={[]}
        docs={docs}
        bottomSpace={20}
        footerText=""
        footerSize={8}
        footerColor="#8c8c8c"
        selection={null}
        touchUI={false}
        onSelectQuestion={noop}
        onToggleExcluded={noop}
        onDeleteQuestion={noop}
        onQuestionSpaceChange={noop}
        onQuestionSpaceCommit={noop}
        onMoveQuestion={noop}
      />,
    );
    expect(screen.getByText(/按住鼠标拖拽/)).toBeInTheDocument();
  });

  it("渲染题目卡片:题号、多文档徽标、跨区域信息,并在防抖后拉取预览", async () => {
    const q1 = makeQuestion("q1");
    const q2: EditorQuestion = {
      id: "q2",
      regions: [
        { id: "q2-r1", docId: DOC_A, page: 0, x1: 0, y1: 200, x2: 300, y2: 400 },
        { id: "q2-r2", docId: DOC_B, page: 0, x1: 0, y1: 0, x2: 300, y2: 120 },
      ],
    };
    render(
      <QuestionPanel
        questions={[q1, q2]}
        docs={docs}
        bottomSpace={20}
        footerText=""
        footerSize={8}
        footerColor="#8c8c8c"
        selection={null}
        touchUI={false}
        onSelectQuestion={noop}
        onToggleExcluded={noop}
        onDeleteQuestion={noop}
        onQuestionSpaceChange={noop}
        onQuestionSpaceCommit={noop}
        onMoveQuestion={noop}
      />,
    );
    expect(screen.getByText("2 题")).toBeInTheDocument();
    expect(screen.getByText(/卷 A\+B/)).toBeInTheDocument();
    expect(screen.getByText(/2 块区域/)).toBeInTheDocument();

    await waitFor(() => expect(previewQuestion).toHaveBeenCalledTimes(2), { timeout: 2000 });
    const firstPayload = vi.mocked(previewQuestion).mock.calls[0][0];
    expect(firstPayload.question.regions[0]).toMatchObject({ doc_id: DOC_A, page: 0 });
    await waitFor(() =>
      expect(screen.getAllByAltText(/题预览/).length).toBeGreaterThan(0),
    );
  });

  it("excluded 题目显示不导出徽标,勾选/删除回调被正确触发", async () => {
    const onToggle = vi.fn();
    const onDelete = vi.fn();
    const onSelect = vi.fn();
    const q1 = makeQuestion("q1", { excluded: true });
    render(
      <QuestionPanel
        questions={[q1]}
        docs={docs}
        bottomSpace={20}
        footerText=""
        footerSize={8}
        footerColor="#8c8c8c"
        selection={null}
        touchUI={false}
        onSelectQuestion={onSelect}
        onToggleExcluded={onToggle}
        onDeleteQuestion={onDelete}
        onQuestionSpaceChange={noop}
        onQuestionSpaceCommit={noop}
        onMoveQuestion={noop}
      />,
    );
    expect(screen.getByText("不导出")).toBeInTheDocument();
    expect(screen.getByText(/0 \/ 1 题将导出/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("checkbox", { name: /第 1 题是否导出/ }));
    expect(onToggle).toHaveBeenCalledWith("q1");

    fireEvent.click(screen.getByRole("button", { name: /删除第 1 题/ }));
    expect(onDelete).toHaveBeenCalledWith("q1");
    // 点击操作按钮不应冒泡成"选中题目"
    expect(onSelect).not.toHaveBeenCalled();

    fireEvent.click(screen.getByText("不导出"));
    expect(onSelect).toHaveBeenCalledWith("q1");
  });

  it("区域全部失效(文档已移除)的题目显示空态而不是发请求", async () => {
    const orphan: EditorQuestion = {
      id: "q1",
      regions: [{ id: "r1", docId: "gone000000000000", page: 0, x1: 0, y1: 0, x2: 100, y2: 50 }],
    };
    render(
      <QuestionPanel
        questions={[orphan]}
        docs={docs}
        bottomSpace={20}
        footerText=""
        footerSize={8}
        footerColor="#8c8c8c"
        selection={null}
        touchUI={false}
        onSelectQuestion={noop}
        onToggleExcluded={noop}
        onDeleteQuestion={noop}
        onQuestionSpaceChange={noop}
        onQuestionSpaceCommit={noop}
        onMoveQuestion={noop}
      />,
    );
    await waitFor(() =>
      expect(screen.getByText(/区域太小或已失效/)).toBeInTheDocument(),
    );
    expect(previewQuestion).not.toHaveBeenCalled();
  });

  it("预览方式可在 裁剪 / PDF / PPT 间切换,默认裁剪预览", async () => {
    const { container } = render(
      <QuestionPanel
        questions={[makeQuestion("q1")]}
        docs={docs}
        bottomSpace={20}
        footerText="张老师"
        footerSize={8}
        footerColor="#dc2626"
        selection={null}
        touchUI={false}
        onSelectQuestion={noop}
        onToggleExcluded={noop}
        onDeleteQuestion={noop}
        onQuestionSpaceChange={noop}
        onQuestionSpaceCommit={noop}
        onMoveQuestion={noop}
      />,
    );
    await waitFor(() => expect(screen.getByAltText(/题预览/)).toBeInTheDocument(), {
      timeout: 2000,
    });
    expect(screen.getByRole("button", { name: "裁剪" })).toHaveAttribute("aria-pressed", "true");
    expect(container.querySelector(".page-preview")).toBeNull();
    expect(screen.getByAltText(/题预览/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "PDF" }));
    expect(container.querySelector(".page-preview")).not.toBeNull();
    expect(screen.getByText("张老师")).toBeInTheDocument();
    expect(screen.getByText("张老师")).toHaveStyle({ color: "#dc2626" });

    fireEvent.click(screen.getByRole("button", { name: "PPT" }));
    expect(container.querySelector(".page-preview")).not.toBeNull();
  });

  it("单题留白:裁剪模式下隐藏;未设置时跟随全局,拖动滑块回调该题 id 与新值", () => {
    const onChange = vi.fn();
    const onCommit = vi.fn();
    render(
      <QuestionPanel
        questions={[makeQuestion("q1"), makeQuestion("q2", { space: 55 })]}
        docs={docs}
        bottomSpace={20}
        footerText=""
        footerSize={8}
        footerColor="#8c8c8c"
        selection={null}
        touchUI={false}
        onSelectQuestion={noop}
        onToggleExcluded={noop}
        onDeleteQuestion={noop}
        onQuestionSpaceChange={onChange}
        onQuestionSpaceCommit={onCommit}
        onMoveQuestion={noop}
      />,
    );
    // 默认裁剪预览看不出留白效果 → 不显示滑块;切到 PDF 才出现
    expect(screen.queryByRole("slider", { name: "第 1 题留白" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "PDF" }));

    const first = screen.getByRole("slider", { name: "第 1 题留白" });
    const second = screen.getByRole("slider", { name: "第 2 题留白" });
    expect(first).toHaveValue("20"); // 跟随全局
    expect(second).toHaveValue("55"); // 单独设置

    fireEvent.change(first, { target: { value: "45" } });
    expect(onChange).toHaveBeenCalledWith("q1", 45);
    fireEvent.pointerUp(first);
    expect(onCommit).toHaveBeenCalled();

    // 只有单独设置过的题才有「重置」;点击后传 null 恢复跟随全局
    expect(screen.queryByRole("button", { name: "第 1 题留白恢复跟随全局" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "第 2 题留白恢复跟随全局" }));
    expect(onChange).toHaveBeenCalledWith("q2", null);
  });

  describe("触控", () => {
    function renderTouch(questions: EditorQuestion[]) {
      const onMoveQuestion = vi.fn();
      const onSelectQuestion = vi.fn();
      const { container } = render(
        <QuestionPanel
          questions={questions}
          docs={docs}
          bottomSpace={20}
          footerText=""
          footerSize={8}
          footerColor="#8c8c8c"
          selection={null}
          touchUI
          onSelectQuestion={onSelectQuestion}
          onToggleExcluded={noop}
          onDeleteQuestion={noop}
          onQuestionSpaceChange={noop}
          onQuestionSpaceCommit={noop}
          onMoveQuestion={onMoveQuestion}
        />,
      );
      const cards = Array.from(container.querySelectorAll<HTMLElement>(".qcard"));
      const grips = Array.from(container.querySelectorAll<HTMLElement>(".qcard-grip"));
      return { cards, grips, onMoveQuestion, onSelectQuestion };
    }

    /** jsdom 没有布局,直接指定"手指下方是谁"。 */
    function pointAt(el: Element | null) {
      document.elementFromPoint = () => el;
    }

    it("空态文案换成手指操作,不提鼠标和 Shift", () => {
      renderTouch([]);
      expect(screen.getByText(/用一根手指拖动/)).toBeInTheDocument();
      expect(screen.queryByText(/按住鼠标拖拽/)).not.toBeInTheDocument();
      expect(screen.queryByText("Shift")).not.toBeInTheDocument();
    });

    it("按住手柄拖到另一张卡片上松手 → 重排,且提示线画在落点一侧", () => {
      const { cards, grips, onMoveQuestion } = renderTouch([
        makeQuestion("q1"),
        makeQuestion("q2"),
        makeQuestion("q3"),
      ]);
      expect(cards[0]).toHaveAttribute("draggable", "false");

      fireEvent.pointerDown(grips[0], { pointerId: 1, isPrimary: true });
      pointAt(cards[2]);
      fireEvent.pointerMove(grips[0], { pointerId: 1 });
      expect(cards[2]).toHaveClass("drop-target", "after");
      fireEvent.pointerUp(grips[0], { pointerId: 1 });
      expect(onMoveQuestion).toHaveBeenCalledWith(0, 2);
    });

    it("拖回原位、手势被系统取消、只点一下手柄都不重排也不选中", () => {
      const { cards, grips, onMoveQuestion, onSelectQuestion } = renderTouch([
        makeQuestion("q1"),
        makeQuestion("q2"),
      ]);
      fireEvent.pointerDown(grips[0], { pointerId: 1, isPrimary: true });
      pointAt(cards[0]);
      fireEvent.pointerMove(grips[0], { pointerId: 1 });
      fireEvent.pointerUp(grips[0], { pointerId: 1 });

      fireEvent.pointerDown(grips[0], { pointerId: 2, isPrimary: true });
      pointAt(cards[1]);
      fireEvent.pointerMove(grips[0], { pointerId: 2 });
      fireEvent.pointerCancel(grips[0], { pointerId: 2 });
      fireEvent.pointerUp(grips[0], { pointerId: 2 });

      fireEvent.click(grips[0]);
      expect(onMoveQuestion).not.toHaveBeenCalled();
      expect(onSelectQuestion).not.toHaveBeenCalled();
    });
  });
});
