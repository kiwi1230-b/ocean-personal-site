# 给当前 Blender 场景里的模型渲染预览图（侧面 + 斜前方），用于对照参考图检查
# 用法：先运行建模脚本，再 node tools/blender/send.mjs scripts/render-preview.py
# 输出到 PREVIEW_DIR（默认取场景文件所在文件夹）
import bpy, math
from pathlib import Path
from mathutils import Vector

RES = (768, 1024)
VIEWS = {'preview': (0, -1, 0), 'preview-three-quarter': (0.6, -0.8, 0.25)}  # 相机方向
BG = (0.86, 0.86, 0.87)

scene = bpy.context.scene
target = [o for o in scene.objects if o.type == 'MESH']
out_dir = Path(bpy.data.filepath).parent

# 包围盒
pts = [o.matrix_world @ Vector(c) for o in target for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
center, size = (lo + hi) / 2, max((hi - lo).length, 1e-3)

for o in [o for o in scene.objects if o.type in ('CAMERA', 'LIGHT')]:
    bpy.data.objects.remove(o, do_unlink=True)
cam = bpy.data.objects.new('preview-cam', bpy.data.cameras.new('preview-cam'))
cam.data.type = 'ORTHO'
cam.data.ortho_scale = size * 1.05
scene.collection.objects.link(cam)
scene.camera = cam
for name, energy, rot in (('key', 3.5, (50, 0, -30)), ('fill', 1.5, (60, 0, 150))):
    light = bpy.data.objects.new(name, bpy.data.lights.new(name, 'SUN'))
    light.data.energy = energy
    light.rotation_euler = [math.radians(a) for a in rot]
    scene.collection.objects.link(light)

world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (*BG, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.8
scene.render.engine = 'BLENDER_EEVEE_NEXT'
scene.render.resolution_x, scene.render.resolution_y = RES
scene.view_settings.view_transform = 'Standard'

for name, d in VIEWS.items():
    d = Vector(d).normalized()
    cam.location = center + d * size * 3
    cam.rotation_euler = (center - cam.location).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = str(out_dir / f'{name}.png')
    bpy.ops.render.render(write_still=True)
    print('已渲染', scene.render.filepath)
