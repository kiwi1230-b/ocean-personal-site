# AGENTS.md — 给所有 AI 编程助手的统一说明

> 本项目会由**多个 AI agent 轮流开发**（Claude Code、Codex、Cursor、Gemini CLI、Copilot、Trae、通义灵码等）。
> 任何 agent 开始工作前**必须先读完本文件**，结束工作前**必须更新 `docs/PROGRESS.md`**。
> 这是唯一的规范来源；`CLAUDE.md`、`GEMINI.md` 等只是指向本文件的入口。

## 1. 项目是什么
写实 3D 浅海主题的个人网站：访客用滚轮在高饱和、阳光斑驳的浅海里第一人称「往前游」，个人内容（简介、简历、技能、项目、博客、联系方式）作为沿途站点出现，终点进入深海。
站主是设计出身、正在转 AI，两个方向都要展示。

- **完整需求**：[`docs/需求确认.md`](docs/需求确认.md)（改需求时只改这里）
- **当前进度 / 下一步**：[`docs/PROGRESS.md`](docs/PROGRESS.md)（开工先看这里）
- **想法池**：[`docs/想法池.md`](docs/想法池.md)（站主记下来但还没实施的想法；实施前先和站主确认）
- **部署**：GitHub Pages 已上线（自己的域名 https://kequankiwi.com），推送 `main` 自动发布，见 [`docs/部署到GitHub.md`](docs/部署到GitHub.md)；腾讯云方案见 [`docs/部署到腾讯云.md`](docs/部署到腾讯云.md)
- **模型**：规范见 [`docs/模型制作规范.md`](docs/模型制作规范.md)，待做清单与生图提示词见 [`docs/模型生成提示词.md`](docs/模型生成提示词.md)

## 2. 技术栈（已定，不要擅自更换）
- Vite + Three.js + 原生 JavaScript（ES Modules）。**不引入** React / Vue / TypeScript 等框架
- 依赖尽量少；新增 npm 依赖要在 PROGRESS.md 的「决策记录」中写明理由
- Node ≥ 20

常用命令（项目初始化后可用）：
```bash
npm install      # 安装依赖
npm run dev      # 本地开发服务器
npm run build    # 打包到 dist/
npm run preview  # 预览打包结果
npm run models   # 压缩 models-src/ 里的模型到 public/models/
npm run textures # 把 textures-src/ 里的贴图转成 WebP 到 public/textures/
```

## 3. 目录结构（约定）
```
index.html
src/
  main.js              # 入口：创建场景、启动循环、挂载 UI
  core/                # 相机、滚动控制、性能分级、区域定义（zones.js）、环境
  scene/               # 海水、光束、焦散、海底地形、珊瑚、植物、地标、站点、气泡
  creatures/           # 每种生物一个文件（fish-school.js、turtle.js ...）
  ui/                  # 深度计导航、目录树、侧滑详情面板、声音开关
  content/             # 读取 /content 下的内容并生成站点
  styles/              # CSS
content/               # ★ 站主唯一需要编辑的地方（JSON / Markdown）
  site.json            # 站点标题、名字、一句话介绍
  sections/*.json      # 每个一级板块一个文件
  posts/*.md           # 博客文章
public/
  models/              # 压缩后的 3D 模型（由 npm run models 生成）+ models.json 登记表 + CREDITS.md；规范见 docs/模型制作规范.md
  textures/            # WebP 贴图（由 npm run textures 生成）
models-src/            # 原始模型（不发布），npm run models 压缩到 public/models
textures-src/          # 原始贴图（不发布），npm run textures 转为 WebP
scripts/               # 资源压缩脚本
tools/                 # 开发小工具（model-viewer.html 模型预览，不打包进网站）
  audio/  images/
docs/                  # 需求、进度、决策等文档
```
目录还没有全部建好时，按上面的约定创建，不要另起一套结构。

## 4. 铁律
1. **内容与代码分离**：所有个人文字、图片路径、板块结构只能写在 `content/` 中，代码里不准硬编码个人内容。增删板块应当只需改 `content/`，不用改代码。
2. **板块可扩展**：板块由 `content/sections/*.json` 文件驱动（文件名开头的数字决定顺序），导航（一二三级）和沿途站点自动从内容生成。
3. **性能分级**：所有生物数量、光影质量都要读取 `core/` 里的性能等级（high / medium / low），并照顾 `prefers-reduced-motion`。
4. **素材合规**：只用 CC0 或允许商用的素材；每加一个模型/音频，都在 `public/models/CREDITS.md`（或对应目录的 CREDITS.md）登记来源、作者、协议。
5. **小步提交**：每完成一个可运行的小功能就 git commit，提交信息用中文，格式为 `类型: 说明`（类型：feat / fix / style / refactor / docs / content / chore）。
6. **不破坏能跑的状态**：提交前确认 `npm run build` 通过。
7. **代码注释用中文**，变量与函数名用英文。单个文件尽量 < 400 行，超了就拆分。
8. **在原代码上修改，不要重写或复制**：改需求时只动相关的几行；能复用的逻辑抽成函数（如 `core/material-patch.js`、`creatures/wanderer.js`），不要复制粘贴出相似代码。
9. **可调参数放在文件顶部的常量里**（如 `scene/bubbles.js` 顶部的气泡数量），方便以后只改数字。
10. **网站的部署路径不一定是根路径（以后可能换），读取 `public/` 里的文件要加 `import.meta.env.BASE_URL` 前缀**（例如 `import.meta.env.BASE_URL + 'models/x.glb'`），不要写死 `/models/…`。
11. **提交作者邮箱用 GitHub 匿名邮箱**（仓库已配置），不要改成真实邮箱：仓库是公开的，提交记录里的邮箱谁都能看到。

## 5. 交接协议（额度用完 / 换 agent 时）
每次工作结束前（哪怕没做完），必须：
1. 更新 `docs/PROGRESS.md`：做了什么、做到哪一步、下一步具体要做什么、遇到的坑。
2. 半成品也要提交一次，提交信息加 `[WIP]`。
3. 新的 agent 接手时：读 `AGENTS.md` → 读 `docs/PROGRESS.md` → 看 `git log -10` → 继续「下一步」。

## 6. 与站主沟通
- 站主用中文交流，偏好**选择题式**确认需求（给 2–4 个选项并标注推荐）。
- 站主只维护 `content/` 里的内容文件，不改代码；改动结构时要同步更新 `content/README.md` 里的填写说明。
