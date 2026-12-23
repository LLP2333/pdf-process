# Exam Splitter — 开发文档

> 这里是工程的「源代码注释」级文档:架构、本地开发、API、测试、变更记录、贡献指南。
> 所有代码变更都必须同步更新本目录下相关文档,并跑通测试再提交。
> 终端用户使用说明请看 [`../README.md`](../README.md)。

## 目录

- [架构总览](./architecture.md):前后端职责、数据流、目录结构、关键设计决策。
- [开发环境](./development.md):本地起后端 / 前端,常用脚本。
- [服务器部署](./deployment.md)：Compose、独立 Caddy、数据迁移和验收。
- [API 参考](./api.md):接口签名、请求/响应模型、错误码与示例。
- [测试](./testing.md):pytest 与 vitest 使用、测试覆盖与新增测试规范。
- [变更日志](./CHANGELOG.md):每次代码改动的简要记录(必填)。
- [贡献指南](./contributing.md):代码风格、提交流程、文档同步要求。
