# 进度与交接记录

> 每个 agent 结束工作前更新本文件。最新的放最上面。

## 2026-12-08 触控板：忽略捏合和横向滑动
- `core/travel.js` 的滚轮处理：带 Ctrl / Meta 的滚轮（触控板双指捏合就是这种信号）和横向为主的滑动（|deltaX| > |deltaY|）不再带动镜头前进。
- 用模拟的滚轮事件验证：捏合、横滑后距离不变；普通滚轮和触控板式的连续小滚动照常前进。**没有真机触控板**，手感（系统惯性 + 我们自己的惯性叠加是否偏飘）仍需站主在笔记本上试。

## 2026-12-08 向导从海龟换成小丑鱼；海龟模型扶正
站主觉得海龟模型歪、存在感太强，改成喜欢的小丑鱼陪游。
- **去掉海龟向导**：`turtle.js` 的 GUIDE_* 和 `wanderer.js` 的 startFollow / stopFollow 已删除。保留"点海龟陪 16 秒"（befriend）。
- **小丑鱼向导**（`creatures/fish-school.js` 的 `GUIDE` 常量 + `updateGuide()`；SPECIES 里带 `guide: true` 的鱼种，第一群当向导）：访客游出 10 个单位后，6 条小丑鱼从前方随机方向（22 单位外）游过来，跟在镜头侧前方靠边偏低的位置（offset [6.5, -2.6, -12]）。往回游时调头跟随；停下时兜圈；到站时让到站点物件另一侧；深海不跟；目录瞬移后重新游来。鼠标碰它们仍会散开。
- **海龟模型扶正**：用主成分分析量出 turtle.glb 的龟壳平面本身歪了约 30°（Tripo 生成的姿态问题），在 `public/models/models.json` 里把旋转改成 rotateX -103.9 / rotateY -78.5 / rotateZ -76.1（等效于"先按原来的 -90 转向，再把龟壳扶平"）。截图确认：龟壳朝上、水平、头朝前。
- 坑：在浏览器控制台 `import('/src/core/models.js')` 拿到的是另一份模块实例，要自己再调一次 `loadModels()` 才有模型。

## 2026-12-08 海龟向导（开场陪游）
- 第一只海龟变成"向导"（`creatures/turtle.js` GUIDE_FROM / GUIDE_MIN_LIGHT）：访客游出 10 个单位后，它从镜头前方的随机方向（24 单位外）慢慢游过来，之后一直跟在侧前方。
- 陪游逻辑统一在 `creatures/wanderer.js`（FRIEND_* 常量；`startFollow` / `stopFollow` / `befriend`）：
  - 头朝自己实际游动的方向 → 访客往前它朝前，**往回滚它调头跟着往回游**；
  - 访客停下时在原地慢慢兜圈；
  - 到站时如果站点物件在它那一侧，让到另一侧（`ctx.avoidSide`，main.js 提供）；
  - 进深海（光照 < 0.3）不跟下去，自己游走；访客回到浅处再从旁边游来；目录瞬移后也重新游过来。
- 第二只海龟仍是普通巡游，点它会陪 16 秒（原有功能）。
- 实测：游过来、跟随、往回调头、到站让位、深海不跟，都截图确认过。

## 2026-12-08 深度计顶部"水面"可点击回起点
- `ui/depth-gauge.js`：顶部"水面"从标签改成按钮，指上去出现向上箭头，点击回到起点；`main.js` 新增 `toSurface()`，结尾按钮和深度计共用（离起点 40 以内直接游回去，否则转场瞬移）。实测从 200 处点击回到 0。
- **站主说明的定位（重要）**：本站是面试用的个人网站，目前只完成第一阶段"引导界面"；访客以电脑为主，手机占比低。下一阶段：项目板块里的卡片点击后跳到**另一个专门介绍项目的网页**（站主已有一版旧的项目网站，之后接进来）。现有内容字段 `links: [{ label, url }]` 已能在面板里放外链按钮，接入时优先用它，不够再扩展。
- 待办：屏蔽触控板捏合手势（ctrl + 滚轮）对前进的影响；触控板手感需真机试。

## 2026-12-08 加小游戏玩法（珍珠收集 + 潜水日志 + 生物反应）
站主想让交互更像小游戏。原则：全部可选，不收集也能正常看完内容。
**做了什么**
- `core/progress.js`（新）：进度存 localStorage（键 `ocean-dive-log-v1`）：收了哪些珍珠、到过哪些站、和谁互动过。
- `scene/pearls.js`（新）：沿途的发光珍珠，数量 = `content/site.json` 里 `pearls` 的条数（目前 8 条占位文字）。鼠标碰到 / 手指点到就收下，冒气泡、浮现对应那句话。参数在文件顶部。
- `ui/divelog.js`（新）：左下角"珍珠 n / m"（纯文字），点开是潜水日志（沿用目录的样式）：到过几站、每颗珍珠的话（没收的显示"还没找到"）、清空记录。收下时画面上方浮现那句话 5 秒。
- 结尾（`ui/ending.js`）：没集齐显示"还有 n 颗珍珠藏在路上"，集齐显示 `ending.secret` 彩蛋。
- 鱼群追气泡（`creatures/fish-school.js` LURE_*，`lure(point)`）：点水冒气泡时，16 单位内的鱼群会好奇地游过来约 5 秒。
- 海龟陪游（`creatures/wanderer.js` FRIEND_*，`befriend()`；`creatures/turtle.js` `click()`）：点中海龟，它游到镜头侧前方陪游 16 秒再离开。
- `core/pointer.js` 新增 `rayDistance()`（点击 / 触碰判定，珍珠和海龟共用）；`stations.js` 的 `haloTexture` 改为导出，珍珠共用。
- `content/README.md` 已补"珍珠小游戏"说明。

**验证**
- 实测通过：珍珠悬停收下、提示、计数、日志、刷新后进度还在、鱼群追气泡、集齐后的结尾彩蛋。
- **没实测**：海龟陪游（海龟位置随机，没在画面里碰到）；手机触屏点珍珠。

**下一步可做**
- 蝠鲼也可以用同一个 `befriend()`；日志里记"遇到过哪些鱼"；珍珠位置可以藏得更有心思（现在只是沿途均匀 + 随机左右）。

## 2026-12-08 修鹦嘴鱼偏大
- `creatures/fish-school.js`：鹦嘴鱼 size 1.0→0.72（身长约 1.15）、near 0.7→0.25（很少在镜头边出生）；新增 CAM_CLEAR_PER_LENGTH=2，鱼越长与镜头保持的距离越远（对所有鱼生效，鹦嘴鱼约 6.8，小鱼约 5.1~5.4）。
- 零碎剩余：brain / tube / anemone 珊瑚缺模型；站点位置没和空沙地对齐；CREDITS.md 旧记录没清。

