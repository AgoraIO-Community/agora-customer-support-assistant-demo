# Agora 客户支持助手演示

[English](README.md) | [简体中文](README.zh-CN.md) | [日本語](README.ja.md)

本文仅翻译文档；应用界面和语音对话仍使用英语。请使用下方英文示例试说，中文仅供理解。

基于 Agora 和 Next.js 的语音 AI 开发者支持演示。可询问 Agora 产品能力、集成步骤以及 SDK 或 API 排障。需要文档依据时，助手会检索官方 Agora Docs，并在转写中展示经过核对的来源链接。

**[在线体验 →](https://agora-customer-support-assistant-de.vercel.app/?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_live_demo_v1)**

**[在 Agora Recipes 查看此演示 →](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo?utm_source=github&utm_medium=referral&utm_campaign=recipes_top10&utm_content=readme_recipe_v1)**

[![Agora](https://img.shields.io/badge/Voice_AI-Agora-099DFD)](https://www.agora.io/en/products/conversational-ai-engine/)
[![Next.js](https://img.shields.io/badge/Next.js-black?logo=nextdotjs&logoColor=white)](https://nextjs.org/docs)
[![MIT License](https://img.shields.io/badge/License-MIT-green)](LICENSE)

[功能](#features) · [技术栈](#tech-stack) · [本地运行](#run-locally) · [部署到 Vercel](#deploy-to-vercel) · [使用流程](#how-it-works) · [定制](#customize) · [常见问题](#faq) · [更多](#more)

<a id="what-you-can-do"></a>

<a id="features"></a>

## 功能

- **Agora 开发者支持** 询问产品能力、集成步骤以及 SDK 或 API 错误。
- **基于文档的回答** 检索官方 Agora Docs，核对支持摘录，并在转写中展示来源链接。
- **逐步排查** 描述故障及已完成的检查，每次讨论一个安全的下一步。
- **模拟支持工单** 在当前浏览器保存演示工单、追加备注、修改状态或优先级、安排模拟跟进，或记录模拟转人工。
- **语音与转写** 自然交谈并查看文字记录。
- **意见反馈与会话证据** 通话后提交反馈，也可以在 Inspector 中将当前或最近一次会话导出为 JSON。

此演示不会连接真实客服系统、客户记录、订单、支付或通知服务。支持工单保存在当前浏览器中，跟进时间为模拟数据，也不会联系真人客服。

<a id="tech-stack"></a>

## 技术栈

- **前端：**  Next.js、React、TypeScript。
- **语音 AI：**  Agora Conversational AI、Agents SDK、RTC、RTM。
- **模型：**  Deepgram STT、OpenAI LLM、MiniMax TTS。

<a id="quick-start"></a>

<a id="run-it"></a>

<a id="try-it"></a>

<a id="conversation"></a>

## 快速开始

<a id="run-locally"></a>

### 使用 npm 创建项目

使用 Node.js 24 创建完整、可编辑的项目：

```bash
npx agora-customer-support-assistant-demo@latest my-app
cd my-app
```

然后按照下方步骤安装依赖并配置凭据。目标目录必须不存在或为空；生成器不会安装依赖或配置凭据。`@latest` 使用 npm 最新已发布版本，可能与仓库不同。维护者请参阅 [npm 发布与 Vercel 自动化说明（英文）](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md)。

### 本地运行

需要 Node.js 24、pnpm 9.15.9，以及已启用 Conversational AI 的 [Agora 项目](https://console.agora.io/)。

**1. 安装与配置**

克隆或下载本仓库，然后在仓库目录中打开终端。

```bash
pnpm install --frozen-lockfile

if [ ! -f .env.local ]; then
  cp env.local.example .env.local
fi
```

在 [Agora Console](https://console.agora.io/) 创建或选择项目。打开 **Manage credentials**，将 **App ID** 和 **Primary certificate** 复制到 `.env.local`（[操作说明](https://docs.agora.io/en/introduction/console-setup)）：

```dotenv
NEXT_PUBLIC_AGORA_APP_ID=your_agora_app_id
NEXT_AGORA_APP_CERTIFICATE=your_agora_app_certificate
```

默认语音和语言模型无需单独配置 API Key。App Certificate 仅限服务端使用，请保存在 `.env.local`，不要暴露在浏览器代码中。配置模板见 [env.local.example](env.local.example)。

**2. 启动应用**

```bash
pnpm run doctor
pnpm run dev
```

打开 [http://localhost:3000](http://localhost:3000)，选择 **Start customer support** 并允许使用麦克风。需要时可请助手总结对话，点击挂断按钮（**End session**）结束。

每次会话满 10 分钟自动结束，点击 Start again 可重新开始。

<a id="deployment"></a>

<a id="deploy-to-vercel"></a>

### 部署到 Vercel

[![部署到 Vercel](https://vercel.com/button)](https://vercel.com/new/clone?repository-url=https%3A%2F%2Fgithub.com%2FAgoraIO-Community%2Fagora-customer-support-assistant-demo&env=NEXT_PUBLIC_AGORA_APP_ID%2CNEXT_AGORA_APP_CERTIFICATE&envDescription=Agora%20App%20ID%20and%20App%20Certificate%20from%20Agora%20Console.%20Enable%20Conversational%20AI%20for%20the%20project.&envLink=https%3A%2F%2Fdocs.agora.io%2Fen%2Fintroduction%2Fconsole-setup&project-name=agora-customer-support-assistant-demo&repository-name=agora-customer-support-assistant-demo)

1. 点击按钮，将本仓库克隆到你的 Git 账户并导入 Vercel。
2. 选择 **Next.js** 和 Node.js 24。
3. 在 **Environment Variables** 中填写 `NEXT_PUBLIC_AGORA_APP_ID` 和 `NEXT_AGORA_APP_CERTIFICATE`，然后部署。

Community 官方演示站通过 GitHub Actions 在验证通过后部署生产环境。仅修改 README 或文档不会部署；`main` 上的应用、静态资源、依赖和构建配置变更会触发部署。凭据、路径过滤和手动部署详见[维护者部署说明（英文）](https://github.com/AgoraIO-Community/agora-customer-support-assistant-demo/blob/main/docs/npm-release.md#production-website-deployment-with-github-actions)。生产部署 workflow 仅在 Community 仓库运行。

<a id="how-it-works"></a>

## 使用流程

1. **开始对话：** 选择 **Start customer support** 并允许使用麦克风。
2. **描述问题：** 说明 Agora 产品、集成问题或 SDK 和 API 错误，以及已经尝试的方法。
3. **逐项排查：** 每次讨论一个有效的检查或后续步骤。如果缺少会改变答案的信息，助手会先问一个具体问题。请求需要官方来源时，助手会检索 Agora Docs、核对支持摘录，并在转写中提供来源链接。如果现有文档无法核实某个步骤，助手会明确说明。
4. **保存模拟工单：** 说 “schedule a follow-up”，听完复述后说 “confirm”。对话中点击 **Customer profile & support activity → Support history**，可以查看本浏览器保存的工单。要改约，先说 “check case” 加六位编号查询，再说 “reschedule”。回执提供 **Add to Google Calendar** 按钮。

打开 **Customer profile & support activity** 选择虚构的姓名和邮箱（模拟识别，不用于身份认证）。可以让 Agent 查询历史、追加工单备注、修改优先级或状态，或直接要求转人工。模拟交接记录队列、原因和摘要。发件箱展示模拟通知，不发送邮件或短信。

### 架构

```mermaid
flowchart TB
  Browser[浏览器语音工作区] <-->|RTC 音频| Agent[Agora 语音 AI Agent]
  Agent -->|RTM 转写和事件| Browser
  Browser -->|启动和停止请求| Server[Next.js 服务端]
  Server -->|RTC 和 RTM token| Browser
  Server -->|启动和停止| Agent
  Reference[内置场景参考资料] -->|提示词上下文| Server
```

Next.js 签发浏览器 token，并在启动 Agora Agent 时提供场景指令。对话行为由提示词驱动，未连接实时业务系统。详见 [ARCHITECTURE.md](ARCHITECTURE.md)。

<a id="faq-and-limitations"></a>

<a id="faq"></a>

## 常见问题

### 需要接入客服系统才能体验吗？

不需要。使用 Agora 项目和仓库自带的支持指引即可体验。演示没有接入真实客服系统，工单和确认信息仅保存在当前浏览器中。

### 应该向助手说明什么？

说明 Agora 产品或平台、问题及已尝试的方法。集成问题可以提供相关 SDK、平台、错误消息或现象，但不要分享凭据。可以尝试说：“I already use Agora RTC in a web app. How do I add real-time captions?”（意为“我已经在 Web 应用中使用 Agora RTC，如何添加实时字幕？”）

### 它能回答所有集成问题吗？

需要产品依据时，助手会使用官方 Agora Docs。如果现有文档无法核实某个细节，或答案取决于你的项目状态，助手会说明边界并指出仍需检查的内容。

### 为什么无法启动语音会话？

检查浏览器麦克风权限、输入设备、Agora App ID、App Certificate 和 Conversational AI 权限。请使用 localhost 或 HTTPS。运行 `pnpm run doctor` 检查本地配置，再按页面错误提示重试。

### 可以保存对话副本吗？

可以。在 Inspector 中选择 **Export session evidence**，将当前或最近一次通话下载为 JSON。请在开始新通话或刷新页面前导出。

<a id="customize"></a>

### 如何让演示更贴近真实业务？

通过 [RAG](https://docs.agora.io/en/ai/build/custom-model-integration/custom-llm)、[工具调用](https://docs.agora.io/en/ai/build/tools/custom-tools)或 [MCP](https://docs.agora.io/en/ai/build/tools/mcp-tools) 连接自己的知识库和业务服务。

### 如何适配自己的场景？

按你的场景定制 Agent 提示词、业务工具和界面。

## 许可与来源

采用 [MIT License](LICENSE)。请保留[第三方声明](THIRD_PARTY_NOTICES.md)。

<a id="more"></a>

## 更多

- **[Recipes 上的 Customer Support](https://recipes.agora.io/recipes/agora-customer-support-assistant-demo)：** 查看实现指南并打开演示。
- **[Recipes 上的 Popular Use Cases](https://recipes.agora.io/topics/popular-use-cases#recipes)：** 探索更多语音 AI 演示。
- **[Docs](https://docs.agora.io/en/ai)：** 学习构建和扩展语音 Agent。
- **[Console](https://console.agora.io/)：** 创建项目，管理凭据和用量。
