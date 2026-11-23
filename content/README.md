# 内容填写说明

网站上所有文字都在这个文件夹里。**只改这里，不用碰代码。** 改完保存，浏览器会自动刷新。

## 文件结构

```
content/
  site.json            网站标题、你的名字、一句话介绍
  sections/            每个文件 = 一个一级板块（沿途的一个"站点"）
    01-about.json      文件名开头的数字决定先后顺序
    02-resume.json
    ...
  posts/               长文章（Markdown）
```

## 新增一个板块

复制任意一个 `sections/*.json`，改文件名（如 `07-photos.json`）和内容即可，导航和沿途站点会自动出现。
删除板块：直接删掉对应文件。

## 字段说明

一个板块（一级）和它的子项（二级、三级）用的是同一套字段：

| 字段 | 必填 | 说明 |
|---|---|---|
| `id` | ✓ | 英文短名，用于网址，例如 `about`（同一层内不能重复） |
| `title` | ✓ | 标题 |
| `subtitle` | | 副标题（一级板块显示在沿途标签上） |
| `summary` | | 一句话简介（显示在列表卡片上） |
| `date` | | 日期，随便写，如 `2024 — 2025` |
| `category` | | 分类（项目用：`AI` / `设计` / `交叉`） |
| `tags` | | 标签列表，如 `["Python", "Figma"]` |
| `cover` | | 封面图路径，如 `/images/cover.jpg`（图片放在 `public/images/`） |
| `body` | | 正文，Markdown 格式（换行写 `\n`） |
| `file` | | 正文太长时，写在 `posts/xxx.md` 里，这里填 `posts/xxx.md` |
| `links` | | 按钮链接：`[{ "label": "GitHub", "url": "https://..." }]` |
| `children` | | 下一级内容列表（二级、三级） |
| `skills` | | 技能列表：`[{ "name": "Figma", "level": 5 }]`（1–5） |

只对一级板块有效：

| 字段 | 说明 |
|---|---|
| `marker` | 海底的站点物件：`bottle` 漂流瓶 / `chest` 宝箱 / `sign` 木牌 / `shell` 贝壳 / `lantern` 发光灯 |
| `filters` | `true` 时按子项的 `category` 显示筛选按钮 |
| `distance` | 站点在旅程中的位置（0–820，越大越深）。不填则自动均匀分布，最后一个板块在深海 |

## 文件放哪里

- 图片：`public/images/`，引用写 `/images/文件名`
- 简历 PDF 等：`public/files/`，引用写 `/files/文件名`
