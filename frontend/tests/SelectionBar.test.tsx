import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import SelectionBar from "../src/components/SelectionBar";

function renderBar(overrides: Partial<Parameters<typeof SelectionBar>[0]> = {}) {
  const props = {
    questionNo: 3,
    regionNo: 1,
    regionCount: 1,
    appendArmed: false,
    onAppendToggle: vi.fn(),
    onNudge: vi.fn(),
    onNudgeEnd: vi.fn(),
    onDelete: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  return { props, ...render(<SelectionBar {...props} />) };
}

describe("SelectionBar", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("显示题号;多块区域时显示第几块", () => {
    const { unmount } = renderBar();
    expect(screen.getByText("第 3 题")).toBeInTheDocument();
    expect(screen.queryByText(/块$/)).not.toBeInTheDocument();
    unmount();
    renderBar({ regionNo: 2, regionCount: 2 });
    expect(screen.getByText("2/2 块")).toBeInTheDocument();
  });

  it("点一下微调一步;长按连续微调,松手只收尾一次", () => {
    const { props } = renderBar();
    const right = screen.getByRole("button", { name: "右移" });
    fireEvent.pointerDown(right);
    expect(props.onNudge).toHaveBeenCalledTimes(1);
    expect(props.onNudge).toHaveBeenCalledWith(1, 0);

    act(() => void vi.advanceTimersByTime(600));
    const during = vi.mocked(props.onNudge).mock.calls.length;
    expect(during).toBeGreaterThan(3);
    expect(props.onNudgeEnd).not.toHaveBeenCalled();

    fireEvent.pointerUp(right);
    fireEvent.pointerLeave(right);
    act(() => void vi.advanceTimersByTime(600));
    expect(props.onNudge).toHaveBeenCalledTimes(during);
    expect(props.onNudgeEnd).toHaveBeenCalledTimes(1);
  });

  it("长按中途操作条消失:停止微调并收尾", () => {
    const { props, unmount } = renderBar();
    fireEvent.pointerDown(screen.getByRole("button", { name: "上移" }));
    unmount();
    act(() => void vi.advanceTimersByTime(600));
    expect(props.onNudge).toHaveBeenCalledTimes(1);
    expect(props.onNudgeEnd).toHaveBeenCalledTimes(1);
  });

  it("等待补区域时只留提示和取消", () => {
    const { props } = renderBar({ appendArmed: true });
    expect(screen.queryByRole("button", { name: "删除" })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "取消" }));
    expect(props.onAppendToggle).toHaveBeenCalled();
  });
});