## 2026-12-08 改加载页
**做了什么**
- 思路：加载页不再是一张单独的"封面"，而是首屏本身盖在一层水色底上。加载完水色底淡出、露出后面的海，名字和介绍原地不动，没有"换页"的感觉。
- `index.html`：body 初始带 `is-loading`；加载层只剩一条进度细线 + "正在潜入"，去掉了气泡动画和单独的名字。
- `styles/main.css`：加载层 z-index 降到 8（在画面之上、界面层之下），底色改成和首屏海水同色系的渐变，加两道慢慢明暗的斜射柔光；进度细线放在首屏按钮的位置（top 54%），7 秒内先快后慢走到九成（没有真实百分比可报，所以不显示数字）。
- `styles/ui.css`：`is-loading` 期间隐藏首屏按钮、滚动提示、深度计、目录和声音按钮，加载完淡入。
- `ui/loader.js`：淡出时去掉 body 的 `is-loading`；不再需要 site 参数。

**没做 / 下一步**
- 手机竖屏没实测；慢网速下（脚本还没下载完时只有水色底和细线，没有名字）没实测。
- 审美评估清单到这里全部过了一遍。零碎剩余：brain / tube / anemone 珊瑚缺模型；站点位置没和空沙地对齐；鹦嘴鱼靠近镜头时仍偏大；CREDITS.md 里还留着 fan_1 / grass_3 的旧记录（该文件有别人未提交的改动，没动）。

## 2026-12-08 改深海结尾
**做了什么**
- 新增 `scene/finale.js`：终点正前方 20 个单位处，一道由发光光点螺旋上升汇成的光柱（下宽上窄，通向看不见的水面）+ 中心一层淡淡的柔光。110 个单位外就开始看得见，起到把人引到终点的作用。参数都在文件顶部（COUNT / HEIGHT / RADIUS / RISE_SPEED 等），按画质分级，照顾减少动效。
- 镜头（`core/camera-rig.js` END_RANGE / END_LOOK_UP）：离终点 26 以内慢慢仰头，看向光柱上方。
- 新增 `ui/ending.js`：离终点 5 以内，画面下方浮现结尾大字、一句话和按钮；按钮沿用首屏样式。"回到水面"= 转场后回到起点。
- 内容在 `content/site.json` 的 `ending` 字段（目前是占位文字），`content/README.md` 已补填写说明；删掉 `ending` 就没有结尾文字。

**没做 / 下一步**
- 手机竖屏没实测。
- 评估清单剩：加载页；brain / tube / anemone 珊瑚缺模型；站点位置没和空沙地对齐；鹦嘴鱼靠近镜头时仍偏大。

## 2026-12-08 改导航重复
**做了什么**
- 分工：深度计只管"现在在哪 + 点刻度跳到板块"；完整的一二三级目录只在右上角「目录」里。原来深度计悬停弹出的二级目录框（gauge-pop）和目录重复，已删除。
- 深度计（`ui/depth-gauge.js`、`styles/ui.css`）：每个刻度是一个链接 = 板块名（纯文字）+ 圆点；当前板块的名字一直显示，其余指上去才显示；点击区域加大。首屏时不显示当前板块名。手机上不显示名字。
- 目录（`ui/toc.js`）：点目录外面也能收起；样式改成和内容面板同一种深色半透明底，去掉描边和大圆角，盖在深度计上面（z-index 30）。
- `ui/dom.js` 的 treeList 现在只有目录在用。

**没做 / 下一步**
- 首屏的"看项目 / 看简历"两个入口保留（那是开场引导，不算重复）。
- 手机竖屏没实测。
- 评估清单剩：加载页、深海结尾；brain / tube / anemone 珊瑚缺模型；站点位置没和空沙地对齐。

## 2026-12-08 改界面排版
**做了什么**（只改了 `src/styles/main.css`、`src/styles/ui.css`，没动 JS）
- 建了一套排版变量（`main.css` 顶部 `:root`）：字体 `--font` / 数字英文 `--font-num`；字号 5 级 `--fs-xs~xl`（12/13/15/19/30）；字重 `--fw-light/regular/medium`（不再用 700/800 粗黑）；字距 `--track-title` / `--track-label`。以后调字只改这里。
- 首屏：名字改细体 + 宽字距，名字和介绍之间加一小段细线；三个一样的玻璃按钮改成"一个白色实心主按钮（开始潜水）+ 两个下划线文字链接"。
- 右上角"目录 / 声音"：去掉玻璃框，改纯文字。
- 深度计：轨道和圆点变细变小，读数用等宽数字。
- 内容面板：左右留白 28→40，标题细体，副标题下加分隔线，正文行高 1.9、限制行宽 34 字；子内容从一格格方框改成"一行一条 + 底部细线 + 右侧箭头"的清单；标签去边框；技能条变细。
- 加载页、站点标题、目录树都换用同一套变量。
- 没有引入网络字体（中文字体文件太大），用系统自带字体。

**没做 / 下一步**
- 手机竖屏没实测。
- 目录弹层、深度计弹出框仍是毛玻璃框（属于"导航重复"那一项，留到一起处理）。
- 评估清单剩：导航重复、加载页、深海结尾；brain / tube / anemone 珊瑚缺模型；站点位置没和空沙地对齐。

## 2026-12-08 改站点交互（到站 + 打开聚焦）
**做了什么**
- 到站轻吸附（`core/travel.js` STOP_RANGE / STOP_SPEED / STOP_PULL，`travel.stops` 由 main.js 填入各板块 distance）：慢慢漂到站点 4 个单位以内会被轻轻带到停靠点；滚一格就能离开（实测从站点滚一格到 +7.4，不被拉回）。
- 到站表现（`scene/stations.js` ARRIVE_RANGE / ARRIVE_GLOW / HINT_TEXT）：离停靠点 9 以内，物件亮起、标题自动浮现并带"点击查看"提示（纯文字，无框）；标题可点击，回车也能打开。其余时候仍是鼠标指向才出标题。
- 打开聚焦（`core/camera-rig.js` FOCUS_* / PANEL_WIDTH，`rig.setFocus()`）：打开某板块时镜头朝对应物件靠近、下降并转向，宽屏下把物件让到面板左边的空处；关闭后转回。面板打开时站点发光降到 30%（OPEN_DIM），避免近看糊成一片白。
- `ctx.panelOpen` 新增，供场景模块判断面板是否打开。

**没做 / 下一步**
- 内容仍在右侧面板里，没有做成"长在场景里"的形式（站主还没想好内容怎么放）。
- 手机竖屏下面板几乎占满，聚焦看不到物件（代码里面板占比 ≥70% 时不做横向避让），没实测手机。
- 站点位置没有和构图节奏的空沙地段对齐。
- 评估清单剩：UI 字体排版、导航重复、加载页、深海结尾；brain / tube / anemone 珊瑚缺模型。

