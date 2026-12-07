# API 参考

所有路由都在 `/api` 命名空间下,以 JSON 交换数据(上传与下载除外)。  
完整的 OpenAPI 文档由 FastAPI 在 `http://localhost:8000/docs` 自动渲染。

## 资源模型

### `PageInfo`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `index` | int | 页码,从 0 开始 |
| `width` | float | 页宽(pt,与 PDF 原始坐标一致) |
| `height` | float | 页高(pt) |
| `image_url` | string | 预览 PNG 的相对 URL |
| `image_width` | int | PNG 像素宽 |
| `image_height` | int | PNG 像素高 |

### `Region`

一道题在**某份文档**某一页上的矩形裁剪区域(pt,PDF 原始坐标)。

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `doc_id` | string | 所属文档 ID(16 位小写 hex);**逐个过与路由相同的白名单校验** |
| `page` | int (≥0) | 页码 |
| `x1` / `y1` | float (≥0) | 矩形一角 |
| `x2` / `y2` | float (≥0) | 矩形对角;后端自动 `min/max`,任意对角线画框顺序都合法 |

**关键约定**:

1. 区域自带 `doc_id` ⇒ 一道题可以跨页、跨栏、**跨多份已上传的文档**组合;
2. 坐标超出页面会被 clamp 到页界;规范化后宽或高 < 1pt 的区域直接丢弃;
3. 导出/预览时区域按列表顺序**纵向堆叠**,每个区域各自水平居中。

### `Question`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `no` | int (≥1) | 题号,导出按此排序 |
| `regions` | `Region[]`,≥1 | 按序纵向堆叠 |
| `bottom_space` | float? (0–80) | 本题单独的题目留白;不传则沿用 `ExportRequest.bottom_space` |

### `ExportRequest`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `format` | `"pdf"` \| `"pptx"` | 导出格式 |
| `bottom_space` | float (0–80,默认 20) | 题目留白百分比:题目贴左上角排布,在铺满可用区的基础上按此比例缩小(20 → 缩到 80%),右侧与下方留出作答空间;四周固定 28pt。PDF 与 PPTX 共用;单题可用 `Question.bottom_space` 覆盖 |
| `footer_text` | string?,≤50 字符 | 可选页脚署名:每页 / 每张幻灯片左下角灰字;留空不加 |
| `footer_size` | float (6–24),默认 `8` | 署名字号(pt);仅在 `footer_text` 非空时生效 |
| `footer_color` | string,`#RRGGBB`,默认 `#8c8c8c` | 署名颜色;仅在 `footer_text` 非空时生效,格式不符返回 422 |
| `source_name` | string? | 上传时的原始文件名,用于拼下载名 |
| `questions` | `Question[]`,≥1 | 切分方案 |

### `PreviewRequest`

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `question` | `Question` | 单题切分;多区域会被纵向拼接成一张 PNG |

## 路由

### `GET /api/health`

健康检查。

```bash
curl http://localhost:8000/api/health
# {"status":"ok"}
```

### `POST /api/upload`

`multipart/form-data`,字段名 `file`,内容为 PDF。**多文档组卷 = 多次调用本接口**,每份文件各得一个独立 `doc_id`。

**成功 200**:

```json
{
  "doc_id": "c5743fe2a02c4537",
  "filename": "sample.pdf",
  "page_count": 2,
  "pages": [
    { "index": 0, "width": 595, "height": 842,
      "image_url": "/api/pages/c5743fe2a02c4537/page_000.png",
      "image_width": 1587, "image_height": 2245 }
  ]
}
```

**失败**:
- `400` 非 PDF / 空文件
- `413` 超过单文件上限
- `422` PyMuPDF 无法解析(损坏或加密)
- `507` 存储空间不足

### `GET /api/pages/{doc_id}/{name}`

返回上一接口产生的预览 PNG(192 DPI)。`name` 必须匹配 `page_<3 位数字>.png`,否则 404。

### `POST /api/preview`

单题实时预览。**路由不再绑定单一文档** —— 区域自带 `doc_id`。后端按框选范围原样裁剪(不做自动去白边),把该题所有区域(可跨页/跨文档)纵向拼接成一张 PNG。

**请求体** (`PreviewRequest`):

```json
{
  "question": {
    "no": 1,
    "regions": [
      { "doc_id": "c5743fe2a02c4537", "page": 0, "x1": 40, "y1": 200, "x2": 560, "y2": 842 },
      { "doc_id": "9f21ab34cd56ef78", "page": 1, "x1": 0, "y1": 0, "x2": 595, "y2": 300 }
    ]
  }
}
```

**成功 200**:

- `Content-Type`:`image/png`
- 无任何有效区域时,返回一张 1x1 占位 PNG,并附 `X-Empty: 1`

**失败**:
- `404` 任一 `doc_id` 非法 / 不存在 / 已过期(统一文案,不区分原因)
- `500` 服务器内部异常

### `POST /api/export`

按切分方案导出 PDF 或 PPTX。同样是文档无关路由,`questions` 里引用到的所有 `doc_id` 会被逐个校验。

**请求体**:

```json
{
  "format": "pdf",
  "bottom_space": 5,
  "footer_text": "整理:张老师",
  "footer_size": 10,
  "footer_color": "#8c8c8c",
  "source_name": "2024期末数学.pdf",
  "questions": [
    { "no": 1,
      "regions": [{ "doc_id": "c5743fe2a02c4537", "page": 0, "x1": 0, "y1": 120, "x2": 595, "y2": 300 }] },
    { "no": 2,
      "regions": [
        { "doc_id": "c5743fe2a02c4537", "page": 0, "x1": 0, "y1": 300, "x2": 297, "y2": 500 },
        { "doc_id": "9f21ab34cd56ef78", "page": 1, "x1": 0, "y1": 120, "x2": 595, "y2": 240 }
      ] }
  ]
}
```

- `footer_text`(可选):每页左下角灰字署名(内置 CJK 字体,中文不乱码);留空 / 不传则不加。`footer_size` 控制字号(6–24pt,默认 8);PDF 基线固定在离页底 12pt 处、PPTX 文本框底部锚定,字号变大时向上生长。
- `source_name`(可选):后端取其主干拼出下载名 `<原名>_切割重组.<ext>`;未传或清洗后为空时回退到固定名 `试卷切割重组.<ext>`。多文档时前端约定传第一份文档的文件名。

**成功 200**:

- `Content-Type`:`application/pdf` 或 `application/vnd.openxmlformats-officedocument.presentationml.presentation`
- `Content-Disposition`:`attachment; filename*=UTF-8''<原名>_切割重组.<ext>`
- `X-Question-Count`:实际生成的题目数(字符串)

**失败**:
- `404` 任一 `doc_id` 非法 / 不存在 / 已过期
- `422` 全部区域规范化后无效(`page` 越界 / 宽高 < 1pt),或 `footer_text` 超长等模型校验失败
- `500` 服务器内部异常(`detail` 会带原因)

### 错误响应统一格式

```json
{ "detail": "中文错误描述" }
```

前端 `api.ts` 会自动抽取 `detail`,所以接口异常文案直接到用户眼前,请保持简短可读。
