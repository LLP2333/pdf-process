# 变更日志

> 倒序排列,每次代码改动都要在顶部追加一行(日期 + 简述)。  
> 体量较大的改动建议附 commit / PR 链接。

## 2026-12-25

- **适配平板 / 触屏**:原来触摸画框完全无响应,且页面左侧会被裁掉、滚不到。现在单指画框、双指翻页和缩放,工具条可切「移动」模式用单指滑动;选中框后底部出现操作条,提供微调、「补区域」(等价 Shift + 拖拽)、删除;题目卡片按住手柄拖动排序;竖屏两侧栏收成抽屉,横屏只收文档栏,页面默认适应宽度;按钮与缩放手柄放大。触控下移除已有题目的文档会先确认。设计见 `architecture.md` 第 15 条。
- **画布 Konva 层只在可视区附近挂载**,避免 iPad Safari 因画布内存超限变空白。
- **电脑端的变化**:工具条新增「适宽」;缩放以视口中心为准,不再跳位;页面比画布宽时左侧可以滚到;窗口窄于 900px 时侧栏收成抽屉;往下拖卡片时提示线画在落点一侧。
- 导出文件的临时地址保留时间由 4 秒延长到 1 分钟,避免 iPad 上确认下载较慢时失败。
- 测试:前端 +21 → 66 passed。

## 2026-12-23

- Docker 合并为单个 `pdf-process` 镜像，FastAPI 托管页面和 API。拆分测试依赖，增加成品镜像验收，入口请求上限移至 Caddy。

- Compose 使用项目网络，前端只绑定宿主机回环地址，端口可用 `PDF_PORT` 设置。后端默认单进程，补充独立 Caddy 部署和文件迁移说明。

## 2026-12-07

- **页脚署名支持自定义颜色,字号调整更顺手**:`ExportRequest` 新增 `footer_color`(`#RRGGBB`,默认灰 `#8c8c8c`),PDF / PPTX 导出与题目面板页面预览同步生效。「导出设置」里署名归为一组:字号改为滑块 + 数字框联动;颜色提供 5 个常用色块(灰 / 黑 / 红 / 蓝 / 绿)加系统调色盘自选;填了署名后在弹层里按实际字号、颜色显示效果预览,未填时字号与颜色统一禁用。测试:后端 +3(schema 默认与格式、PDF 文字颜色、PPTX run 颜色)→ 58 passed;前端 +2 → 45 passed。

- **题目面板预览切换顺序改为「裁剪 / PPT / PDF」**,与顶栏导出按钮(PPTX 在前、PDF 在后)保持一致。

- **单题「留白」滑块只在 PDF / PPT 预览下显示**:裁剪预览只显示裁剪原图,拖动留白没有任何可见反馈,因此该模式下隐藏滑块。

- **移除「自动识别(草稿)」功能**:删除画布工具条上的按钮与提示、后端 `POST /api/auto_detect/{doc_id}` 路由、`pdf_service.detect_text_layer` / `auto_detect_dividers` 及题号识别相关常量、`DividerSuggestion` / `AutoDetectResponse` 模型、前端 `autoDetect` / `draftQuestionsFromDividers`,以及只为它服务的 `scan_pdf` 测试夹具。手动框选是唯一路径。测试:后端 -9 → 55 passed;前端 -5 → 43 passed。

- **支持单独调整某一题(某一页)的留白**:题目卡片底部新增「留白」滑块,默认跟随「导出设置」的全局留白,拖动后该题使用自己的值(卡片上高亮,点「重置」恢复跟随全局);一次拖动合并为一步撤销。契约:`Question` 新增可选 `bottom_space`(0-80),后端 `pdf_service.shrink_factor` 单题优先、否则用全局值,PDF / PPTX / 页面预览共用。解决"宽而矮的题大小合适,但又窄又高的大题铺满整页高度"时只能全局调的问题。
- **移除「自动去除区域四周白边」**:删除 `auto_trim` 字段(`ExportRequest` / `PreviewRequest`)、`_content_bbox` 像素扫描与设置弹层里的复选框;区域一律按框选范围原样裁剪。旧客户端多传的 `auto_trim` 会被忽略,不报错。
- **题目面板预览方式默认改为「裁剪」**(原默认 PDF 页面预览),打开即可检查框选范围;调留白时再切到 PDF / PPT 看页面效果。
- 测试:后端 -2(去白边)+3(原样裁剪、单题留白覆盖、单题留白越界)→ 64 passed;前端 +2(`setQuestionSpace` / 卡片滑块)→ 48 passed。

