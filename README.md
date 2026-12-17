# ds_reader · DeepSeek 聊天记录阅读器

> 本地运行、零依赖的 DeepSeek 导出数据阅读器：浏览全部会话、全文搜索、回顾深度思考过程、
> 查看联网检索与附件，并一键导出 Markdown / HTML。
>
> English: a local-first, zero-dependency reader for the official DeepSeek data export.
> It **never** uploads your conversations — everything runs on your machine.

- 数据全部在本地处理，**不上传、不联网**（页面不含任何外部脚本）；
- 无需安装 npm 依赖，只要 Node.js ≥ 18；
- 内置对官方导出 JSON 的完整解析，见下文「[JSON 数据格式](#json-数据格式)」。

---

## 快速开始

```bash
# 1. 准备数据：把 DeepSeek 官方导出的文件放入 data/ 目录
#    data/conversations.json   （必填：全部会话）
#    data/user.json            （可选：账号资料）

# 2. 启动（首次会自动建索引，约数秒）
node server.mjs
# 或：./bin/start.sh   （Windows: bin\start.bat）

# 3. 浏览器打开
#    http://127.0.0.1:8787
```

可选环境变量：`PORT`（默认 8787）、`HOST`（默认 127.0.0.1）、`DATA_DIR`（数据目录路径）。
命令 `node server.mjs --build-only` 只重建索引不启动服务。

> 提示：`examples/` 目录提供**完全虚构**的同构示例（`conversations.sample.json`、
> `user.sample.json`），复制到 `data/` 即可先跑通程序，再替换成自己的数据。

---

## 功能

| 能力 | 说明 |
| --- | --- |
| 数据概览 | 会话 / 消息 / 字数统计、每月活跃、模型占比、内容构成、最长对话 Top 12 |
| 会话列表 | 全文搜索（多关键词、拉丁字母大小写不敏感）、按「深度思考 / 联网 / 附件 / 含重试」筛选、最新 / 最早 / 最长排序、滚动分页 |
| 阅读器 | 接近 DeepSeek 客户端的对话流：用户消息气泡、AI 回复卡片、`THINK` 思考过程折叠回顾、联网来源列表、附件展示、错误态 |
| 分支还原 | 「重新生成 / 服务器繁忙重试」与「分支对话」自动折叠分组 |
| 长内容 | 超长消息分段渐进加载，大会话（百万字级）流畅浏览；「对话大纲」抽屉快速跳转 |
| 导出 | 单会话 Markdown / 独立 HTML；复制单条 / 全文 |

---

## JSON 数据格式

以下为 DeepSeek 官方「数据导出」功能产生的 JSON 结构说明。程序解析的核心就是这两个文件：
`conversations.json`（全部对话）与 `user.json`（账号资料）。

### 1. `user.json` —— 账号资料（可选）

```json
{
  "user_id": "ee7e3f01-...-a13d-07747f753523",
  "email": null,
  "mobile": { "mobile_number": "15064063328", "area_code": "+86" },
  "oauth_profiles": [
    {
      "provider": "WECHAT",
      "profile_json": "{\"provider\":\"WECHAT\",\"id\":\"...\",\"name\":\"长帆\",\"picture\":\"https://static.deepseek.com/user-avatar/...\",\"locale\":\"zh_CN\",\"email\":null}"
    }
  ]
}
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `user_id` | string | 用户 UUID |
| `email` | string \| null | 绑定邮箱 |
| `mobile` | object \| null | 手机号：`mobile_number` + `area_code`（程序展示时会脱敏为 `150\*\*\*\*3328`） |
| `oauth_profiles` | array | 登录渠道，`profile_json` 内嵌一段 JSON 字符串（昵称 `name`、头像 `picture` 等） |

### 2. `conversations.json` —— 会话记录

顶层是**数组**，每个元素是一个会话（conversation）：

```jsonc
[
  {
    "id": "13ce8b9c-...-e9aa983566a5",   // 会话 UUID
    "title": "有人说deepseek是抄袭ChatGPT的…", // 会话标题（用户首问的摘要）
    "inserted_at": "2025-01-30T17:51:40.588000+08:00", // 创建时间
    "updated_at": "2025-01-30T17:51:58.556000+08:00",  // 最近更新时间
    "mapping": { ... }                   // 消息树（见下）
  }
]
```

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `id` | string | 会话 UUID，全库唯一 |
| `title` | string | 会话标题 |
| `inserted_at` | string | 创建时间（ISO-8601，含时区偏移） |
| `updated_at` | string | 最近更新时间 |
| `mapping` | object | 全部消息节点组成的一棵树，键为节点 id |

### 3. `mapping` —— 消息树

`mapping` 的每个键是一个**节点 id**，节点值为：

```jsonc
{
  "id": "2",            // 本节点 id
  "parent": "1",        // 父节点 id（根节点为 null）
  "children": ["4", "7"], // 子节点 id 列表
  "message": {          // 消息内容；根节点为 null
    "model": "deepseek-reasoner",
    "inserted_at": "2025-05-06T11:10:49.427000+08:00",
    "fragments": [ ... ]
  }
}
```

- 特殊节点 `"root"` 是树的根：`{ "id":"root", "parent":null, "children":[...], "message":null }`；
- 树的走向：`root → 用户消息 → AI 回复 → 用户消息 → …`；
- **角色判定**：一个节点的 `fragments` 中若含 `REQUEST` 片段 → 该消息属于**用户**；
  否则（`THINK` / `RESPONSE` / `SEARCH` 等开头）→ 属于 **AI**；
- 每条消息上 `model` 表示发起该消息时使用的模型：`deepseek-chat`（普通对话）或
  `deepseek-reasoner`（深度思考 / R1）。

### 4. `message.fragments` —— 消息片段

`fragments` 是**有序数组**，代表这一条消息在界面上依次出现的内容块。
官方导出可能出现以下片段类型：

| `type` | 属于 | 含义 | 其它字段 |
| --- | --- | --- | --- |
| `REQUEST` | 用户 | 用户输入的文本 | `content`: string |
| `FILE` | 用户 | 上传的附件（仅元数据） | `files`: [{ `file_name`, `file_size`, `file_id` }] |
| `THINK` | AI | 深度思考的推理过程（reasoner 独有） | `content`: string |
| `RESPONSE` | AI | 最终回复文本 | `content`: string |
| `SEARCH` | AI | 网页版「联网搜索」检索结果 | `results`: [{ `title`, `url` }] |
| `TOOL_SEARCH` | AI | 新版工具化搜索（同上） | `results`: [{ `title`, `url` }] |
| `TOOL_OPEN` | AI | 新版工具「打开网页」动作 | 无内容 |
| `TOOL_FIND` | AI | 新版工具「查找」动作 | 无内容 |

**典型组合示例：**

深度思考模式下，一条 AI 回复常由 `THINK` + `RESPONSE` 组成：

```jsonc
"fragments": [
  { "type": "THINK",   "content": "用户问的是一座山的高度，先搜索再简洁作答……" },
  { "type": "SEARCH",  "results": [ { "url": "https://...", "title": "Mount Fuji height" } ] },
  { "type": "RESPONSE","content": "富士山海拔 **3776 米**。……" }
]
```

带附件的用户消息是 `FILE` + `REQUEST`：

```jsonc
"fragments": [
  { "type": "FILE", "files": [ { "file_id": "f-001", "file_name": "draft.pdf", "file_size": 204800 } ] },
  { "type": "REQUEST", "content": "总结这份附件" }
]
```

### 5. 分支与重试（多子节点）

当某个节点有多个子节点时，导出保留了界面上的两种历史行为，阅读器会智能处理：

1. **重新生成 / 失败重试**：同一用户消息下有多个 AI 回复子节点（例如 3 次尝试，
   其中可能包含 `content` 为「服务器繁忙，请稍后再试。」的失败回复）。
   程序会折叠为「历史重试」分组，主线程选择**最新一次非失败**的回复。
2. **分支对话**：同一条 AI 回复下有多个后续用户消息子节点（从该处另起新分支）。
   非最新的分支会被折叠为「分支对话」分组。

> 同一提问的所有尝试共享相同的 `inserted_at`（即“发起时间”），因此排序/去重应
> 以 `mapping` 树结构和 `children` 顺序为准。

### 6. 时间格式

`inserted_at` / `updated_at` 为 ISO-8601 字符串，可能带微秒与时区偏移：
`2025-01-30T17:51:40.588000+08:00`。程序统一转为时间戳后按**浏览者本地时区**展示；
导出文件（Markdown / HTML）则固定按数据原时区 `+08:00` 呈现，保证与网页端一致。

### 7. 最小可运行示例

仓库 `examples/conversations.sample.json` 内含 3 段**虚构**会话，覆盖了普通对话、
reasoner + `THINK` + `SEARCH`、`FILE` 附件与「服务器繁忙」重试分支等结构，可作为格式速查。

### 8. 已知限制（官方导出本身不含）

- **图片与附件正文不会出现在导出中**：正文里的 `![...](media/image2.jpeg)` 及上传文件只有文件名与大小；
  阅读器会以占位提示展示；
- 深度思考内容**属于导出的一部分**（`THINK` 片段），阅读器默认折叠、可展开查看。

---

## 隐私与安全

- 本项目仓库**不包含任何真实对话数据**：`data/` 下只放使用说明，你的
  `conversations.json` / `user.json` / `data/.ds_cache/` 已被 `.gitignore` 忽略；
- 服务默认只监听 `127.0.0.1`，前端无任何外部脚本，数据仅在内存与本机缓存中处理；
- 发布前可运行内置审计，列出将上传的文件并扫描敏感信息：

```bash
git add -A
node scripts/check-publish.mjs   # 列出全部待上传文件 + 敏感内容扫描
```

---

## 目录结构

```
ds_reader/
├── server.mjs              # 本地 HTTP 服务（Node 内置模块，零依赖）
├── src/core.mjs            # 解析 / 归一化 / 建索引 / 全文搜索 / 导出引擎
├── scripts/check-publish.mjs  # 上传前审计（文件清单 + 敏感扫描）
├── app/                    # 前端（无构建步骤）
│   ├── index.html
│   ├── styles.css
│   ├── app.js
│   └── md.js               # Markdown 渲染
├── examples/               # 合成示例数据（无真实内容，用于文档与冒烟测试）
│   ├── conversations.sample.json
│   └── user.sample.json
├── data/                   # 运行时数据（真实文件不入库）
│   └── README.md
└── bin/                    # start.sh / start.bat
```

## 许可

[MIT](LICENSE) © 2026 Pony-John
