# 回忆录

根据用户口述内容、上传资料和时间线，自动生成个人传记的全栈应用。

## 技术栈

- 前端：React + Vite
- 后端：Node.js + Express + Multer
- AI：DeepSeek API / 火山方舟（OpenAI 兼容 API，可配置模型，也可关闭）

## 快速开始

### 1) 安装依赖

```bash
cd memoir-app
npm run install:all

# 2) 配置后端环境变量
cd backend
copy .env.example .env

# 3) 启动后端
cd backend
npm run dev

#4) 启动前端
cd frontend
npm run dev

打开浏览器访问 http://localhost:5173

## AI 配置（DeepSeek / 火山方舟）

后端文件：`backend/server.js`。若启动成功但「生成传记」报 AI 错误，请检查 `backend/.env`：

1. **DeepSeek 官方 API（推荐）**  
   - `DEEPSEEK_API_KEY`：在 [DeepSeek 开放平台](https://platform.deepseek.com) 创建的密钥（一般为 `sk-` 开头）  
   - `DEEPSEEK_MODEL`：常用 `deepseek-chat` 或 `deepseek-reasoner`  
   - `DEEPSEEK_BASE_URL`：默认 `https://api.deepseek.com`

2. **火山引擎方舟（OpenAI 兼容）**  
   - `ARK_API_KEY`：必须为 `ark-` 开头的密钥  
   - `ARK_MODEL`：必须为控制台「推理接入点」的 `ep-` 开头 ID  
   - **常见错误**：把 `ep-...` 填进 API Key 字段会导致 401/404

健康检查：`http://localhost:3001/api/health` 可查看当前识别的 AI 提供方与模型。