## 2026-12-05

- **修复双栏试卷画框后题目顺序错乱**:之前新框按 (文档序, 页, y, x) 插入,双栏页里右栏上方的题会插到左栏下方的题之前。现在 `insertQuestionSorted` 只按 (文档序, 页) 定位,同页内按画框先后排在该页末尾;跨页补漏仍落在对应页末尾。测试:前端改 1 例、+1 双栏用例 → 46 passed。

## 2026-10-13

- **题目面板新增页面预览**:面板顶部可切换「裁剪 / PDF / PPT」(默认 PDF),PDF / PPT 模式把缩略图按导出排版放进横版 A4 / 16:9 页面框里,含页脚署名;排版由新增的 `frontend/src/exportLayout.ts` 本地计算(与后端 `build_pdf` / `build_pptx` 同一算法,改动需两边同步),拖动「题目留白」滑块即时生效,无需请求后端。测试:前端 +5(`exportLayout` 4 例、面板切换 1 例)→ 45 passed。

- **题目改为贴左上角排布,「题目留白」改为整体缩放**:之前题区置顶居中、`bottom_space` 只压缩可用高度,宽题(宽度受限)调滑块几乎无效。现在 PDF / PPTX 都先算出铺满可用区(四周 28pt)的等比缩放,再乘 `1 - bottom_space/100`,题区贴左上角、多区域左对齐堆叠,右侧与下方留白;题目面板缩略图拼接同步改左对齐。字段名 `bottom_space` 保持不变以兼容前端;默认值 40 → 20(后端 schema 与前端初始值同步)。测试:替换"50% 留白时内容位于上半页"用例为"50% 留白时内容缩到左上四分之一"。

## 2026-09-27

- **「页边距」改为「题目留白」滑块**:`ExportRequest.margin`(四周 pt)替换为 `bottom_space`(0-80,默认 40,单位为页高百分比,为老师板书留出作答空间);左 / 右 / 上固定留白 28pt(`pdf_service.PAGE_MARGIN_PT`,PPTX 共用),调大 `bottom_space` 时题目等比缩小、下方留出作答空间。前端「导出设置」的数字输入框换成 range 滑块并实时显示百分比。测试:后端新增"50% 留白时内容位于上半页"用例与 bottom_space 越界用例,前端 TopBar 改测滑块;文档同步 `api.md`、`architecture.md`、`testing.md`、`README.md`。

## 2026-07-09

- **页脚署名支持自定义字号 `footer_size`**:`ExportRequest` 新增 6-24pt(默认 8)字段;PDF 基线固定离页底 12pt、字号向上生长,PPTX 文本框高度随字号增长且底部锚定;前端「导出设置」新增"署名字号"输入(未填署名时禁用)。测试:后端 +3(schema 默认/越界、PDF span 字号、PPTX run 字号)→ 61 passed,前端 +2 → 40 passed;文档同步 `api.md`、`architecture.md`、`testing.md`。

