import "dotenv/config";
import express from "express";
import cors from "cors";
import multer from "multer";
import OpenAI from "openai";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";

console.log("[memoir-backend] 正在启动… Node", process.version);

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 3001);
const upload = multer({ storage: multer.memoryStorage() });

const dataDir = path.join(__dirname, "data");
const uploadsDir = path.join(dataDir, "uploads");
const recordsDir = path.join(dataDir, "records");
const usersPath = path.join(dataDir, "users.json");

const jwtSecret = process.env.JWT_SECRET || "dev_secret_change_me";

app.use(cors());
app.use(express.json({ limit: "2mb" }));

/** 解析 AI 客户端：优先 DeepSeek 官方，其次火山方舟 */
function createAiClient() {
  const deepseekKey = String(process.env.DEEPSEEK_API_KEY || "").trim();
  if (deepseekKey) {
    return {
      client: new OpenAI({
        apiKey: deepseekKey,
        baseURL: String(process.env.DEEPSEEK_BASE_URL || "https://api.deepseek.com").trim()
      }),
      model: String(process.env.DEEPSEEK_MODEL || "deepseek-chat").trim(),
      provider: "deepseek"
    };
  }

  const arkKey =
    String(process.env.ARK_API_KEY || "").trim() ||
    (String(process.env.OPENAI_API_KEY || "").trim().startsWith("ark-")
      ? String(process.env.OPENAI_API_KEY || "").trim()
      : "");

  let arkModel = String(process.env.ARK_MODEL || "").trim();
  const openaiKeyRaw = String(process.env.OPENAI_API_KEY || "").trim();
  // 常见误配：把 ep- 接入点写进了 OPENAI_API_KEY
  if (openaiKeyRaw.startsWith("ep-") && !arkModel) {
    arkModel = openaiKeyRaw;
  }
  if (!arkModel) {
    arkModel = String(process.env.OPENAI_MODEL || "").trim();
  }

  const arkBase =
    String(process.env.ARK_BASE_URL || "").trim() ||
    String(process.env.AI_BASE_URL || "https://ark.cn-beijing.volces.com/api/v3").trim();

  if (arkKey && arkModel) {
    return {
      client: new OpenAI({ apiKey: arkKey, baseURL: arkBase }),
      model: arkModel,
      provider: "volcengine-ark"
    };
  }

  return { client: null, model: "", provider: "none" };
}

const ai = createAiClient();

async function ensureDataDirs() {
  await mkdir(uploadsDir, { recursive: true });
  await mkdir(recordsDir, { recursive: true });
  try {
    await readFile(usersPath, "utf8");
  } catch {
    await writeFile(usersPath, JSON.stringify({ users: [] }, null, 2), "utf8");
  }
}

function safeFileName(fileName = "") {
  return fileName.replace(/[^a-zA-Z0-9._-]/g, "_");
}

async function saveUploads(requestId, files = []) {
  if (!files.length) return [];
  const requestUploadDir = path.join(uploadsDir, requestId);
  await mkdir(requestUploadDir, { recursive: true });
  const saved = [];
  for (const file of files) {
    const savedName = `${Date.now()}_${safeFileName(file.originalname || "file.txt")}`;
    const absolutePath = path.join(requestUploadDir, savedName);
    await writeFile(absolutePath, file.buffer);
    saved.push({
      originalName: file.originalname,
      savedName,
      mimeType: file.mimetype,
      size: file.size,
      path: absolutePath
    });
  }
  return saved;
}

async function saveRecord(record) {
  const filePath = path.join(recordsDir, `${record.id}.json`);
  await writeFile(filePath, JSON.stringify(record, null, 2), "utf8");
}

async function loadUsers() {
  await ensureDataDirs();
  const text = await readFile(usersPath, "utf8");
  const parsed = JSON.parse(text);
  return Array.isArray(parsed.users) ? parsed.users : [];
}

async function saveUsers(users) {
  await writeFile(usersPath, JSON.stringify({ users }, null, 2), "utf8");
}

function createToken(user) {
  return jwt.sign(
    { userId: user.id, email: user.email, name: user.name },
    jwtSecret,
    { expiresIn: "7d" }
  );
}

function authRequired(req, res, next) {
  const authHeader = req.headers.authorization || "";
  if (!authHeader.startsWith("Bearer ")) {
    return res.status(401).json({ error: "未登录或登录已过期，请重新登录。" });
  }
  const token = authHeader.slice(7);
  try {
    req.user = jwt.verify(token, jwtSecret);
    return next();
  } catch {
    return res.status(401).json({ error: "登录令牌无效，请重新登录。" });
  }
}

