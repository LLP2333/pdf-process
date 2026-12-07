"""PDF 渲染与按用户切分方案重组导出。

- `render_preview()`:把 PDF 的每页渲染成 PNG,供前端在画布上框选题目区域。
- `build_pdf()`:按前端提交的题目-区域方案,矢量裁剪并贴到横版 A4 上,
  一题一页。沿用项目原始思路:`show_pdf_page(target, doc, page, clip=clip)`,
  公式 / 表格 / 图形 100% 保留原貌。区域可来自多份文档(跨卷组题)。
- `render_question_preview()`:把一道题(可能跨页/跨文档)纵向拼接成单张 PNG,供前端实时预览。
"""
from __future__ import annotations

from io import BytesIO
from pathlib import Path

import fitz  # PyMuPDF

from .schemas import PageInfo, Question

# PDF 原始 72dpi → 约 2.7 倍清晰度。画布支持放大到 200%,144dpi 底图会糊,
# 192dpi 在清晰度与 PNG 体积之间取平衡(A4 宽 ≈ 1587px)。
PREVIEW_DPI = 192

# 导出页四周的固定留白(pt);题目贴左上角排布,再按请求的 bottom_space(百分比)整体缩小,
# 右侧与下方自然留出作答空间。PPTX 导出共用此常量。
PAGE_MARGIN_PT = 28.0

# 页脚署名的排版常量:左下角灰字,固定贴着纸面左下角(不随题目留白变化,
# 因为题区置顶排布,底部天然留白,固定位置能保证多页产物署名整齐一致)。
# 字号由请求的 footer_size 控制(6-24pt,默认 8),颜色由 footer_color 控制(#RRGGBB,默认灰)。
FOOTER_DEFAULT_FONT_SIZE = 8.0
FOOTER_MARGIN_X = 18.0
FOOTER_BASELINE_FROM_BOTTOM = 12.0
FOOTER_DEFAULT_COLOR = "#8c8c8c"

def open_doc(pdf_path: Path) -> fitz.Document:
    """打开 PDF 文档。封装一层方便测试 mock 与未来切换其它后端。"""
    return fitz.open(pdf_path)


def _open_all(doc_paths: dict[str, Path]) -> dict[str, fitz.Document]:
    """按 doc_id 批量打开多份源 PDF;任一失败时回滚关闭已打开的,避免句柄泄漏。"""
    docs: dict[str, fitz.Document] = {}
    try:
        for doc_id, path in doc_paths.items():
            docs[doc_id] = open_doc(path)
    except Exception:
        _close_all(docs)
        raise
    return docs


def _close_all(docs: dict[str, fitz.Document]) -> None:
    """关闭 `_open_all` 打开的所有文档(单个 close 失败不影响其余)。"""
    for doc in docs.values():
        try:
            doc.close()
        except Exception:  # noqa: BLE001 - 关闭失败无补救手段,继续关剩下的
            pass


def render_preview(pdf_path: Path, image_dir: Path, image_url_prefix: str) -> list[PageInfo]:
    """逐页渲染预览 PNG 到 `image_dir`,并返回各页元信息。

    Args:
        pdf_path: 已上传的 PDF 路径(只读)。
        image_dir: 预览图输出目录,函数会自动 mkdir。
        image_url_prefix: 拼接 `image_url` 时的前缀(通常是 `/api/pages/<doc_id>`)。

    Returns:
        与 PDF 页一一对应的 `PageInfo` 列表;`index` 从 0 开始,
        `width`/`height` 以 pt 为单位(与前端画框时坐标系一致)。
    """
    image_dir.mkdir(parents=True, exist_ok=True)
    pages: list[PageInfo] = []
    doc = open_doc(pdf_path)
    try:
        zoom = PREVIEW_DPI / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        for i in range(doc.page_count):
            page = doc[i]
            pix = page.get_pixmap(matrix=matrix, alpha=False)
            out = image_dir / f"page_{i:03d}.png"
            pix.save(out.as_posix())
            pages.append(
                PageInfo(
                    index=i,
                    width=page.rect.width,
                    height=page.rect.height,
                    image_url=f"{image_url_prefix}/page_{i:03d}.png",
                    image_width=pix.width,
                    image_height=pix.height,
                )
            )
    finally:
        doc.close()
    return pages


