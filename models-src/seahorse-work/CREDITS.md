# 海马模型素材说明
- 作者：Claude 按站主提供的参考图在 Blender 4.5 中用脚本建模，没有使用第三方模型。
- 参考图：站主提供的 AI 生成图（reference.png 侧面、turnaround.png 四视图），2026-11-25。
- 做法：沿参考图量出的中心线扫出身体、头部、头冠三段管状网格，加一片背鳍；截面半径取自参考图轮廓，厚度取自正视图；颜色贴图是把参考图从侧面投影上去，并避开灰色背景。
- 规格：4486 个三角面，头朝 +X、上方 +Y（glTF）；静态模型，没有骨骼。
- 文件：seahorse.glb 是成品，seahorse.blend 是可编辑工程，preview.png 和 preview-three-quarter.png 是侧面和斜前方的渲染图。
- 重建：在项目根目录运行 `blender --background --python scripts/create-seahorse.py`，预览图用 `scripts/render-preview.py` 渲染。
- 现状：还没有放进 `models-src/` 根目录，所以网站暂时不会用它（站主要求等模型全部到位再统一接入）。接入时复制为 `models-src/seahorse.glb`，再运行 `npm run models`。
