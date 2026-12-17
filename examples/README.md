# examples —— 合成示例数据

本目录**仅用于演示 JSON 数据格式**，全部内容为程序生成 / 虚构，
**不包含任何真实用户对话、账号或敏感信息**。

- `conversations.sample.json` —— 与官方 `conversations.json` 同构的示例，
  覆盖了 `deepseek-chat` / `deepseek-reasoner`、`THINK` 思考片段、`SEARCH`
  联网检索、`FILE` 附件、以及「服务器繁忙」重试分支等真实导出中会出现的结构。
- `user.sample.json` —— 与官方 `user.json` 同构的示例账号资料（占位字段）。

可以把这两个文件复制为 `data/` 下的 `conversations.json` / `user.json`
做一次冒烟测试（`node server.mjs`），然后再换成你自己的真实导出。