## 2026-12-08 改构图（疏密节奏）
**做了什么**
- 新增"构图节奏"：`core/zones.js` 的 `RHYTHM` 常量 + `rhythmAt(d)`。沿旅程每 28 个单位一个周期，其中 36% 是空沙地段；礁石主体每个周期左右交替。
- 珊瑚（`scene/reef.js`）：空沙地段基本不放珊瑚簇；其余段 80% 的簇落在主侧（礁壁区仍贴左壁）；每簇第一株是"主角"，放在中心、取最大尺寸再 ×1.4（HERO_SCALE）。
- 植物（`scene/plants.js`）：空沙地段只保留 30% 的草丛/海带丛。珊瑚脚边的草跟着珊瑚走，不受影响。
- 镜头（`core/camera-rig.js`）：路线略微让到礁石主体对侧（PATH_SWAY 0.9），视线朝主体一侧偏 0.07 弧度（LOOK_LEAN），不再全程正对前方。
- 总数没变，只是重新分布，不增加性能负担。

**没做 / 下一步**
- 站点位置没有和节奏对齐（站点不一定落在空沙地段）。
- 评估清单里剩下的：站点到达与内容交互、UI 字体排版、导航重复、加载页、深海结尾；brain / tube / anemone 珊瑚缺模型。

## 2026-12-08 修比例和光线
**做了什么**
- 比例：8 种鱼的 size 从 1.4~1.9 降到 0.9~1.15（`creatures/fish-school.js` SPECIES）；螃蟹 0.9→0.55、海星 0.75→0.5（`core/models.js`）；沉船整体放大 1.7 倍并右移到 x=11（`scene/props.js` SHIP_SCALE / SHIP_X）。
- 鱼不贴脸：近景鱼群不再正对航线中心出生（NEAR_X），鱼离镜头小于 CAM_CLEAR=4.5 时会被推开。
- 光束：两侧改成柔和淡出、条纹变淡、越往下越淡，宽度 2~6、亮度 0.16~0.32（`scene/godrays.js` 顶部常量）。
- 水面：取波纹前先把坐标揉皱，去掉笔直的多边形折线，波纹权重降到 0.6（`scene/surface.js`）。
- 明暗：环境光 1.3→1.0、阳光 2.4→3.0（`core/env.js` HEMI_LIGHT / SUN_LIGHT），阴影浓度 0.6→0.8，鱼的自发光 0.22→0.14。
- 深海没有光斑：光照低于 CAUSTIC_FLOOR=0.25 的区域焦散为 0（`core/env.js`）。

**没做 / 下一步**
- 评估清单里剩下的：构图重复、站点到达与内容交互、UI 字体排版、导航重复、加载页、深海结尾。
- brain / tube / anemone 珊瑚仍是代码几何体，缺模型。
- 浏览器面板在后台，fps 没法可靠测；这次没加任何新物体，理论上不影响性能。

## 2026-12-08 统一画面风格（第一步：色彩与材质）
背景：整体评估后最大问题是美术风格不统一、颜色全部高饱和。本轮只动色彩和材质，没换模型。
- 水下色彩衰减：`core/material-patch.js` 顶部 `ABSORB`，所有经 patchMaterial 的物体按离镜头距离先失去红色、再失去绿色，远处自然融进蓝绿色调（在 fog 之前相乘）。
- 统一调色：`core/postfx.js` 末尾新增 GradeShader（`GRADE`：饱和度 0.86、对比 1.1、暗部青蓝/亮部暖白、暗角）。只在有后期时生效，low 档（无后期）没有这一步。
- 珊瑚色板：`scene/reef.js` 的 PALETTE 收敛为一个暖色家族 + 少量灰紫；`MODEL_TINT` 0.9→0.68 让模型珊瑚也带上色板色；模型珊瑚自发光 0.22→0.14。
- 礁石与岩拱：共用 `ROCK_LOOK`（reef.js 导出）：贴图只当明暗细节，颜色改冷灰褐，朝上的面落沙色，背阴带藻绿，不再像树皮。
- 海草/海带模型压低绿色饱和度（plants.js `MODEL_MUTE`）；站点光晕调暗（`HALO_OPACITY`、`HALO_COLOR`）。
- 评估里还没做的：鱼和沉船的比例、光束像玻璃板、水面折线、深海仍有光斑、构图雷同、界面字体排版、站点到站交互、导航重复、加载页、深海收尾。

## 2026-12-08 安装 Forma（现名 Sculta）

- 从官方仓库 `wrong-nebula/sculta` 浅克隆到 `tools/sculta/`。旧地址 `wrong-nebula/forma` 已重定向到该仓库。
- 用仓库自带的 WebAssembly CLI 执行了立方体建模并成功导出 GLB，随后移除测试文件；使用入口为 `node tools/sculta/bin/sculta.mjs`。这是独立的 AI 建模引擎，MCP 服务入口为 `bin/sculta-mcp.mjs`，不是直接控制 Blender 的插件。
- 没有新增项目 npm 依赖，也未修改网站运行代码。后续如需在 Codex 中直接调用 MCP，需要在客户端配置 Sculta 服务并重启连接。

## 2026-12-07 删除椭圆叶海藻 grass_3（站主要求）
- 删除 `public/models/grass_3.glb`、`models-src/grass_3.glb`（避免 npm run models 重新加回）和 models.json 里的变体，海草只剩 grass_1、grass_2。可编辑工程和 GLB 仍在 `models-src/grass3-work/`。CREDITS.md 里的 grass_3 字样和 fan_1 一起待整理。

## 2026-12-07 删除海扇、珊瑚旁加海草丛（站主要求）
- 删除红色海扇 fan：zones.js 的 coralTypes（礁壁区改为 table 2 / branchA 2 / tube 0.8）、reef.js 的 TYPES 与色板、models.js 的 MODEL_SLOTS、models.json、`public/models/fan_1.glb`。原始模型仍在 `models-src/fan-work/`。`public/models/CREDITS.md` 里还提到 fan_1.glb（该文件当时有别人未提交的改动，没去动），之后整理时删掉。
- 珊瑚旁海草丛：`createReef` 返回 `corals`（位置与占地半径），`createPlants(quality, corals)` 让约 70% 的珊瑚在脚边长 1~2 丛海草（`plants.js` 顶部 `CORAL_GRASS`）；抽出 `addClump()` 供普通草丛和珊瑚旁草丛共用。

## 2026-12-07 撤回短草地毯
- 试过“短草地毯铺满沙地”（17a0892：11 万片代码短草 + 草绿沙色），站主看后觉得草太多太丑，已用 git revert 撤回（6f7a72a），植物和沙色回到上一版。以后不要再把沙地铺满草。

## 2026-12-07 站点交互改为发光物件（站主要求去掉标签框）
- `scene/stations.js`：去掉常驻的玻璃标签框。站点物件一直缓慢呼吸发光（自发光 + 代码画的圆形光晕精灵，各站点节奏错开），鼠标指向时更亮，并在上方浮现无边框标题文字（发光文字阴影）；点击物件打开内容。参数在文件顶部 `BREATH_*`、`HOVER_GLOW`、`HALO_*`。
- 标签不再可点击（`onLabelClick` 已删除），点击统一走画布射线；导航仍可用深度计和目录。