def _normalize_regions(
    question: Question,
    docs: dict[str, fitz.Document],
) -> list[tuple[str, int, fitz.Rect]]:
    """把用户给的 `(doc_id, page, x1, y1, x2, y2)` 规范化为可直接裁剪的矩形列表。

    流程:
    1. `doc_id` 不在 `docs` 里(理论上路由层已校验,防御性兜底)→ 丢弃;
    2. 自动 `min/max` 以兼容任意对角线画框顺序;
    3. 越界(`page` 不在 `[0, page_count)`)或宽/高 < 1pt 的区域直接丢弃;
    4. 坐标按页面边界 clamp。

    框本身就是裁剪边界:不再做任何"自动去白边",用户框多大就导出多大。

    Returns:
        `(doc_id, page_index, rect)` 元组列表,顺序与 `question.regions` 一致。
    """
    out: list[tuple[str, int, fitz.Rect]] = []
    for region in question.regions:
        doc = docs.get(region.doc_id)
        if doc is None:
            continue
        if region.page < 0 or region.page >= doc.page_count:
            continue
        page = doc[region.page]
        pr = page.rect
        x0 = max(pr.x0, min(region.x1, region.x2))
        x1 = min(pr.x1, max(region.x1, region.x2))
        y0 = max(pr.y0, min(region.y1, region.y2))
        y1 = min(pr.y1, max(region.y1, region.y2))
        if x1 - x0 < 1 or y1 - y0 < 1:
            continue
        out.append((region.doc_id, region.page, fitz.Rect(x0, y0, x1, y1)))
    return out


def shrink_factor(question: Question, default_space: float) -> float:
    """题目的整体缩放系数 `1 - 留白/100`:单题设置优先,否则用全局留白。PPTX 导出共用。"""
    space = question.bottom_space if question.bottom_space is not None else default_space
    return 1 - space / 100


def hex_to_rgb(color: str) -> tuple[int, int, int]:
    """把 `#RRGGBB` 解析成 0-255 的三元组(格式已由 schema 校验)。PPTX 导出共用。"""
    value = color.lstrip("#")
    return int(value[0:2], 16), int(value[2:4], 16), int(value[4:6], 16)


def _draw_pdf_footer(
    page: fitz.Page,
    text: str,
    font_size: float = FOOTER_DEFAULT_FONT_SIZE,
    color: str = FOOTER_DEFAULT_COLOR,
) -> None:
    """在页面左下角画一行署名(字号、颜色可调,默认灰色)。

    Why 用内置 CJK 字体 `china-s`:默认 `helv` 不含中文字形,中文署名会变乱码;
    `china-s` 是 PyMuPDF 自带的 CID 字体,无需外部字体文件即可覆盖中日韩 + ASCII。
    基线固定在离页底 12pt 处:字号变大时向上生长,不会撞到纸面下缘。
    """
    page.insert_text(
        fitz.Point(FOOTER_MARGIN_X, page.rect.height - FOOTER_BASELINE_FROM_BOTTOM),
        text,
        fontsize=font_size,
        fontname="china-s",
        color=tuple(c / 255 for c in hex_to_rgb(color)),
    )


