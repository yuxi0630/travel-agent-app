# elsewhere · 智能旅行规划

**生活之外，还有世界。**  
There's a world beyond the everyday.

从一句旅行想法，到一份可以查看、编辑和持续调整的每日行程。

elsewhere 结合 DeepSeek 的需求理解、Tavily 联网搜索和高德地图，将景点安排、交通路线、餐厅推荐与旅行对话集中在同一个工作台中。

## 界面预览

**首页**

![elsewhere 首页](public/screenshots/home.jpg)

**行程工作台**

![行程工作台中的景点详情和交互路线地图](public/screenshots/workspace.png)

## 核心亮点

### 用自然语言开始旅行规划

输入“想去哪里、玩几天、和谁同行”，也可以补充预算、兴趣和特殊要求。AI提取需求，用户确认后生成按天组织的行程，并保留原始描述，供后续调整时参考。

### 让行程结合实际地点与交通

行程生成后，由服务端查询高德地点和交通信息，在地图上展示景点位置与路线。支持公共交通、打车及有条件的短途步行补充，结合交通耗时、用餐预留和固定活动检查时间冲突，尝试协调弹性安排。

无法核实的地点、不可用的路线和未解决的冲突会保留提示，方便用户继续调整。

### 像聊天一样修改行程，确认后再生效

可以询问当前行程，也可以提出“第二天轻松一点”“减少一些景点”等修改要求。回答逐步显示，修改请求会生成可预览的待确认方案，用户接受后才更新正式行程。

### 在一个工作台里完成旅行准备

- **每日行程**：查看景点介绍、游览时间、图片与信息来源。
- **地图与路线**：查看每天的地点分布、游览顺序和交通信息，支持手动搜索并确认地点。
- **自由编辑**：增删景点、调整顺序、跨日移动及修改游览时间，保存后更新相关信息。
- **餐厅推荐**：结合每日安排推荐最多两家匹配高德地点的餐厅，展示地址、特色及可用来源。
- **费用小计**：汇总已有活动估算与交通参考费用，区分已知金额和未知项。
- **账户与历史**：保存个人兴趣、特殊要求和旅行行程，随时回来继续规划。

## 使用流程

```mermaid
flowchart LR
    A[描述旅行想法] --> B[确认需求]
    B --> C[搜索与生成行程]
    C --> D[查看行程和地图]
    D --> E[手动编辑或对话调整]
    E --> D
```

## 技术栈

| 部分 | 技术 |
| --- | --- |
| 前端与服务端 | Next.js 16 App Router、React 19、TypeScript |
| AI与搜索 | DeepSeek、Tavily |
| 地点与地图 | 高德 Web 服务 API、JS API 2.0 |
| 数据存储 | PostgreSQL、pg、JSONB |
| 校验与认证 | Zod 4、bcryptjs、服务端会话 |
| 流式对话 | Server-Sent Events（SSE） |
| 图片 | 高德 POI 照片、Unsplash（可选） |

前后端在同一应用中部署，服务端按规划工作流、业务服务、外部接口适配和数据存储划分职责。行程保存时检查用户归属和版本，避免并发编辑覆盖最新修改。

## 快速开始

### 1. 安装依赖

准备 Node.js 22、npm 和 PostgreSQL，在项目根目录执行：

```bash
npm ci
```

### 2. 配置服务

新建 `.env.local`，替换以下占位值：

```dotenv
DATABASE_URL=postgresql://travel:YOUR_URL_ENCODED_PASSWORD@localhost:5432/travel_agent

DEEPSEEK_API_KEY=YOUR_DEEPSEEK_API_KEY
DEEPSEEK_MODEL=deepseek-chat
TAVILY_API_KEY=YOUR_TAVILY_API_KEY

AMAP_API_KEY=YOUR_AMAP_WEB_SERVICE_KEY
AMAP_JS_API_KEY=YOUR_AMAP_JS_API_KEY
AMAP_JS_SECURITY_CODE=YOUR_AMAP_JS_SECURITY_CODE
AMAP_QPS=1

# 可选图片服务
UNSPLASH_ACCESS_KEY=

# 本地HTTP使用false，HTTPS部署使用true
COOKIE_SECURE=false
```

高德Web服务Key与JS API Key需分别配置，并按控制台要求设置JS API域名白名单。数据库密码中的特殊字符需进行URL编码。请勿将实际密钥和本地环境文件提交到GitHub。

### 3. 初始化数据库并启动

创建与连接串对应的数据库后执行：

```bash
npm run db:migrate
npm run dev
```

打开 [http://localhost:3000](http://localhost:3000)，注册账户后开始规划。

<details>
<summary>使用Docker启动数据库</summary>

也可以通过项目提供的Compose配置启动PostgreSQL。以下为PowerShell示例：

```powershell
$env:POSTGRES_PASSWORD='替换为你自己的数据库密码'
docker compose up -d postgres
```

数据库名为 `travel_agent`，用户名为 `travel`，本机端口为5432。将 `.env.local` 中的连接串配置为相同账户和密码，再执行迁移与启动命令。

</details>

<details>
<summary>检查与生产运行</summary>

```bash
npx next typegen
npm run typecheck
npm run build
npm start
```

生产环境需配置可访问的数据库及服务凭据，HTTPS部署设置 `COOKIE_SECURE=true`。使用反向代理时需支持SSE和长请求；多实例部署需补充统一限流。仓库提供Dockerfile用于应用镜像构建。

</details>

## 使用说明

行程与费用包含AI生成及估算信息，路线主要面向国内城市内出行。外部服务需要有效凭据，可能产生费用并受配额限制。费用小计不包含完整的机票、住宿和餐饮预算；出发前请再次确认开放时间、营业状态和交通安排。