- **交互模型重构:水平分割线 → 自由矩形框选;支持多文档组卷、页脚署名;UI 全面重设计**:
  - 契约:`Segment(page,y1,y2)` / `QuestionTrim` 废弃,改为 `Region(doc_id, page, x1, y1, x2, y2)`(区域自带 doc_id,可跨页/跨栏/跨文档组题);`ExportRequest` 新增 `footer_text`(≤50 字,每页左下角 8pt 灰字署名,PDF 用内置 CJK 字体 `china-s`,PPTX 加文本框);`POST /api/preview/{doc_id}`、`/api/export/{doc_id}` 改为文档无关路由 `POST /api/preview`、`POST /api/export`,请求体内所有 doc_id 逐个过白名单,任一失效整体 404。
  - 后端:`pdf_service` 全面转 regions;自动去白边升级为 **x/y 双向**(PIL `point().getbbox()` 一次拿内容包围盒);多区域堆叠时每段各自水平居中(修掉旧版窄段左贴齐);`build_pdf / build_pptx / render_regions_to_png / render_question_preview` 接收 `dict[doc_id, Path]` 支持多文档;预览渲染 DPI 144→192(画布放大 200% 仍清晰)。
  - 前端重写:三栏工作区(左文档栏 / 中深色画布 / 右题目面板)+ 顶栏(撤销重做 + 导出设置弹层 + 导出按钮);画布拖拽画框、Shift+拖拽给选中题追加区域、Konva Transformer 八向缩放、Delete 删除、方向键微调(长按只占一步撤销)、Cmd/Ctrl+Z 撤销重做(栈深 50)、缩放控件 50%-200%;右栏每题实时缩略图(300ms 防抖 + fingerprint)+ 拖拽重排 + "是否导出"勾选 + 删除,预览弹窗与二次裁剪滑块整体废弃;多文件上传(首屏与文档栏共用),Word 文档以「另存为 PDF」引导文案替代程序内转换;自动识别降级为画布工具条上的辅助按钮,识别结果转成整页宽草稿框供手动微调(只替换当前文档的纯本文档题)。
  - 新增 `editorState.ts`(纯函数状态机 + History)与 `palette.ts`;删除 `dividers.ts`、`PdfPage/PreviewModal/QuestionList/ExportPanel` 及其测试。
  - 测试:后端 58 passed(多文档组题、横向裁剪生效、footer 正反例、请求体 doc_id 白名单等),前端 38 passed(editorState 19 例、api、QuestionPanel、TopBar),`npm run build` 通过;文档同步 `docs/api.md`、`docs/architecture.md`、`docs/testing.md`。

## 2026-06-24

- **预览弹窗逐题"是否导出"开关**:
  - `App.tsx` 新增顶层状态 `excludedQuestions: Record<string, true>`(反向记录被排除的题,默认导出),与 `adjustments` 共用孤儿清理 effect;`reset / onUploaded / clearDividers / handleAutoDetect` 切换分割线时同步清空。
  - `PreviewModal` 卡片头部加入复选框 `aria-label="第 N 题是否导出"`,默认勾选;取消时整张卡 `opacity: 0.6` + 题号删除线 + 红色"不导出"徽标。头部副标题文案动态显示 `X / Y 道题将导出`,底部按钮文案带 `(N)` 计数;`includedCount === 0` 时按钮禁用 + 文字提示"请至少勾选一题"。
  - `doExport`:先按 `excludedQuestions` 过滤、再 `applyAdjustment`、再丢空段,最后 `map((q, idx) => ({...q, no: idx + 1}))` **重新连续编号**避免后端按 `no` 排序后题号跳变。后端契约不需改动。
  - 测试 +5 用例:勾选/取消的回调与题 id、卡片灰显 className + "不导出"徽标、头部计数文案、全排除时按钮禁用 (0)、`/api/export` 请求体不含被排除题 + 剩余题号被重新编号。

- **新增「自动识别题号」一键给出草稿分割线**:
  - 后端 `pdf_service.detect_text_layer` 用"每页可提取字符数 ≥ 20"判定是否文字版,扫描件直接拦截;`pdf_service.auto_detect_dividers` 行首正则 `^\s*\d{1,3}\s*[\.\、\)\)]\s*\S` + 左栏过滤(`bbox.x0 < 页宽×0.5`)+ "差为 1 的最长升序链" DP 过滤误判,链上每个题号上方 6pt 一条分割线,末尾补一条"最后一题所在页底部 -6pt",N 题刚好切出 N+1 条线。
  - 新增 `POST /api/auto_detect/{doc_id}` + `schemas.AutoDetectResponse / DividerSuggestion`,扫描件 / 无题号匹配 / 已识别 N 题三种业务结果通过 `is_text` + `dividers` + `message` 字段统一在 200 响应内区分,前端展示用户中文提示。
  - 前端 `ExportPanel` 顶部新增「✨ 自动识别题号」按钮 + 结果提示条(`info / warn / error` 三色);`App.handleAutoDetect` 在识别成功时用结果替换 `dividers` 并清空 `adjustments`,扫描件 / 失败时只展示提示不动用户已有分割线。
  - 文档同步 `docs/api.md`、`docs/architecture.md`。
  - 测试:后端 +6 用例(`detect_text_layer` 正反例、`auto_detect_dividers` N+1 条/噪音过滤/扫描件/孤立题号、`/api/auto_detect` 正反例 + 404),前端 +6 用例(`api.autoDetect` 正反例、ExportPanel 按钮 / 加载态 / 提示样式)。

