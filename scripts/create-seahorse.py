# 按参考图制作海马模型（models-src/seahorse-work/reference.png，1024×1536，头朝右的正侧面）
# 运行：blender --background --python scripts/create-seahorse.py
#   或在已打开的 Blender 里：node tools/blender/send.mjs scripts/create-seahorse.py
# 做法：沿参考图量出的中心线扫出管状身体（头、身体、卷尾、头冠各一段），
#       截面半径取自参考图的轮廓宽度，贴图从侧面把参考图投影上去
import bpy, math
from pathlib import Path
from mathutils import Vector

ROOT = Path(r'H:\AI\DAY15')
WORK = ROOT / 'models-src/seahorse-work'
IMAGE = WORK / 'reference.png'
IMG_W, IMG_H = 1024, 1536
SCALE = 1 / 1000  # 像素 → Blender 单位（网站会自动缩放到规定高度）

SIDES = 16          # 每圈截面的顶点数
DEPTH = 0.72        # 身体厚度 / 侧面宽度（取自正视图）
RIDGE = 0.07        # 截面四个棱角的凸起程度（海马骨板）
UV_INSET = 0.85     # 贴图采样往中心线收一点，避免轮廓边缘采到灰色背景
SEGMENT_PX = 34     # 骨环间距（像素），身体表面做出轻微的环节起伏
SEGMENT_BUMP = 0.04
MASK_SATURATION = 0.18  # 饱和度高于它的像素算作海马身体（背景是浅灰）

# 各段中心线：(x, y, 半径)，单位是参考图像素；rings 为这一段的圈数
PARTS = {
    'body': dict(rings=96, depth=DEPTH, points=[
        (430, 175, 20), (395, 215, 75), (368, 300, 100), (395, 420, 135), (448, 520, 153),
        (456, 620, 162), (450, 720, 157), (430, 805, 126), (388, 878, 95), (346, 968, 78),
        (312, 1060, 70), (292, 1160, 64), (288, 1255, 60), (310, 1360, 55), (395, 1420, 48),
        (505, 1405, 42), (556, 1325, 37), (520, 1222, 30), (440, 1222, 25), (410, 1290, 20),
        (448, 1335, 15), (488, 1308, 10), (476, 1282, 4),
    ]),
    'head': dict(rings=36, depth=0.7, points=[
        (430, 200, 20), (470, 190, 80), (535, 185, 105), (600, 205, 108), (655, 240, 90),
        (700, 268, 76), (735, 298, 56), (770, 337, 34), (805, 355, 30), (845, 374, 31),
        (878, 381, 30), (898, 376, 22), (906, 374, 4),
    ]),
    'crown': dict(rings=8, depth=0.6, points=[
        (575, 150, 55), (588, 100, 40), (588, 60, 24), (565, 35, 8),
    ]),
}
# 背鳍：扇形薄片（根部在背上，像素坐标）
FIN_ROOT = [(300, 540), (292, 620), (285, 700), (290, 790)]
FIN_EDGE = [(300, 525), (215, 545), (170, 600), (165, 680), (190, 760), (240, 800), (292, 805)]


def catmull(points, n):
    """把控制点按 Catmull-Rom 插值，再按弧长重新均匀取 n 个点"""
    pts = [Vector((p[0], p[1], p[2])) for p in points]
    ext = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    dense = []
    for i in range(1, len(ext) - 2):
        p0, p1, p2, p3 = ext[i - 1], ext[i], ext[i + 1], ext[i + 2]
        for k in range(20):
            t = k / 20
            dense.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    dense.append(pts[-1])
    lengths = [0.0]
    for a, b in zip(dense, dense[1:]):
        lengths.append(lengths[-1] + (b.xy - a.xy).length)
    out, j = [], 0
    for i in range(n):
        s = lengths[-1] * i / (n - 1)
        while j < len(lengths) - 2 and lengths[j + 1] < s:
            j += 1
        f = (s - lengths[j]) / max(lengths[j + 1] - lengths[j], 1e-6)
        out.append((dense[j].lerp(dense[j + 1], f), s))
    return out


def to3d(x, y, depth=0.0):
    return Vector((x * SCALE, depth * SCALE, -y * SCALE))


def to_uv(x, y):
    return (x / IMG_W, 1 - y / IMG_H)


def load_mask():
    """参考图里海马身体所在的像素（饱和度高的地方），用来避免贴图采到灰色背景"""
    import numpy as np
    img = bpy.data.images.load(str(IMAGE), check_existing=True)
    px = np.array(img.pixels[:], dtype=np.float32).reshape(IMG_H, IMG_W, 4)[::-1, :, :3]
    return (px.max(-1) - px.min(-1)) > MASK_SATURATION