## 2026-12-07 审美改进（光斑、近景、标签、深海、面板）
- 焦散光斑：网格缩小（`core/material-patch.js` 顶部 `CAUSTIC_SCALE` 0.22→0.42）、亮度降低（`CAUSTIC_STRENGTH`）、加大尺度明暗斑块（`CAUSTIC_PATCH`）；线条改为细亮线+柔光晕，彩色边错开量 0.018→0.006（`scene/caustics.js`）。
- 近景画框：`scene/reef.js` 沿旅程每约 11 单位在镜头两侧近处放一块大礁石（`FRAME_*` 常量）；站点物件位置由 `stations.js` 的 `stationSpot()` 提供，礁石和珊瑚给它留出 `STATION_CLEAR` 空地（`createReef` 新增 sections 参数）。
- 站点标签：深色半透明底+亮边+指向物件的细线，远处更早变清楚（`LABEL_FADE`）。
- 深海终点：新增 `scene/abyss-glow.js`，深海区海底成丛的发光海笔（明灭、摇摆）+ 镜头周围闪烁的发光浮游生物，数量按画质分级，只在光照弱的区域可见。
- 内容面板：背景模糊 20px→6px，左侧更透，打开时仍能看到后面的海。
- 未做：站点物件和海扇的模型替换（站主暂缓）；个人内容占位文字需站主在 content/ 填写。

## 2026-12-07 植物随机大小、小丑鱼×2（站主要求）
- `scene/plants.js`：每丛植物整体随机缩放，参数 `clumpSize`（海草 0.5~1.7 倍，海带 0.7~1.3 倍），代码叶片和模型版本都生效。
- `creatures/fish-school.js`：小丑鱼 share 0.05→0.1。

## 2026-12-07 粉紫海葵模型

- 参考站主提供的海葵四视图，用本机 Blender 5.3 原创建模，交付 `models-src/anemone_1.glb`；工作文件、贴图和侧面/俯视回读渲染在 `models-src/anemone-work/`，脚本在 `scripts/create-anemone.py`、`scripts/preview-anemone.py`。
- 模型包含矮圆柱底座、下凹口盘和三圈共 60 根圆头触手；一张内嵌渐变贴图实现奶油色到粉紫色底座及浅粉触手。GLB 回读为 1 网格、1 材质、4966 三角面，满足 `anemone` 的 5000 面目标。Blender QA 通过；UV 重叠用于共享渐变贴图，平面封口保留 n-gon。
- 当前没有可用的 Blender MCP 接口，因此按 Aholo Lux3D 技能支持的本机 Blender 路径建模。模型尚未运行 `npm run models` 接入公开目录；下一步若要在网站使用，压缩并登记 `models.json` 后检查场景比例与触手动画。

## 2026-12-07 珊瑚减半、海草×3、鱼群×2、删除海马（站主要求）
- `core/quality.js`：珊瑚预算 high/medium/low 改为 900/550/300（实际约 500 株），鱼 1400/800/400。
- `scene/plants.js`：低矮海草 grass 的 count 1→3（海带不变）。
- 海马：删除 `creatures/seahorse.js`、`public/models/seahorse.glb` 及 models.json、CREDITS、MODEL_SLOTS、zones 里的相关项；原始模型仍在 `models-src/seahorse-work/`，以后要恢复可从 git 历史找回。

## 2026-12-07 珊瑚防穿插、远处黑点
- 珊瑚穿插：`scene/reef.js` 放置时先定大小，再用平面网格检查与已放珊瑚、礁石的间距（每种珊瑚的 `radius` 占地半径，顶部常量 `OVERLAP`、`ROCK_FOOTPRINT`、`PLACE_TRIES`）；礁石改为先定位置，珊瑚避开。挤不下的珊瑚直接不放，珊瑚花园实际数量约 1040 株（原约 1260）。
- 远处黑点：排查确认来自 GTAO 环境遮蔽，它在远处细碎的海扇等珊瑚枝上算出成片黑点，且让帧率约减半（本机 29→60）。高画质默认关闭 AO，网址 `?ao=1` 可临时打开对比。
- 实例化：模型本来就是"加载一次 + InstancedMesh 实例"（`core/variant-instances.js`），每个模型变体只有一份几何体、一次绘制，无需改动。

## 2026-12-07 四张建模参考图待生成
- 已核对 `docs/模型生成提示词.md` 中清洁虾（4:3）、椭圆叶海藻（1:1）、宽叶海带和分叉海带（均为 9:16）的主体描述与纯净背景要求。
- 当前会话没有内置生图工具，环境也未配置 `OPENAI_API_KEY`。本轮没有生成 PNG 或来源记录。后续在可用的生图会话中生成四张图，逐张核验构图、颜色和宽高比后保存到各自的 `*-work` 目录，并写入 `CREDITS.md`。

## 2026-12-02 桌面珊瑚低模烘焙第二版
- 新交付 `models-src/table-work/table-coral-v2.glb`，仍为 9596 三角面。使用 617108 面高模雕刻凹心与凸杯缘，投射到低模的 4K 颜色和切线法线贴图，均内嵌 GLB。
- 重建脚本 `scripts/bake-table-coral-detail.py` 复用已有烘焙工具。`.blend` 保留隐藏高模及可见低模，GLB 只有低模。单独规划盘面、盘底和柄的 UV，修正首轮高模采样不均导致的柄部纹理拉伸。
- 已回读 GLB 检查单网格、9596 三角面、焊接 UV 接缝后闭合与两张内嵌贴图，并检查回读渲染 `preview-v2-glb.png`。表面凹凸由贴图还原，外轮廓仍采用低模轮廓。后续接入网站前可按画面占比缩小贴图。

## 2026-12-02 桌面珊瑚图片和 GLB
- 内置 imagegen 生成 1:1 淡黄绿色桌面珊瑚参考图。Blender 初模完成后对照生成图加宽底脚，调整盘底与柄的过渡、边缘起伏及杯状微纹理。
- 交付 `models-src/table-work/table-coral.glb`，9596 个三角面，内嵌颜色和法线贴图。细小珊瑚杯使用贴图表现。保留参考图、可编辑工程与渲染。
- 已检查闭合网格，重新导入 GLB 检查面数、内嵌贴图并渲染确认。生成脚本为 `scripts/create-table-coral.py`，烘焙复用已有工具。后续可按 table 槽位压缩接入。

## 2026-12-02 花瓶海绵 GLB
- 按参考图制作平底、厚壁、真实内腔与外翻杯口，交付 `models-src/vase-work/vase-sponge.glb`，9800 个三角面。颜色与微孔法线烘焙后内嵌，微孔使用贴图表现。
- 同目录保留可编辑 `.blend` 和原模型/GLB 回读渲染；检查闭合网格、导出面数、两张内嵌贴图及回读外观。重建脚本 `scripts/create-vase-sponge.py`，烘焙复用已有 `export-procedural-glb.py`。后续可按 vase 槽位压缩接入。

## 2026-12-02 花瓶形海绵参考图
- 使用内置 imagegen 生成 1:1 橙红色花瓶形海绵图片，厚壁高杯、向上渐宽、宽大外翻杯口、细孔表面、平整底部，浅灰背景。原图保存在 `models-src/vase-work/reference.png`，本次交付图片，后续可用作建模参考。

