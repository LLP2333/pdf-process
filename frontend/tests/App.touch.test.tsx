import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import App from "../src/App";

vi.mock("../src/api", () => ({
  uploadPdf: vi.fn(async (file: File) => ({
    doc_id: "aaaaaaaaaaaaaaaa",
    filename: file.name,
    pages: [
      { index: 0, width: 595, height: 842, image_url: "/a0", image_width: 10, image_height: 14 },
    ],
  })),
  previewQuestion: vi.fn(async () => ({ url: "blob:preview", empty: false })),
  exportFile: vi.fn(),
}));

// Konva 在 jsdom 里跑不起来:用两个按钮代替"画一个框"和"点空白"
vi.mock("../src/components/PageCanvas", async () => {
  const { forwardRef } = await import("react");
  interface MockProps {
    appendMode: boolean;
    panMode: boolean;
    onDrawRegion: (rect: object, append: boolean) => void;
    onDeselect: () => void;
  }
  const MockPageCanvas = forwardRef<HTMLDivElement, MockProps>(function MockPageCanvas(props, ref) {
    return (
      <div ref={ref} data-testid="page" data-append={props.appendMode} data-pan={props.panMode}>
        <button
          onClick={() =>
            props.onDrawRegion({ page: 0, x1: 10, y1: 10, x2: 200, y2: 100 }, props.appendMode)
          }
        >
          画框
        </button>
        <button onClick={props.onDeselect}>点空白</button>
      </div>
    );
  });
  return { default: MockPageCanvas };
});

/** 模拟设备:主输入是否为手指 + 视口宽度。 */
function stubDevice({ coarse, width }: { coarse: boolean; width: number }) {
  vi.stubGlobal("matchMedia", (query: string) => {
    const max = /max-width: (\d+)px/.exec(query);
    return {
      matches: max ? width <= Number(max[1]) : query.includes("coarse") && coarse,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    };
  });
}

async function openWithDoc() {
  const { container } = render(<App />);
  const input = container.querySelector<HTMLInputElement>('input[type="file"]')!;
  fireEvent.change(input, { target: { files: [new File(["x"], "a.pdf")] } });
  await screen.findByTestId("page");
  return container.querySelector<HTMLElement>(".app")!;
}

const draw = () => fireEvent.click(screen.getByRole("button", { name: "画框" }));
const cardCount = () => document.querySelectorAll(".qcard").length;

describe("App 触控适配", () => {
  beforeEach(() => stubDevice({ coarse: true, width: 1180 }));
  afterEach(() => void vi.unstubAllGlobals());

  it("电脑端不出现触控控件,侧栏常驻", async () => {
    stubDevice({ coarse: false, width: 1440 });
    const app = await openWithDoc();
    draw();
    expect(app.className).toBe("app");
    expect(screen.queryByRole("group", { name: "单指操作" })).not.toBeInTheDocument();
    expect(screen.queryByRole("toolbar")).not.toBeInTheDocument();
  });

  it("平板横屏只收起文档栏,竖屏两侧都收起", async () => {
    const landscape = await openWithDoc();
    expect(landscape).toHaveClass("touch", "rail-drawer");
    expect(landscape).not.toHaveClass("panel-drawer");
    document.body.innerHTML = "";

    stubDevice({ coarse: true, width: 820 });
    const portrait = await openWithDoc();
    expect(portrait).toHaveClass("rail-drawer", "panel-drawer");
  });

  it("竖屏:题目抽屉可开合,点卡片后自动收起以露出画布", async () => {
    stubDevice({ coarse: true, width: 820 });
    const app = await openWithDoc();
    draw();
    fireEvent.click(screen.getByRole("button", { name: /^题目/ }));
    expect(app).toHaveClass("open-questions");
    fireEvent.click(document.querySelector(".qcard")!);
    expect(app).not.toHaveClass("open-questions");
  });

  it("补区域:下一个框并入选中题,误点空白不取消,完成后自动退出", async () => {
    await openWithDoc();
    draw();
    fireEvent.click(screen.getByRole("button", { name: "补区域" }));
    expect(screen.getByTestId("page")).toHaveAttribute("data-append", "true");
    fireEvent.click(screen.getByRole("button", { name: "点空白" }));
    expect(screen.getByTestId("page")).toHaveAttribute("data-append", "true");

    draw();
    expect(cardCount()).toBe(1);
    expect(screen.getByText("2/2 块")).toBeInTheDocument();
    expect(screen.getByTestId("page")).toHaveAttribute("data-append", "false");

    draw();
    expect(cardCount()).toBe(2);
  });

  it("移动模式下点「补区域」临时恢复画框,完成后回到移动模式", async () => {
    await openWithDoc();
    draw();
    fireEvent.click(screen.getByRole("button", { name: "移动" }));
    expect(screen.getByTestId("page")).toHaveAttribute("data-pan", "true");
    fireEvent.click(screen.getByRole("button", { name: "补区域" }));
    expect(screen.getByTestId("page")).toHaveAttribute("data-pan", "false");
    draw();
    expect(screen.getByTestId("page")).toHaveAttribute("data-pan", "true");
  });

  it("长按微调合并成一步撤销", async () => {
    await openWithDoc();
    draw();
    const undo = screen.getByRole("button", { name: "撤销" });
    const right = screen.getByRole("button", { name: "右移" });
    fireEvent.pointerDown(right);
    await act(() => new Promise((r) => setTimeout(r, 550)));
    fireEvent.pointerUp(right);

    fireEvent.click(undo); // 撤销整次微调
    expect(cardCount()).toBe(1);
    fireEvent.click(undo); // 撤销画框
    expect(cardCount()).toBe(0);
    expect(undo).toBeDisabled();
  });

  it("移除有题目的文档要确认,取消则保留", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    await openWithDoc();
    draw();
    const remove = screen.getByRole("button", { name: "移除文档 a.pdf" });
    fireEvent.click(remove);
    expect(confirm).toHaveBeenCalledTimes(1);
    expect(cardCount()).toBe(1);

    confirm.mockReturnValue(true);
    fireEvent.click(remove);
    expect(screen.queryByTestId("page")).not.toBeInTheDocument();
  });

  it("触屏电脑:第一次用手指操作后才切到触控界面", async () => {
    stubDevice({ coarse: false, width: 1440 });
    const app = await openWithDoc();
    fireEvent.pointerUp(window, { pointerType: "mouse" });
    await act(() => new Promise((r) => setTimeout(r, 10)));
    expect(app).not.toHaveClass("touch");
    fireEvent.pointerUp(window, { pointerType: "touch" });
    await waitFor(() => expect(app).toHaveClass("touch"));
  });
});