## 2026-06-15

- **新增 Windows 桌面客户端 + CI 自动出包**:`desktop/launcher.py` 把后端 uvicorn(后台线程)与前端 `dist/` 同源挂在一个进程/端口,主线程用 Tkinter 提供「打开网页 / 打开数据目录 / 停止并退出」启停窗口,用户仍走本地浏览器;`desktop/exam_splitter.spec`(PyInstaller onefile + `collect_all`)+ `desktop/requirements.txt` 负责打包;新增 `.github/workflows/build-windows.yml`,在 `windows-latest` 上 `npm run build` → `pyinstaller` 产出 `ExamSplitter.exe`,手动触发上传 Artifact、打 `v*` tag 时附到 Release。数据目录落 `%LOCALAPPDATA%\ExamSplitter`。文档同步 `docs/architecture.md`、`docs/development.md`。

## 2026-06-07

- **左侧栏支持折叠 + 宽度适配平板**:`App` 新增 `sideCollapsed` 状态;`ExportPanel` 标题栏加折叠按钮,折叠后左栏收成 `--rail-w`(40px)细条、整条即「展开」按钮(竖排标签)。`.workspace` 侧栏宽度改用 `--side-w` 变量,在 1024 / 820 / 640px 断点逐级收窄,适配平板横竖屏。
- **导出文件名带上原始文件名**:`POST /api/export` 新增可选入参 `source_name`,后端据此拼出下载名 `<原名>_切割重组.<ext>`(清洗路径/非法字符,空则回退 `试卷切割重组.<ext>`);前端 `exportFile` 透传 `doc.filename` 并同步兜底逻辑。
- **新增网站标签页图标**:`frontend/public/favicon.svg`(品牌渐变 + 剪刀),`index.html` 引用 `/favicon.svg`。

## 2026-06-06 (后)

- **部署形态:接入外部反代专用网络 `qvqw`**。
  - `backend` 与 `frontend` 两个 service 都加 `networks: [qvqw]`,顶层声明 `networks.qvqw.external: true`。
  - 删除 `frontend.ports: 8080:80`(不再向宿主暴露),只保留 `expose: "80"`;由外层反代(nginx-proxy / Caddy / traefik)通过 `http://exam-splitter-frontend:80` 接管对外。
  - 外层反代容器也需要加入 `qvqw` 才能 DNS 解析到 frontend;`client_max_body_size` 必须与后端 `MAX_UPLOAD_MB` 联动。
  - 首次启动需 `docker network create qvqw`,文档已补到 `docs/development.md`。

## 2026-06-06

- **公网部署安全加固 + 资源配额(全部可在 compose 配置)**。
  - **doc_id 严格白名单**(`^[a-f0-9]{16}$`):`page_image / preview / export` 三条带 `{doc_id}` 的路由开头统一调 `_require_doc()`,非法格式(`..`、URL 编码、长度异常等)和"不存在/过期"全部返回 404,不再泄露差异。
  - **单文件上传上限**:新增 `EXAM_SPLITTER_MAX_UPLOAD_MB`(默认 64MB)。上传路由改为 1MB 流式写盘,超限立刻 413 并清掉半成品,避免攻击者刻意发超大流量塞满磁盘。
  - **总存储软上限 + LRU 自动清理**:新增 `EXAM_SPLITTER_MAX_STORAGE_MB`(默认 2GB,`uploads + outputs` 合并计算)与 `EXAM_SPLITTER_PROTECT_SECONDS`(默认 5min 保护期)。`storage.maintenance()` 增强为两阶段:① 按 `RETENTION_SECONDS` 清过期;② 总占用超软上限时按 mtime 升序清"保护期外"的旧 doc,直到降至 80% 水位。upload 路由完成后做软上限兜底校验,清不下来就回滚并 507。
  - **nginx 反代联动**:`frontend/nginx.conf` → `frontend/default.conf.template`,通过 `nginx:alpine` 镜像内置的 envsubst 把 compose 的 `CLIENT_MAX_BODY_SIZE`(默认 80m)注入 `client_max_body_size`,确保 nginx 不会先于后端把大文件砍掉。
  - **compose.yaml** 全面改成 `${VAR:-默认值}` 形式,所有上述变量都可以通过 `.env` 覆盖。
  - 新增 4 条后端测试:`test_invalid_doc_id_rejected_uniformly`、`test_upload_oversize_rejected`、`test_upload_triggers_lru_when_over_storage_cap`、`test_upload_lru_respects_protect_window`。