## 2026-11-25 疏朗带状海草参考图
- 内置 imagegen 生成五片带状长叶的海草参考图，叶片从同一根点向上生长，高矮错落，叶间留白，深绿叶根渐变到黄绿叶尖。文件为 `models-src/grass2-work/reference.png`。
- 本轮按最新请求交付图片。此前椭圆叶海藻已生成参考图，建模与 GLB 导出尚未进行，后续如恢复该任务需继续完成。

## 2026-11-25 统一交付 GLB
- 验证现有鹦嘴鱼与海马 GLB，并为海星 `models-src/starfish-work/starfish.glb`、海扇 `models-src/fan-work/sea-fan.glb`、橙色灌木珊瑚 `models-src/branchB-work/bush-coral.glb` 补充导出。5 个文件均重新导入 Blender 验证。
- 新导出的程序材质用 `scripts/export-procedural-glb.py` 烘焙为内嵌底色和切线法线贴图，并检查回读渲染。底色未烘焙灯光，导出文件不含场景相机与灯光。没有增加 npm 依赖。
- 灌木珊瑚保持 19790 个三角面。海星保留约 10.5 万三角面，海扇应用原工程细分后约 48.4 万三角面，两者是高细节交付版。若用于网站实时场景，再按对应槽位制作轻量版。

## 2026-11-25 橙色灌木珊瑚 Blender 模型
- 按原参考图制作近球形橙色珊瑚，短枝从共同基部向外分叉。枝条体素融合后减面到 19790 个三角面，保留末梢浅凹与程序材质微孔。
- `models-src/branchB-work/` 内保留可编辑 `.blend`、正反两侧斜视渲染、原参考图及来源记录。可用 `scripts/create-bush-coral.py` 重建，不增加 npm 依赖。
- 重新打开 `.blend` 检查了面数、连通性、闭合边与零面积面。`npm run build` 通过。若需接入网站，可先将程序材质烘焙为贴图并按 `branchB` 槽位预算调整网格，再导出 GLB。

## 2026-11-25 橙色灌木珊瑚参考图
- 用内置 imagegen 生成 `models-src/branchB-work/reference.png`。一丛橙色珊瑚，短密圆头枝条向四周展开，整体近球形，使用浅灰背景与略俯视角度展示枝条层次。
- 本次交付参考图。后续建模时可按 `branchB` 槽位规格复用该图。

## 2026-11-25 海扇珊瑚参考图与 Blender 建模
- 使用内置 imagegen 生成深红色粗枝大网眼的海扇正面图。按参考图提取枝条轮廓并做成带厚度的闭合网格，使用自制深红材质。
- `models-src/fan-work/` 内保留原图、可编辑 `.blend`、正面及斜视渲染和素材来源。重建脚本为 `scripts/create-sea-fan.py`，未增加 npm 依赖。
- Blender 校验基础网格共 60488 个四边面，有 41 个贯通网眼，无开边和退化面。已查看两张渲染，`npm run build` 通过。后续若接入网站，需减面并烘焙材质后再导出 GLB，检查压缩后细枝与网眼是否保持贯通。

## 2026-11-25 海星参考图与 Blender 建模
- 内置 imagegen 生成橙红色五腕海星俯视图。按图提取五腕轮廓，建成闭合、有厚度的 Blender 网格；主要圆凸点为几何，微颗粒由程序材质表现。
- `models-src/starfish-work/` 内有原始参考图、可编辑 `.blend`、正俯视和斜视渲染及素材来源。`scripts/create-starfish.py` 可以重建。未添加 npm 依赖。
- 当前为独立高细节 Blender 模型，约 5.3 万多边形。若后续接入网站，可先减面、将细颗粒烘焙为法线并导出 GLB，再检查小尺寸下的轮廓与观感。

## 2026-11-25 鹦嘴鱼嘴部与尾部修正
- 对照原参考图确认旧版嘴缝只有贴图，尾鳍从单点接入尾柄。重建上下喙和口腔，以及连续的尾柄到微凹扇形尾鳍，修正鳍边贴图取样。
- 静态 GLB 更新到 8802 三角面，保留单一材质和内嵌贴图。已重新导入 Blender 验证，并检查同目录正侧与斜前视角渲染。`npm run build` 通过。
- 眼睛和鳞片仍使用侧面参考投射贴图，贴图带原图明暗。交付目录未进入网站模型槽位。后续如接入网站，检查现有模型压缩的自动减面是否会影响喙尖和尾鳍轮廓。

## 2026-11-25 鹦嘴鱼参考图与 Blender 交付
- 根据站主要求用内置 imagegen 生成头朝右、粗壮伸直、青绿/宝蓝色与粉色鳞边的参考图。
- Blender 5.3 制作体积鱼身、双侧鳍片及内嵌参考投射颜色材质，导出 `models-src/parrotfish-work/parrotfish.glb`，5796 三角面（小于 6000）；同目录保留 `.blend`、参考图、实际渲染、统计与来源记录。
- 重建脚本：`scripts/create-parrotfish.py`，没有新增 npm 依赖。已启动 Blender 打开工程。
- 限制：这是参考投射材质的静态模型；喙与眼睛细节以贴图为主，参考图自带明暗，尚未做去光照贴图或骨骼。
- 下一步：站主审阅 Blender 外观后如需接入，将 GLB 放到 `models-src/parrotfish.glb`，运行资源压缩并检查网页中的朝向与大小；当前没有改变网站模型槽位。

## 当前状态
- **阶段**：画质升级——模型替换阶段（2026-11-23）。站主指出现在只是"2D 雏形"：代码生成的生物和珊瑚只是占位草模，需要换成高质量模型。站主将用 AI 生成 / Sketchfab / Blender 三种方式准备模型
- 站主如何改内容：见 `content/README.md`；如何准备模型：见 `docs/模型制作规范.md`

