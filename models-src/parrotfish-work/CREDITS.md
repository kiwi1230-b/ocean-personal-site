# 鹦嘴鱼素材记录

- 作者：Codex 按站主要求在 Blender 中制作；未使用第三方模型。
- 参考图：OpenAI 内置 imagegen 生成，2026-11-25；原始描述为单条鹦嘴鱼正侧面全身、头朝右、身体粗壮伸直、青绿至宝蓝渐变、粉色鳞片边缘、鹦鹉喙与粉色鳍边，浅灰背景，无文字。
- 制作：体积截面网格、双侧鱼鳍、立体上下喙与口腔、连续尾柄与尾鳍。网格共 8802 个三角面，颜色贴图为参考图投射并内嵌于 GLB。
- 使用：为站主项目生成；AI 参考图适用 OpenAI 服务条款，不冒称 CC0 第三方素材。
- 限制：静态模型，未绑定骨骼。颜色贴图保留参考图明暗，眼睛与鳞片细节主要由贴图表现。
- 文件：parrotfish.glb 为交付模型，parrotfish.blend 为可编辑工程，preview.png 和 preview-three-quarter.png 分别为正侧和斜前方渲染。
- 重建：在项目根目录执行 Blender --background --python scripts/create-parrotfish.py。