def inside_uv(x, y, cx, cy):
    """采样点落在背景上时，沿着朝中心线的方向往里挪，直到落在身体上"""
    for k in range(21):
        f = k / 20
        sx, sy = x + (cx - x) * f, y + (cy - y) * f
        ix, iy = int(min(max(sx, 0), IMG_W - 1)), int(min(max(sy, 0), IMG_H - 1))
        if MASK[iy, ix]:
            return to_uv(sx, sy)
    return to_uv(cx, cy)


def sweep(name, spec):
    samples = catmull(spec['points'], spec['rings'])
    verts, uvs, faces = [], [], []
    for i, (c, s) in enumerate(samples):
        nxt = samples[min(i + 1, len(samples) - 1)][0]
        prv = samples[max(i - 1, 0)][0]
        t = (nxt.xy - prv.xy).normalized()
        n = Vector((-t.y, t.x))  # 图片平面内垂直于中心线的方向
        bump = 1 + SEGMENT_BUMP * max(0.0, math.cos(2 * math.pi * s / SEGMENT_PX)) ** 6
        for j in range(SIDES):
            a = 2 * math.pi * j / SIDES
            r = c.z * bump * (1 + RIDGE * math.cos(4 * a + math.pi / 4) ** 8)
            x = c.x + n.x * r * math.cos(a)
            y = c.y + n.y * r * math.cos(a)
            verts.append(to3d(x, y, r * spec['depth'] * math.sin(a)))
            uvs.append(inside_uv(c.x + n.x * c.z * math.cos(a) * UV_INSET, c.y + n.y * c.z * math.cos(a) * UV_INSET, c.x, c.y))
    for i in range(len(samples) - 1):
        for j in range(SIDES):
            a, b = i * SIDES + j, i * SIDES + (j + 1) % SIDES
            faces.append((a, b, b + SIDES, a + SIDES))
    # 两端封口
    for ring in (0, len(samples) - 1):
        c = samples[ring][0]
        verts.append(to3d(c.x, c.y))
        uvs.append(to_uv(c.x, c.y))
        ci = len(verts) - 1
        for j in range(SIDES):
            a, b = ring * SIDES + j, ring * SIDES + (j + 1) % SIDES
            faces.append((a, ci, b) if ring == 0 else (b, ci, a))
    return build(name, verts, uvs, faces)


def fin():
    # 根部与外缘之间连成扇形三角带（双面显示）
    verts, uvs, faces = [], [], []
    root_c = (sum(p[0] for p in FIN_ROOT) / 4, sum(p[1] for p in FIN_ROOT) / 4)
    for x, y in [root_c] + FIN_EDGE:
        verts.append(to3d(x, y))
        uvs.append(to_uv(x, y))
    for i in range(1, len(FIN_EDGE)):
        faces.append((0, i, i + 1))
    return build('fin', verts, uvs, faces)


def build(name, verts, uvs, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(v) for v in verts], [], faces)
    layer = mesh.uv_layers.new(name='UVMap')
    for poly in mesh.polygons:
        for li in poly.loop_indices:
            layer.data[li].uv = uvs[mesh.loops[li].vertex_index]
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    return obj


def material():
    mat = bpy.data.materials.get('seahorse') or bpy.data.materials.new('seahorse')
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    nodes.clear()
    bsdf = nodes.new('ShaderNodeBsdfPrincipled')
    bsdf.inputs['Roughness'].default_value = 0.55
    tex = nodes.new('ShaderNodeTexImage')
    tex.image = bpy.data.images.load(str(IMAGE), check_existing=True)
    tex.interpolation = 'Linear'
    out = nodes.new('ShaderNodeOutputMaterial')
    mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    mat.node_tree.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    mat.use_backface_culling = False
    return mat


# —— 重建场景 ——
MASK = load_mask()
for o in list(bpy.data.objects):
    bpy.data.objects.remove(o, do_unlink=True)
parts = [sweep(k, v) for k, v in PARTS.items()] + [fin()]
mat = material()
for o in parts:
    o.data.materials.append(mat)
    for p in o.data.polygons:
        p.use_smooth = True
bpy.ops.object.select_all(action='DESELECT')
for o in parts:
    o.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
horse = bpy.context.active_object
horse.name = 'seahorse'
# 原点放到包围盒中心，方便查看
bpy.ops.object.origin_set(type='ORIGIN_GEOMETRY', center='BOUNDS')
horse.location = (0, 0, 0)
tris = sum(len(p.vertices) - 2 for p in horse.data.polygons)
print('三角面数', tris, '尺寸', tuple(round(d, 3) for d in horse.dimensions))

bpy.ops.wm.save_as_mainfile(filepath=str(WORK / 'seahorse.blend'))
bpy.ops.export_scene.gltf(filepath=str(WORK / 'seahorse.glb'), export_format='GLB', use_selection=True, export_yup=True, export_apply=True)
print('已导出', WORK / 'seahorse.glb')
