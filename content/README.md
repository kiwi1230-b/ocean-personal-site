# 内容填写说明

网站上所有文字都在这个文件夹里。**只改这里，不用碰代码。** 改完保存，浏览器会自动刷新。

## 文件结构

```
content/
  site.json            网站标题、你的名字、一句话介绍、首屏按钮
  sections/            每个文件 = 一个一级板块（沿途的一个"站点"）
    01-about.json      文件名开头的数字决定先后顺序（数字可以不连续）
    02-projects.json
    03-skills.json     空站点（只写了 id 和 title，见下面「空站点」）
    04-resume.json     空站点（简历现在放在「关于我」里）
    05-blog.json       空站点
    06-contact.json
  posts/               长文章（Markdown）
    resume.md          简历正文（「关于我」里的「简历」）
```

## 新增一个板块

复制任意一个 `sections/*.json`，改文件名（如 `07-photos.json`）和内容即可，导航和沿途站点会自动出现。
删除板块：直接删掉对应文件。海底场景会少一段：没写 `zone` 的板块按顺序分配场景，所以少掉的是深海前的最后一段，后面的板块往前挪。只想先不放内容，就把它改成下面的「空站点」。

## 空站点（场景先留着，内容以后再填）

只写了 `id`、`title`（可以再加 `subtitle`、`marker`），没有 `body`、`file`、`links`、`skills`、`children` 的板块是空站点：

- 海底照样有这一段场景，深度计上留一个淡一些的点；
- 不放站点物件、不显示名字、不进目录，访客点不进去；
- 以后往里面填了正文或子项，就自动变成正常站点。

注意：`site.json` 里首屏或结尾的按钮如果 `route` 指向空站点，点了会没反应，要一起删掉或改掉。

## 字段说明

一个板块（一级）和它的子项（二级、三级）用的是同一套字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✓ | 英文短名，用于网址，例如 `about`（同一层内不能重复） |
| `title` | ✓ | 标题 |
| `subtitle` | | 副标题（一级板块：鼠标指向沿途物件时，显示在标题下方） |
| `summary` | | 一句话简介（显示在列表卡片上） |
| `date` | | 日期，随便写，如 `2024 — 2025` |
| `category` | | 分类（项目用：`AI` / `设计` / `交叉`） |
| `tags` | | 标签列表，如 `["Python", "Figma"]` |
| `cover` | | 封面图路径，如 `/images/cover.jpg`（图片放在 `public/images/`） |
| `comparison` | | 上下对照片的互动题，参照项目里的 `motion`。准备一条上下同步、总宽高比 10∶9 的视频 `video` 和首尾静帧 `first`、`last`，都填站内路径。用 `description` 写画面说明，`intro` 写引导，`question` 写题目，`answer` 选上方 `A` 或下方 `B`。判断依据写在 `body` 或 `file` 中。 |
| `body` | | 正文，Markdown 格式（换行写 `\n`） |
| `file` | | 正文太长时，写在 `posts/xxx.md` 里，这里填 `posts/xxx.md` |
| `layout` | | 简历文章可填 `"resume"`。把姓名、联系方式和要点写在正文开头。每个 `## 二级标题` 自动成为一个跳读按钮，建议用 4 个字左右的短标题，具体岗位用 `### 三级标题`。文内可用 `[案例](#/projects/motion)` 链接到其他内容。 |
| `links` | | 按钮链接：`[{ "label": "GitHub", "url": "https://..." }]` |
| `children` | | 下一级内容列表（二级、三级） |
| `skills` | | 技能列表：`[{ "name": "Figma", "level": 5 }]`（1–5） |

只对一级板块有效：

| 字段 | 说明 |
|---|---|
| `marker` | 海底的站点物件：`bottle` 漂流瓶 / `chest` 宝箱 / `sign` 旧船舵路牌 / `shell` 贝壳 / `lantern` 发光灯 |
| `filters` | `true` 时按子项的 `category` 显示筛选按钮 |
| `layout` | 填 `"showcase"` 显示带封面的作品列表。每个子项的第一条 `links` 是成品入口，另有「看过程」通往详情。链接填 `/` 可回到本站海景。没有链接时封面打开详情，可用子项 `actionLabel` 指定按钮文字 |
| `zone` | 这个板块所在的海底场景：`sandbar` 阳光沙洲 / `meadow` 海草草甸（有沉船）/ `garden` 珊瑚花园 / `wall` 礁壁岩拱 / `kelp` 海带森林 / `abyss` 发光深海。不填则按顺序自动分配，最后一个板块默认是深海 |

## 首屏（site.json）

| 字段 | 说明 |
|---|---|
| `name` / `tagline` | 首屏大字显示的名字和一句话介绍 |
| `actions` | 首屏按钮按顺序展示，第一项为主按钮。`route` 填板块或完整子路径，如 `projects`、`about/resume`。外部或静态页面填 `url`，如 `/portfolio/index.html`，新窗口打开。首屏不展示空路径，滚轮或上滑即可下潜 |

## 珍珠小游戏（site.json 的 pearls）

沿途藏着发光的珍珠，访客鼠标碰到就收下，同时浮现一句话；左下角"潜水日志"里能看到收过的。

- `pearls` 是一个列表，**写几句话就有几颗珍珠**，每句是一件关于你的小事。
- 不想要这个小游戏：把 `pearls` 整个删掉（或留空 `[]`），左下角的「珍珠」入口也会一起隐藏。
- 全部集齐后，结尾会显示 `ending.secret` 里的那句彩蛋。

## 结尾（site.json 的 ending）

游到旅程最深处（终点）时，画面下方会浮现一句话和按钮。不想要结尾，把整个 `ending` 删掉即可。

| 字段 | 说明 |
|---|---|
| `title` | 结尾的大字 |
| `text` | 大字下面的一句话 |
| `secret` | 彩蛋：访客集齐所有珍珠后才显示的一句话 |
| `actions` | 按钮，写法和首屏按钮一样；`route` 留空 `""` 表示"回到水面"，回到旅程起点 |

## 文件放哪里

- 图片：`public/images/`，引用写 `/images/文件名`
- 简历 PDF 等：`public/files/`，引用写 `/files/文件名`
- 放在 `public/` 里的小网站（如三维作品集 `public/portfolio/`）：链接要写到 `index.html`，如 `/portfolio/index.html`。只写到文件夹 `/portfolio/` 时线上能打开，本地预览却会打开成首页