## 2026-06-05 (傍晚 2)

- **修复 bug:跨页题用「底部再裁」碰到第一页页脚("第 1 页(共 2 页)")就拉不动**。
  原实现 trim 只对 `segments[-1]` 单点应用,吃完最后一段就停;但跨页题的页脚在
  `segments[0]` 末尾,根本碰不到。
  - 后端 `_normalize_segments` 改为 **跨段级联**:`bottom` 吃完最后一段后剩余量
    继续吃前一段,`top` 同理向后累积。
  - 前端 `PreviewModal` 的 `AdjustRow` 滑块上限从 120 提到 1000,数字框上限从
    500 提到 2000;另外 `value > slider_max` 时滑块显示截断到 max,但数字框保留
    真实值,避免拖动滑块时反向回弹。
  - 新增 3 条后端测试:top 跨段、bottom 吃穿后吃第一页页脚(用户报的现场)、全段被吃光返回空。

## 2026-06-05 (傍晚)

- **修复 bug:跨页题的「顶部再裁」/「底部再裁」会被 `auto_trim` 吞掉**。
  原实现在前端就把 `top/bottom` 直接加到 segments 的 `y1/y2` 上,导致后端的
  `_content_y_range` 像素扫描结果 `max(clip.y0, ty0)` / `min(clip.y1, ty1)`
  把"用户调的量 < 自动去白边量"的部分整段吃掉,**视觉上调了等于没调**(尤其是
  跨页题的顶部,因为 segments[0] 的上边界往往恰好落在页面白边里)。
  - 新增 `QuestionTrim` 资源模型;`Question` 多一个可选 `trim: { top, bottom }` 字段。
  - 后端 `_normalize_segments` 改为:**先**对每段做 `auto_trim`,**再**对第一/
    最后一段单独应用 `trim.top` / `trim.bottom`。trim 永远是最后一刀,不会被吞。
  - 前端 `applyAdjustmentToQuestion` 不再 mutate `segments`,改为把 `top/bottom`
    挂到 `question.trim` 上发出去。过度裁剪的丢弃逻辑统一交后端 `_normalize_segments`。
  - 新增后端测试 3 个:trim 在 auto_trim 之后生效、跨页 top/bottom 各自落到第一/
    最后一段、过度裁剪丢弃整段;前端 dividers / PreviewModal 测试更新到新契约。

## 2026-06-05 (下午)

- **修复语义 bug**:`buildQuestionsFromDividers` 不再把文档首末视为隐式边界。
  现在 N 条分割线产生 **N-1 道题**(且至少需要 2 条),第一条线以上、最后一条线以下的内容
  会被自动忽略 —— 用户可借此排除页眉 / 页脚 / 页码。
- **预览改为弹窗 + 二次裁剪**:
  - 移除右侧 `PreviewPanel`,改回两列布局。
  - 导出面板挂上「预览裁剪效果」按钮,点开 `PreviewModal`:逐题展示拼接 PNG,
    每张图下方有「顶部再裁(pt)」「底部再裁(pt)」两个滑块 + 数字输入,
    实时刷新该题预览;弹窗底部直接「确认并导出 PDF / PPTX」。
  - `App` 增加 `adjustments: Record<questionId, {top,bottom}>` state;
    每道派生题目带稳定 `id = ${prevDivId}|${nextDivId}`,二次裁剪能跨编辑保留,
    分割线被删时孤儿 adjustments 会被清理。
  - `applyAdjustmentToQuestion`:把 top/bottom 加到第一/末段的 y1/y2;过度裁剪时丢弃越界段。
- 文案微调:
  - 「页面留白(pt)」→「页边距(pt)」,加 tooltip 解释。
  - `QuestionList` 题目卡片「N 段」→「跨 N 页(pX,pY)」或「第 N 页」更直观;有二次裁剪显示 ✎ 角标。
- 测试:前端 +8 用例(`dividers` 推导新语义 + `applyAdjustmentToQuestion` + `PreviewModal` 5 个);
  共 **前端 33 passed / 后端 30 passed**。

## 2026-06-05

