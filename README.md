<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./docs/media/logo-dark.svg">
    <source media="(prefers-color-scheme: light)" srcset="./docs/media/logo-light.svg">
    <img alt="SyncTranslator" src="./docs/media/logo-light.svg" width="380">
  </picture>
</p>

<h3 align="center">左原文，右译文，划词即定位，删译同步改原文。</h3>
<p align="center">Windows 双栏对照翻译工具，单文件便携运行，支持免费引擎与自定义 API。</p>

<p align="center">
  <a href="#下载">下载</a> ·
  <a href="#功能">功能</a> ·
  <a href="#引擎">引擎</a> ·
  <a href="#开发">开发</a> ·
  <a href="#许可">许可</a>
</p>

<p align="center">
  <a href="https://github.com/fdhxk/SyncTranslator/releases/latest"><img src="https://img.shields.io/github/v/release/fdhxk/SyncTranslator?label=download&color=10b981" alt="Download"></a>
  <img src="https://img.shields.io/badge/platform-Windows-18181b" alt="Windows">
  <a href="./LICENSE"><img src="https://img.shields.io/github/license/fdhxk/SyncTranslator" alt="MIT License"></a>
</p>

<p align="center">
  <img src="./docs/media/workbench-light.png" alt="SyncTranslator 主界面" width="100%">
</p>

## 下载

前往 [Releases](https://github.com/fdhxk/SyncTranslator/releases/latest) 下载 `SyncTranslator.exe`，无需安装，双击运行。

- 系统要求：Windows 10 / 11 (x64)
- 首次打开未签名的便携程序时，如出现 Windows SmartScreen 提示，选择「更多信息 → 仍要运行」即可
- 配置与 API 密钥保存在本机 `%APPDATA%\SyncTranslator\config.json`

## 功能

- **划词定位原文**：右侧划选或双击任意译文片段，左侧对应原文立即高亮并滚动到视野中。
- **删译文同步改原文**：右侧通过 `Backspace` / `Delete` / `Ctrl+X` / 右键菜单删除译文时，左侧对应原文自动同步删除，并清理残留空格和孤立标点；支持 `Ctrl+Z` / `Ctrl+Y` 双向撤销重做。
- **长文档与代码块保留**：支持导入 `.txt` / `.md` 文件，按空行分段，围栏代码块（`json`、`bash` 等）保持原样不送翻，长文档自动分页并支持批量翻译与中途取消。
- **多引擎切换**：内置免费引擎、本地 Ollama 与 OpenAI 兼容接口，可在右上角检查器中随时切换。
- **日常细节**：支持浅色 / 深色主题、字号调节、自动翻译开关、`.txt` / `.md` 导出以及内置多语种示例。

<details>
<summary>对齐与防误删说明</summary>

<br>

- 删除译文时，逐字退格修改单词拼写不会直接删掉左侧整词；只有整词删空或删除比例达到阈值时才会同步移除左侧对应内容。
- 删除后仅更新当前句剩余偏移，不会重新请求翻译接口，也不会覆盖已经手动改好的文字。
- 删除中文片段后会自动处理多余顿号，删除英文片段会折叠连续空格和多余逗号。

</details>

## 引擎

| 引擎 | 说明 |
|---|---|
| 火山翻译（默认） | 免费免 Key，国内直连，支持自动检测语种 |
| Google 翻译 | 免费免 Key，可作为备用 |
| 自定义 API | 支持 OpenAI、DeepSeek、智谱 GLM、硅基流动等 OpenAI 兼容接口 |
| 本地 Ollama | 调用本机 `127.0.0.1:11434` 模型，可离线使用 |

<details>
<summary>自定义 API 与 Ollama 配置示例</summary>

<br>

<p align="center">
  <img src="./docs/media/workbench-dark.png" alt="检查器与自定义 API 设置" width="100%">
</p>

| 服务 | Base URL | Model 示例 |
|---|---|---|
| OpenAI | `https://api.openai.com/v1` | `gpt-4o-mini` |
| DeepSeek | `https://api.deepseek.com/v1` | `deepseek-chat` |
| 智谱 GLM | `https://open.bigmodel.cn/api/paas/v4` | `glm-4-flash` |
| 硅基流动 | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct` |
| Ollama | `http://127.0.0.1:11434` | `qwen2.5:7b` |

填好 `Base URL` 和 `API Key` 后可直接点击「拉取模型」和「测试连接」。

</details>

<details>
<summary>Markdown 长文档与代码块截图</summary>

<br>

<p align="center">
  <img src="./docs/media/markdown-code.png" alt="Markdown 代码块保留与分页视图" width="100%">
</p>

</details>

## 开发

需要 Node.js 20+，打包 Windows `.exe` 需在 Windows 环境运行。

```bash
npm install
npm run dev      # 本地开发调试
npm test         # 运行单元测试
npm run package  # 打包便携版，输出到 release/SyncTranslator.exe
```

<details>
<summary>目录结构</summary>

<br>

```text
SyncTranslator/
├── electron/
│   ├── main.ts              # 主进程窗口与 IPC
│   ├── preload.ts           # 预加载桥接
│   ├── configStore.ts       # 本机配置读写
│   └── translators/         # 火山、Google、OpenAI 兼容、Ollama 接口实现
├── src/
│   ├── App.tsx              # 主界面状态、分页与快捷键
│   ├── components/          # 工具栏、双栏面板、下拉菜单与检查器抽屉
│   ├── core/                # 分段分句、对齐算法、同步删除、批处理与历史栈
│   ├── services/bridge.ts   # 渲染进程调用封装
│   └── styles/index.css     # 浅色 / 深色样式变量与组件样式
├── tests/                   # 核心模块单元测试
├── scripts/                 # 开发启动与主进程构建脚本
└── build/                   # 应用图标
```

</details>

## 许可

[MIT](./LICENSE)