def build_pdf(
    doc_paths: dict[str, Path],
    out_path: Path,
    questions: list[Question],
    bottom_space: float,
    footer_text: str | None = None,
    footer_size: float = FOOTER_DEFAULT_FONT_SIZE,
    footer_color: str = FOOTER_DEFAULT_COLOR,
) -> int:
    """根据用户给的切分方案,生成一题一页的横版 A4 PDF(区域可来自多份文档)。

    实现思路:对每题先把所有区域并到「最大宽度 + 总高度」,先算出恰好铺满
    A4 横版可用区的等比缩放,再乘以 `(1 - 留白/100)` 整体缩小(留白优先取该题自己的
    `Question.bottom_space`,未设置时用全局 `bottom_space`);
    题区贴左上角排布,各区域左对齐纵向堆叠,右侧与下方留白。使用 `page.show_pdf_page(target, src, page, clip=clip)`
    做矢量裁剪,公式 / 表格 / 图形 100% 保留。

    Args:
        doc_paths: `doc_id -> 源 PDF 路径`,支持一次导出引用多份文档。
        bottom_space: 全局题目留白百分比(0-80):题目在"铺满可用区"基础上缩小的比例,
            0 表示尽量铺满,40 表示缩到 60%。四周固定留 `PAGE_MARGIN_PT`。
            单题可用 `Question.bottom_space` 覆盖。
        footer_text: 可选页脚署名,每页左下角灰字。
        footer_size: 署名字号(pt),仅在 footer_text 非空时使用。
        footer_color: 署名颜色(`#RRGGBB`),仅在 footer_text 非空时使用。

    Returns:
        实际写入的题目数(过滤掉空区域的题目后)。
    """
    docs = _open_all(doc_paths)
    out = fitz.open()
    try:
        page_rect = fitz.paper_rect("a4-l")
        page_width, page_height = page_rect.width, page_rect.height
        margin = PAGE_MARGIN_PT
        avail_w = page_width - 2 * margin
        avail_h = page_height - 2 * margin
        made = 0
        for q in sorted(questions, key=lambda x: x.no):
            regions = _normalize_regions(q, docs)
            if not regions:
                continue
            common_w = max(rect.width for _, _, rect in regions)
            total_h = sum(rect.height for _, _, rect in regions)
            if common_w <= 0 or total_h <= 0:
                continue
            scale = min(avail_w / common_w, avail_h / total_h) * shrink_factor(q, bottom_space)
            page = out.new_page(width=page_width, height=page_height)
            y = margin
            for doc_id, pno, clip in regions:
                tw = clip.width * scale
                th = clip.height * scale
                target = fitz.Rect(margin, y, margin + tw, y + th)
                page.show_pdf_page(target, docs[doc_id], pno, clip=clip)
                y += th
            if footer_text:
                _draw_pdf_footer(page, footer_text, font_size=footer_size, color=footer_color)
            made += 1
        if made == 0:
            # PyMuPDF 不支持保存 0 页 PDF;此时把决定权交给上层(返回 422)
            return 0
        out.save(out_path.as_posix(), deflate=True, garbage=4)
        return made
    finally:
        out.close()
        _close_all(docs)


def render_regions_to_png(
    doc_paths: dict[str, Path],
    question: Question,
    dpi: int = 220,
) -> list[bytes]:
    """把一道题的每个区域裁剪渲染为 PNG 字节流,供 PPTX 插入图片使用。

    DPI 默认 220:在保持文字清晰的同时控制单题 PNG 大小,
    课堂投影场景完全够用。需要更高清可调高(注意 PPTX 体积线性增长)。
    """
    images: list[bytes] = []
    docs = _open_all(doc_paths)
    try:
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        for doc_id, pno, clip in _normalize_regions(question, docs):
            pix = docs[doc_id][pno].get_pixmap(matrix=matrix, clip=clip, alpha=False)
            images.append(pix.tobytes("png"))
    finally:
        _close_all(docs)
    return images


def render_question_preview(
    doc_paths: dict[str, Path],
    question: Question,
    dpi: int = 110,
) -> bytes | None:
    """把一道题的所有区域纵向拼接为单张 PNG,供前端题目面板实时预览。

    多区域拼接策略:以最大区域宽为画布宽,逐段左对齐粘贴(与导出排版一致);
    若该题无任何有效区域(全越界 / 全空)返回 None。
    DPI 默认 110:预览质量足够分辨字形,又能压住单张图的体积。
    """
    from PIL import Image  # 局部导入避免顶层依赖泄漏

    docs = _open_all(doc_paths)
    try:
        regions = _normalize_regions(question, docs)
        if not regions:
            return None
        zoom = dpi / 72.0
        matrix = fitz.Matrix(zoom, zoom)
        tiles: list[Image.Image] = []
        for doc_id, pno, clip in regions:
            pix = docs[doc_id][pno].get_pixmap(matrix=matrix, clip=clip, alpha=False)
            tiles.append(Image.open(BytesIO(pix.tobytes("png"))).convert("RGB"))
        if not tiles:
            return None
        canvas_w = max(tile.width for tile in tiles)
        canvas_h = sum(tile.height for tile in tiles)
        canvas = Image.new("RGB", (canvas_w, canvas_h), color=(255, 255, 255))
        y = 0
        for tile in tiles:
            canvas.paste(tile, (0, y))
            y += tile.height
        buf = BytesIO()
        canvas.save(buf, format="PNG", optimize=True)
        return buf.getvalue()
    finally:
        _close_all(docs)