function extractTimeline(rawTimeline = "") {
  return rawTimeline.split("\n").map((line) => line.trim()).filter(Boolean).slice(0, 40);
}

function buildFileSummary(files = []) {
  if (!files.length) return "无上传文件。";
  return files
    .map((file, idx) => {
      const text = file.buffer.toString("utf8").slice(0, 1500);
      return `文件${idx + 1}：${file.originalname}\n${text || "(内容为空或非文本)"}`;
    })
    .join("\n\n");
}

function buildBiographyPrompt({ speech, timeline, fileSummary, style, promptHint }) {
  return `
请基于以下材料写一篇中文传记：

[用户口述]
${speech}

[时间线]
${timeline.join("\n")}

[上传资料摘要]
${fileSummary}

[写作风格]
${style || "温暖、客观、细节丰富"}

[补充提示词]
${promptHint || "无"}

要求：
1) 输出标题 + 正文；
2) 正文分为“早年”“转折”“成熟期”“当下与展望”四部分；
3) 结尾给出一句“人生主题句”；
4) 字数控制在900-1300字。
`;
}

async function generateBiographyWithAi({ speech, timeline, fileSummary, style, promptHint }) {
  if (!ai.client || !ai.model) {
    return fallbackBiography({ speech, timeline, fileSummary, style, promptHint });
  }

  const systemPrompt =
    "你是一名专业中文传记写作者。请根据用户经历写出真实、温暖、有结构的个人传记。不要编造不存在的事实，材料不足处可温和留白。";
  const userPrompt = buildBiographyPrompt({ speech, timeline, fileSummary, style, promptHint });

  const response = await ai.client.chat.completions.create({
    model: ai.model,
    temperature: 0.7,
    messages: [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt }
    ]
  });

  return response.choices?.[0]?.message?.content?.trim() || "生成失败，请稍后重试。";
}

function fallbackBiography({ speech, timeline, style, promptHint }) {
  return `回忆录（离线示例，未配置有效 AI 密钥）

早年
${speech.slice(0, 120) || "用户尚未提供足够口述内容。"}……这段经历奠定了主人公对生活的基本理解。

转折
${timeline[0] || "关键节点待补充"}成为人生转折点，促使他/她开始重新定义自我与方向。

成熟期
结合上传资料可以看到，主人公在不断试错中建立了稳固的价值观，并形成了清晰的行动节奏。

当下与展望
此刻的主人公更懂得与时间共处，在现实责任与内心热爱之间找到平衡，继续书写更宽阔的人生。

补充视角
${promptHint ? `结合提示词“${promptHint}”，重点补充了相关经历与情感脉络。` : "可继续输入补充提示词，让传记更贴合你想表达的重点。"}

写作风格参考：${style || "温暖、客观、细节丰富"}

人生主题句：在变化中保持真诚，在前行中完成自我。

---
请在 backend/.env 中配置其一：
- DeepSeek 官方：DEEPSEEK_API_KEY=sk-...
- 火山方舟：ARK_API_KEY=ark-... 且 ARK_MODEL=ep-...`;
}

app.get("/api/health", (_req, res) => {
  res.json({
    ok: true,
    aiProvider: ai.provider,
    aiModel: ai.model || null,
    hasDeepseekKey: Boolean(String(process.env.DEEPSEEK_API_KEY || "").trim()),
    hasArkKey: Boolean(
      String(process.env.ARK_API_KEY || "").trim() ||
        String(process.env.OPENAI_API_KEY || "").trim().startsWith("ark-")
    )
  });
});

app.post("/api/auth/register", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const name = String(req.body.name || "").trim() || "回忆录用户";

    if (!email || !password) return res.status(400).json({ error: "邮箱和密码不能为空。" });
    if (password.length < 6) return res.status(400).json({ error: "密码至少6位。" });

    const users = await loadUsers();
    if (users.some((u) => u.email === email)) {
      return res.status(409).json({ error: "该邮箱已注册，请直接登录。" });
    }

    const user = {
      id: randomUUID(),
      email,
      name,
      passwordHash: await bcrypt.hash(password, 10),
      createdAt: new Date().toISOString()
    };
    users.push(user);
    await saveUsers(users);

    return res.status(201).json({
      token: createToken(user),
      user: { id: user.id, email: user.email, name: user.name }
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "注册失败，请稍后重试。" });
  }
});