- 交互模型重构:从「画起止行」改为「单击加分割线」。
  - 前端数据模型由 `Question[]` 改为 `Divider[]`,新增 `src/dividers.ts` 把分割线推导为题目(跨页拆段);相邻分割线之间即一道题,文档首末为隐式边界。
  - `PdfPage` 重写:单击空白处 = 新建分割线、拖动 = 调整 y、Shift+单击线 = 删除、× 按钮 = 删除;选中题目时在 PDF 上叠加绿色高亮。
  - 新增 `PreviewPanel` 右栏:debounce + 串行调用 `/api/preview/{doc_id}` 拉取每题拼接预览 PNG,实时呈现导出效果。
  - 导出面板移到左栏顶部,新增「自动去除题目上下白边」复选框(默认开启)。
- 后端:
  - `pdf_service` 新增 `_content_y_range` 像素扫描去白边、`render_question_preview` 单题拼接预览;`_normalize_segments` / `build_pdf` / `render_segments_to_png` / `build_pptx` 全部支持 `auto_trim` 开关。
  - `schemas` 新增 `PreviewRequest`,`ExportRequest` 增加 `auto_trim: bool = True`。
  - `main` 新增 `POST /api/preview/{doc_id}`,无效题返回 1x1 占位 PNG + `X-Empty: 1`。
- 样式:`.app` 用 `height: 100%` 修复整页溢出导致的滚动失效;`.workspace` 改三列布局(左:导出+题目 / 中:PDF / 右:预览),窄屏自动降级隐藏预览栏。
- 测试:后端 +6 用例(去白边正反例 + 预览接口 3 个 + schemas 默认值),共 30 passed;前端 +10 用例(`dividers` 7 个 + `PreviewPanel` 4 个 + ExportPanel/QuestionList 适配),共 25 passed。
- 文档:`docs/api.md` 补 `PreviewRequest` / 预览路由 / `auto_trim` 字段;`docs/architecture.md` 同步模块与设计决策。

## 2026-06-02

- 目录上提(三):
  - 把原 `exam-splitter/` 下所有内容上提到仓库根,删除外层包装目录与外层旧 `.git`(待重建)。
  - `.cursor/rules/*.mdc`、`.cursorignore`、`.gitignore`、`.dockerignore` 全部下沉到项目根,内部 `exam-splitter/...` 前缀全部去除;文档(`README.md`、`docs/development.md`、`docs/testing.md`、`docs/architecture.md`)同步更新。
  - 后续直接以本目录为项目根打开。

- 工程化重构(二):
  - `backend/pytest.ini` 增加 `-p no:cacheprovider`,避免本地产生 `.pytest_cache/` 污染。

- 工程化重构(一):
  - 把旧版 Flask 单体(`split_exam.py / webapp.py / templates / Dockerfile / docker-compose.yml / requirements.txt / preview / assets`)整体替换为 FastAPI + React 工程化版本。
  - 引入 `docs/`(架构 / 开发 / API / 测试 / 变更日志 / 贡献指南),`README.md` 仅留终端用户视角。
  - 后端补齐 docstring 与 FastAPI 路由 `summary/description`;`@app.on_event("startup")` 升级到 `lifespan`。
  - 后端引入 `pytest`,新增 22 个用例(schemas / storage / pdf_service / ppt_service / API 集成)。
  - 修复 `pdf_service.build_pdf` 在「所有段无效」时调用 PyMuPDF `save` 抛 `ValueError: cannot save with zero pages` 的问题,改为返回 0,让上层路由返回 422。
  - `ppt_service.build_pptx` 同步语义修正(`made == 0` 时不写文件)。
  - 前端引入 `vitest + jsdom + @testing-library/react`,新增 10 个用例(`api.ts` 5 个 / `QuestionList` 3 个 / `ExportPanel` 2 个)。
  - 新增 `.cursorignore` 与 `.cursor/rules/{project-core,backend,frontend}.mdc` 工程规则文件,强化「接口注释 / 文档同步 / 跑通测试」三项强制约定。

## 2026-06-02(更早)

- 首次落地工程化版本:
  - 后端 FastAPI + PyMuPDF + python-pptx,前端 Vite + React + TS + react-konva。
  - 三个核心接口:`POST /api/upload`、`GET /api/pages/{doc_id}/{name}`、`POST /api/export/{doc_id}`。
  - Docker Compose:`backend`(uvicorn)+ `frontend`(Nginx + `/api` 反代),宿主 8080 暴露。