## 画质升级（2026-11-23）
- 修正之前的错误理解："风格化写实"不等于用代码拼几何体，仍然需要高质量模型；之前取消模型替换是错误的
- 贴图：`core/textures.js` 加载 Poly Haven CC0 贴图（`public/textures/`，来源登记在 CREDITS.md）。沙床用 coast_sand_01 的明暗与法线细节，颜色仍取区域沙色；礁石和岩拱用 coral_ground_02（岩石用球面 uv：`coral-shapes.js` 的 `withSphericalUv`）
- 后期（`core/postfx.js`）：高画质 = 景深 + GTAO 环境遮蔽 + 泛光；中画质 = 泛光；参数在文件顶部；网址 `?ao=0`、`?bloom=0` 可关闭
- 修复：开启泛光时，镜头前进过程中偶发整屏变成纯色。原因是某个像素出现 NaN/无穷大，被泛光的模糊扩散到全屏；在泛光前加了清理无效像素的 SanitizeShader（`core/postfx.js`），并把气泡、水母雾效里的 `pow(x, 2.0)` 改为 `x * x`
- 手机画质与模型精度（2026-11-25，站主选择）：手机改用 medium 档（有阴影、泛光）；大型生物、地标、珊瑚提高精度——贴图 2048（`optimize-models.mjs` 的 LARGE），目标面数：海龟 25000、蝠鲼 20000、沉船 60000、珊瑚 6000~10000；模型总计约 3MB，整站约 5.8MB。资源暂不单独放腾讯云桶（站主无偏好，等有自己的域名后整站迁移再走桶 + CDN）
- 手机也加载模型（2026-11-25）：之前“低画质不加载模型”加上“手机 + 核心数 ≤ 4 判为低画质”，导致 iPhone（Safari 隐藏真实核心数）只显示代码草模。现在所有画质都加载模型；手机一律用 low 档（生物数量少、无阴影/泛光/景深），清晰度 1.5 倍，卡顿时由帧率保护自动降低；电脑核心数或内存 ≤ 4 用 medium
- 躲避鼠标时不钻进海底（2026-11-25）：鱼每帧检查离地高度（`fish-school.js` 的 MIN_CLEARANCE × 鱼的大小），低于就托住并去掉向下速度；海龟/蝠鲼下潜不低于 height[0]；`driftAway()` 新增 minY 参数，海马、水母漂开时不沉进沙里。实测按住鼠标后 366 条可见鱼无一低于海床
- 生物躲避鼠标（2026-11-25）：`core/pointer.js` 新增 `pointer.proximity()`（离鼠标射线多近）和 `driftAway()`（悬浮生物被碰到后漂开、再慢慢回位）。鱼群改用 proximity；海龟/蝠鲼（`wanderer.js`）受惊时转向远离、加速并上浮下潜，逐渐恢复；螃蟹横着快速逃开 1.2 秒；海马、水母慢慢漂开。参数都在各文件顶部的 FLEE_* 常量。海龟只在海带森林出现。鳍肢扇动抽成 `creatures/fin-flap.js`，海龟和蝠鲼模型都用（无骨骼动画时），扇动相位由 JS 推进，受惊游得快时扇得也快
- 取消滚轮带动的生物加速（2026-11-25，站主要求）：鱼群速度、摆尾频率、蝠鲼扇翅、海龟/蝠鲼游速、螃蟹步速都不再随 `travel.speed01` 变化，`uSwimBoost` 已删除；镜头的划水起伏、视野变宽、迎面气泡保留。海龟模型朝向修正为 rotateY -90（之前判断反了，像倒退游）；模型没有骨骼动画时用顶点着色器让鳍肢划水（`turtle.js` 的 `addFlipperFlap`，参数在其上方常量）
- 批量接入模型（2026-11-25）：蓝倒吊、黄倒吊、蝴蝶鱼、粉橙小鱼、青绿小鱼、海龟、蝠鲼、螃蟹、鹿角珊瑚、海带、沉船。压缩脚本改为所有槽位按 `TARGET_TRIS` 自动减面（超 30% 才减），并新增 `scripts/repair-texture.mjs`：把 Tripo 未上色的灰色（RGB≈124~148）向外扩 2px 后用周围颜色填满。原始 155MB → 压缩后约 1.8MB。朝向用“鱼身较厚一端是鱼头”判断后写入 models.json（rotateY）。模型珊瑚不再叠加代码渐变、自发光加强、鹿角珊瑚尺寸 2.4→1.6；海草在各区域加密、铺得更开（zones.js 的 grass、plants.js 的 modelEvery/modelScale/x）。`tools/model-viewer.html` 支持 `?m=` 多个模型与坐标轴
- 第二个真实模型：海草 `grass_1.glb`（Tripo，10474 面）。压缩脚本对 grass/kelp 自动减面（`TARGET_TRIS`），减到 1496 面后外形几乎无差别；模型版本的海草改为每 `modelEvery` 片叶子的位置放一个模型（grass 8、kelp 3），并去掉代码版本的根暗尖亮渐变（`variantInstances` 的 patch 回调新增 isModel 参数）。新增 `tools/model-viewer.html` 模型预览页。`GLBmodle/`、`image/` 为站主工作素材，已加入 .gitignore（2026-11-25）
- 模型变体与植物（2026-11-23）：一个槽位可有多个变体（`槽位名_编号.glb`），实例按 i % 变体数分配；新增 `core/variant-instances.js`（`variantInstances()` 统一处理“代码草模先显示 → 模型到了替换 → 多变体分配”，鱼/珊瑚/海草/海带/海马/螃蟹/海星都用它）；海草 `grass`、海带 `kelp` 槽位：换成模型时每丛只放一个模型；`npm run models` 自动生成 models.json（保留旋转缩放设置）并清理已删除的模型。已用临时测试模型验证后删除
- 加载优化（2026-11-23）：模型改为后台加载、草模先显示、到了自动替换（`models.js` 的 `onModelReady` / `createInstancedWithModel` / `swapGroupWhenReady`），低画质不加载模型；原始模型放 `models-src/`，`npm run models` 压缩（小丑鱼 576KB→82KB）；原始贴图放 `textures-src/`，`npm run textures` 转 WebP（4.9MB→1.9MB）。打包后总体积约 2.9MB
- 修复：光束边缘黑线——GTAO 把半透明面片当实心物体算遮蔽；改为 `SolidOnlyGTAOPass`，跳过透明材质和 `userData.noAO` 的物体；气泡亮度封顶，避免被泛光放大成光团
- 第一个真实模型：`public/models/clownfish.glb`（Tripo 生成，原始文件鱼头朝 -Z，登记时用 `rotateY: -90` 修正）
- 模型系统（`core/models.js`）：启动时读取 `public/models/models.json`，用 GLTFLoader（支持 meshopt）加载，按 `MODEL_SLOTS` 统一朝向和尺寸。`modelOrFallback()` 提供“有模型用模型、否则用代码生成”的统一写法，已接入鱼群、珊瑚、海马、螃蟹、海星；`instantiateModel()` 用于海龟、蝠鲼、沉船（有动画时播放第一个动画）。已用临时测试模型验证整条流程

## 第三阶段（2026-11-23）
- 沉船移到镜头停靠点右前方（`scene/props.js` 顶部 `SHIP_OFFSET`、`SHIP_X`）
- 海马（`creatures/seahorse.js`）：草甸、珊瑚、海带区，数量由区域 `seahorse` 字段决定
- 声音（`ui/sound.js`）：Web Audio 实时合成，无音频文件——褐噪声海浪低鸣（越深越闷）+ 随机气泡声，点击冒泡时也有声；默认静音，选择存在 localStorage
- 手机端：竖屏自动加宽视野（`core/camera-rig.js` 的 `baseFov`）；首屏时隐藏深度计；面板全屏；首屏提示改为"向上滑动"（`site.json` 可用 `hintTouch` 自定义）
- 打包：`vite.config.js` 把 three.js 拆成单独文件（gzip 后约 149KB + 业务代码约 47KB）