app.post("/api/auth/login", async (req, res) => {
  try {
    const email = String(req.body.email || "").trim().toLowerCase();
    const password = String(req.body.password || "");
    const users = await loadUsers();
    const user = users.find((u) => u.email === email);
    if (!user) return res.status(401).json({ error: "邮箱或密码错误。" });
    if (!(await bcrypt.compare(password, user.passwordHash))) {
      return res.status(401).json({ error: "邮箱或密码错误。" });
    }
    return res.json({
      token: createToken(user),
      user: { id: user.id, email: user.email, name: user.name }
    });
  } catch (e) {
    console.error(e);
    return res.status(500).json({ error: "登录失败，请稍后重试。" });
  }
});

app.get("/api/auth/me", authRequired, (req, res) => {
  res.json({ user: { id: req.user.userId, email: req.user.email, name: req.user.name } });
});

app.get("/api/records", authRequired, async (req, res) => {
  try {
    await ensureDataDirs();
    const files = await readdir(recordsDir);
    const jsonFiles = files.filter((f) => f.endsWith(".json")).sort().reverse().slice(0, 20);
    const records = await Promise.all(
      jsonFiles.map(async (f) => JSON.parse(await readFile(path.join(recordsDir, f), "utf8")))
    );
    res.json({ records: records.filter((r) => r.userId === req.user.userId) });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "读取历史记录失败。" });
  }
});

app.post("/api/generate-biography", authRequired, upload.array("documents", 5), async (req, res) => {
  try {
    await ensureDataDirs();

    const speech = String(req.body.speech || "").trim();
    const style = String(req.body.style || "").trim();
    const promptHint = String(req.body.promptHint || "").trim();
    const timelineRaw = String(req.body.timeline || "");

    if (!speech) return res.status(400).json({ error: "请先输入口述内容。" });

    const timeline = extractTimeline(timelineRaw);
    const requestId = randomUUID();
    const uploadedFiles = await saveUploads(requestId, req.files || []);
    const fileSummary = buildFileSummary(req.files || []);

    let biography;
    try {
      biography = await generateBiographyWithAi({ speech, timeline, fileSummary, style, promptHint });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      console.error("AI generate error:", msg);
      return res.status(502).json({
        error: `AI 调用失败：${msg}`,
        hint:
          "请检查 .env：DeepSeek 官方填 DEEPSEEK_API_KEY=sk-...；火山方舟填 ARK_API_KEY=ark-... 且 ARK_MODEL=ep-...。不要把 ep- 填进 API Key。"
      });
    }

    const createdAt = new Date().toISOString();
    await saveRecord({
      id: requestId,
      userId: req.user.userId,
      createdAt,
      speech,
      timeline,
      style,
      promptHint,
      uploadedFiles,
      biography,
      aiProvider: ai.provider,
      aiModel: ai.model
    });

    res.json({ biography, recordId: requestId, createdAt });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: "服务器内部错误。" });
  }
});

/** 兼容旧前端或调试：纯 JSON 分析（不使用 web_search，避免方舟报错） */
app.post("/api/analyze", async (req, res) => {
  try {
    const { content } = req.body;
    if (!content) return res.status(400).json({ error: "content 不能为空" });
    if (!ai.client || !ai.model) {
      return res.status(503).json({ error: "未配置 AI，请设置 DEEPSEEK_API_KEY 或 ARK_API_KEY+ARK_MODEL" });
    }
    const response = await ai.client.chat.completions.create({
      model: ai.model,
      messages: [
        {
          role: "system",
          content: "你是一个专业的传记作家，请根据用户提供的回忆细节进行深度总结。严禁使用虚假套词。"
        },
        { role: "user", content: String(content) }
      ]
    });
    res.json({ analysis: response.choices[0].message.content });
  } catch (error) {
    console.error("analyze error:", error?.message || error);
    res.status(500).json({ error: error?.message || "AI连接失败" });
  }
});

app.listen(port, () => {
  console.log(`回忆录后端已启动：http://localhost:${port}`);
  console.log(`AI 提供方: ${ai.provider}${ai.model ? `，模型/接入点: ${ai.model}` : ""}`);
}).on("error", (err) => {
  console.error("端口监听失败（常见：3001 已被占用）:", err.message);
  process.exit(1);
});