## 分区改造（2026-11-23）
- `core/zones.js`：区域预设（sandbar / meadow / garden / wall / kelp / abyss），每个定义水色、雾、光照、海床深度、沙丘、两侧礁壁、沙色、珊瑚种类与密度、海草/海带、海星、螃蟹、鱼种权重、大型生物、水母、地标；`buildZoneLayout(sections)` 计算各区域位置与总长度（`world.length`，6 个板块约 354），板块停靠点 = 区域起点 + 35%
- `core/env.js` 的地形高度、水色、光照都从区域插值（边界 ±12 平滑过渡）；原 `TRAVEL_LENGTH` 常量已删除，改用 `world.length`
- 按区域生成：珊瑚与礁石（`scene/reef.js`）、海草与海带（`scene/plants.js`，原 seagrass.js）、海星与螃蟹（`creatures/critters.js`）、水母（`jellyfish.js`）；鱼群按区域鱼种权重决定是否出现（`fish-school.js` 中 `s.hidden`）；海龟/蝠鲼只在 `wanderers` 列表包含它们的区域出现（`wanderer.js` 的 `kind`）
- 地标（`scene/props.js`）：草甸区沉船、礁壁区岩拱（站点物件后方作背景框景）
- 首屏（`ui/hero.js`）：名字、一句话、`site.json` 的 `actions` 按钮；起点镜头在水面下方，前 28 单位潜到海底（`core/camera-rig.js`）

## 第二阶段：导航与内容（2026-11-23）
- 内容：`content/site.json` + `content/sections/NN-xxx.json`（文件名数字决定顺序）+ `content/posts/*.md`；`src/content/loader.js` 用 `import.meta.glob` 打包读取，整理成树（一级板块 / 二级 / 三级），未写 `distance` 的板块沿旅程均匀分布，最后一个在深海；Markdown 用 `marked` 渲染
- 沿途站点：`scene/stations.js`（物件 + 投影到屏幕的 HTML 标签，悬停发光，点击打开），物件造型在 `scene/markers.js`（bottle/chest/sign/shell/lantern，替代了原 placeholders.js）
- 导航：`ui/depth-gauge.js` 右侧深度计（悬停刻度展开二级）；`ui/toc.js` 右上角目录树（三级）；`ui/panel.js` 右侧内容面板（面包屑、正文、技能条、链接、子项卡片与分类筛选）；`ui/router.js` 网址 `#/板块/子项/三级` 驱动，可分享、可后退
- 在面板/目录中滚动不会带动镜头（带 `data-ui-scroll` 的元素被 `core/travel.js` 忽略）
- 气泡改为偶尔冒一串，参数在 `scene/bubbles.js` 顶部
- 导航跳转：距离 < 40 时游过去，否则水色薄幕转场后瞬移（`ui/veil.js`、`travel.jumpTo()`）；各模块通过 `travel.jumps` 计数在瞬移后重新布置生物
- 运行：`npm install` → `npm run dev` → 打开 http://localhost:5173
- 调试：网址加 `?debug` 显示帧率/距离/深度，控制台可用 `__ocean.travel.flyTo(600)` 跳到指定距离；`?quality=low|medium|high` 强制画质；`?dof=0` 关景深；`?shadows=0` 关阴影

## 第二版调整（2026-11-23，站主反馈）
- 水色：浅海松石绿 → 清透宝石蓝，雾更淡更通透（`core/env.js`）
- 沙地：偶白珊瑚沙 + 沙纹 + 细沙粒（`scene/seabed.js`）
- 珊瑚：颜色更自然（根暗顶亮渐变 + 孔洞纹理），新增桌面珊瑚、海葵（会摆动），密度翻倍形成连续礁带（`scene/reef.js`、`scene/coral-shapes.js`）
- 海草：数量减少，改为橄榄绿宽叶带（`scene/seagrass.js`）
- 光影：焦散更强更锐并带彩虹色边、在阴影中变暗；光束更多更明显；太阳阴影（高/中画质）；景深后期（仅高画质，`core/postfx.js`）
- 生物：鱼更大更多，新增蝴蝶鱼、鹦嘴鱼（近景大鱼）、清洁虾；新增海龟、蝠鲼（`creatures/turtle.js`、`manta.js`，共用 `wanderer.js`）、螃蟹与海星（`critters.js`）、深海发光水母（`jellyfish.js`）
- 运动：前进更快；静止时镜头轻微漂浮晃动；游动时有划水起伏和视野变宽（`core/camera-rig.js`）；静止时也会随机冒出气泡串
- 修复：自定义着色器缺少颜色空间转换；气泡法线 NaN 导致景深下出现黑点（`pow` 负数底与 0 缩放）

## 已实现（第一阶段）
- 滚轮 / 触摸 / 键盘前进，带惯性（`src/core/travel.js`），已预留 `flyTo()` 给导航用
- 随深度变化的水色、雾、光照，旅程后段下潜进入深海（`src/core/env.js`）
- 海底沙床 + 动态焦散光斑（`scene/seabed.js`、`scene/caustics.js`，焦散通过 `core/material-patch.js` 注入所有标准材质）
- 水体穹顶 + 水下看到的波光海面（`scene/surface.js`），摇曳的阳光光束（`scene/godrays.js`），悬浮颗粒（`scene/particles.js`）
- 程序生成的珊瑚/海绵/礁石（`scene/coral-shapes.js`、`scene/reef.js`），摆动的海草（`scene/seagrass.js`）
- 5 种热带鱼群：小丑鱼、蓝倒吊、黄倒吊、金拟花鮨、光鳃鱼（`creatures/`）—— 滚动越快游得越快、摆尾越急；鼠标靠近会散开
- 气泡：海底气泡串、游动时迎面气泡（速度越快越多）、点击冒泡（`scene/bubbles.js`）
- 镜头随鼠标微移
- 性能分级 + 帧率过低时自动降低分辨率（`core/quality.js`），照顾“减少动态效果”

## 下一步（接手者直接从这里开始）
1. [ ] **站主准备模型**（按 `docs/模型制作规范.md`，优先：五种主要鱼、海龟、蝠鲼），放进 `public/models/` 后逐个接入、调整朝向与大小
2. [ ] 加“素材致谢”页（CC BY 模型要求署名），可作为一个内容板块或页脚链接
3. [ ] 站主填写真实内容（进行中）
4. [ ] 站主试听声音、在真机手机上试用，按反馈调整
5. [x] 加载画面（`ui/loader.js` + index.html 内的 `#loader`）：着色器 `compileAsync` 预编译完成并渲染 3 帧后淡出，最长等 10 秒
6. [ ] 部署上线：站主选择腾讯云 COS 静态网站，步骤见 `docs/部署到腾讯云.md`（上传 dist/ 内容；2024 年后的存储桶需绑定自定义域名，大陆地域需备案）
7. [ ] 可选：英文版（需求里预留）、深海鱼种、彩蛋

## 已知问题
- 内置预览窗口里帧率约 35，会自动降分辨率；在正常浏览器中应更流畅，需真机确认
- 直接改 `travel.distance` 瞬移时鱼群不会立刻刷新，要过一会儿才出现（正常滚动无此问题）
- 热带鱼群在深海段也会出现（不太合理，第三阶段处理）
- 内置预览窗口中开启阴影+景深后仍约 60fps；低配设备未实测

## 决策记录
| 日期 | 决策 | 理由 |
|---|---|---|
| 2026-11-23 | 写实 3D，Vite + Three.js + 原生 JS | 站主选择；轻量、各 agent 都熟悉 |
| 2026-11-23 | 内容全部放在 `content/` 的 JSON/Markdown 中 | 站主只改内容不改代码 |
| 2026-11-23 | 用 AGENTS.md 作为统一规范，其余入口文件只指向它 | 多个 AI agent 轮流开发 |
| 2026-11-23 | 原型先全部程序生成（鱼、珊瑚、贴图），不依赖外部模型 | 先确认感觉，避免下载/版权问题卡住 |
| 2026-11-23 | 色调映射用 NeutralToneMapping，材质加少量自发光（selfLit） | 在蓝色水体中保持高饱和色彩 |
| 2026-11-23 | 新增依赖 `marked` 渲染 Markdown | 体积小、成熟；内容为站主本人撰写，不做额外清洗 |
| 2026-11-23 | 内容在构建时打包（import.meta.glob），不在运行时请求 | 纯静态部署即可，改内容后 Vite 自动热更新 |
| 2026-11-23 | 用 hash 路由（#/a/b/c） | 静态托管无需服务器重写规则，链接可分享 |
| 2026-11-23 | 开发依赖 `@gltf-transform/cli`、`sharp` | 模型 meshopt 压缩与贴图 WebP 转换；只在开发时使用，不进入网站代码 |

## 工作日志
### 2026-11-26 · Codex 录音学习笔记
- 按站主要求整理 DAY17 的录音转写稿，从 58:29 的 AI 模型评测部分至 3:29:08；交付 `output/pdf/AI模型评测_录音整理与纠错.pdf`（12 页）及同名可编辑 TXT。
- 区分录音要点、纠错和补充，添加题集构建、评分、统计、RAG/Agent、K12 数学案例、报告与回归内容，附 10 份一手资料。
- 转写中无法确认的人名、机构、融资和榜单数字保留为待核实；未将课堂案例改写为站主经历。
- 当前 Windows 运行时未提供 Word 排版渲染组件，改用 PDF；已渲染并逐页检查全部 12 页，`npm run build` 通过。网站功能未改动。
- 本次整理已完成；网站下一步仍按上方模型准备及接入计划推进。若要核对待确认的专名与数字，需要回听对应原始录音。

### 2026-11-23 · Claude Code（第七次）
- 加载画面；PBR 贴图、环境遮蔽与泛光；模型加载系统与模型制作规范
### 2026-11-23 · Claude Code（第六次）
- 第三阶段：沉船位置、海马、合成声音、手机适配、打包拆分，`npm run build` 通过
### 2026-11-23 · Claude Code（第五次）
- 目录跳转改转场瞬移；方向调整后完成分区改造与首屏，`npm run build` 通过
### 2026-11-23 · Claude Code（第四次）
- 气泡减量；完成第二阶段导航与内容系统，`npm run build` 通过
### 2026-11-23 · Claude Code（第三次）
- 按站主反馈完成第二版调整（见上方"第二版调整"），`npm run build` 通过
### 2026-11-23 · Claude Code（第二次）
- 完成第一阶段场景原型，`npm run build` 通过
### 2026-11-23 · Claude Code
- 用选择题确认了全部需求，写入 `docs/需求确认.md`
- 建立 AGENTS.md 及 Claude / Gemini / Cursor / Copilot / Trae 的入口文件
- git 初始化

### 2026-11-25 Blender 双开分工
- Codex 控制 Blender 5.3；Claude 控制便携版 Blender 4.5.3（C:\Tools\Blender45）。
- Claude 这边不用 MCP，用 `tools/blender/exec-server.py`（在 Blender 里监听 127.0.0.1:8889，执行发来的 Python）+ `node tools/blender/send.mjs 脚本.py` 发送代码。
- 启动：`blender.exe --python tools/blender/exec-server.py`（端口可用环境变量 BLENDER_EXEC_PORT 改）。
- 分工约定：两边做不同槽位的模型；`npm run models` 只由一方在都导出完后统一运行。


### 2026-11-25 海马模型（Claude，Blender 4.5）
- 按站主给的参考图建模：`scripts/create-seahorse.py`，成品在 `models-src/seahorse-work/seahorse.glb`（4486 面）。`scripts/render-preview.py` 渲染侧面和斜前方预览图。
- **还没接入网站**：站主要求等全部模型到位再统一放。接入时把 glb 复制到 `models-src/seahorse.glb`，然后运行 `npm run models`。
- 已知不足：吻部顶面和颈部前侧贴图有轻微拉伸；头冠比参考图小；骨环起伏主要靠贴图表现。


### 2026-11-26 · Codex 补交 Word 学习笔记
- 按站主要求生成同名 DOCX，保留章节、纠错标记与可点击参考链接；逐字核对转换后的全部正文无遗漏。
- Word 文件位于 output/pdf/AI模型评测_录音整理与纠错.docx。尝试标准渲染器后确认缺少 soffice.exe，未完成 Word 的分页预览；内容已验证，原 PDF 已逐页检查。
- 本次交付完成，无网站代码改动。


### 2026-11-26 · Codex 按参考格式重排评测笔记
- 参考站主提供的第二周周天笔记整理.docx，重写为总览、三级标题、概念解释、通俗理解、课堂例子与比较表格的学习笔记。
- 按最新要求去掉纠错、补充与录音要点标记，删除独立纠错和统计扩展专题，聚焦录音评测主线。交付 output/pdf/AI模型评测笔记整理.docx。
- 原参考文件保持不变；已核对全部7372字文本与3张表格，Word包可正常解析。标准渲染器仍因缺少soffice.exe失败，未验证实际分页。
- 本次完成，无后续文档待办；网站工作仍按原计划推进。


### 2026-12-07 已建好的模型接入网站（Claude）
- 站主要求先看效果，已把 12 个已建好的模型接入：鹦嘴鱼、海马、清洁虾、海星、灌木珊瑚×1、海扇×1、花瓶海绵×1、桌面珊瑚×1（用 v2）、海草×2 新变体（grass_2/3）、海带×2 新变体（kelp_2/3）。做法：复制到 `models-src/` 根目录并按槽位命名，运行 `npm run models`。`npm run build` 通过。
- 压缩脚本会重新压缩全部模型，所以旧模型的 glb 字节也变了（内容不变）。
- 海扇 48 万→7984 面、海星 10.5 万→1502 面，是脚本自动减面。网格形状还在，细节有损失。
- 已在浏览器看过：模型预览页（朝向）、花园区、简历区、技能区、海带区。**没有逐个确认**海马、虾、海星、鹦嘴鱼在场景里的样子。桌面珊瑚在场景里偏平、有块状感，待看。
- 还没做：脑珊瑚×3、管状海绵×3、海葵×2；变体：鹿角珊瑚 2、灌木珊瑚 2、海扇 1、花瓶海绵 1、桌面珊瑚 1。
- 提交范围只含接入的模型、登记表和文档；Codex 的建模脚本（`scripts/create-*.py`、`plant_*.py`）、`*-work` 文件夹、`tmp/`、`output/pdf/` 没有动。
