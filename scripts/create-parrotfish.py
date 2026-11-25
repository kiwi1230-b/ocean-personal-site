import bpy, math, json
from pathlib import Path
from mathutils import Vector

# 参数集中配置；以参考图像素坐标雕出体积，X 为头部方向。
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'models-src/parrotfish-work'
RINGS, SIDES = 72, 40
WIDTH, HEIGHT = 1774, 887
SCALE = 1.6 / 1740
PROFILE = [
    (390,337,518,33), (450,330,528,54), (525,290,554,81),
    (650,226,600,119), (800,175,651,153), (1000,152,673,183),
    (1200,151,669,180), (1370,191,646,151), (1490,246,621,119),
    (1580,287,596,91), (1630,312,578,73), (1655,326,574,64),
]
# 尾鳍各截面的下缘、上缘、厚度和内凹量，从尾尖到尾柄。
TAIL = [
    (0, 26, 671, 18, 238, 1.6, 19),
    (.08, 51, 669, 44, 233, 3, 16),
    (.23, 107, 652, 103, 245, 5, 11),
    (.47, 198, 612, 194, 277, 9, 6),
    (.73, 294, 559, 293, 312, 17, 1),
    (1, 390, 518, 390, 337, 33, 0),
]
# 参考图尾鳍内侧的采样边界，避免浅灰底色混进粉色鳍边。
TAIL_TEXTURE_EDGE = [
    (233, 22), (243, 19), (256, 39), (269, 45), (295, 52), (316, 53),
    (360, 50), (412, 47), (477, 43), (529, 47), (568, 52), (600, 55),
    (633, 50), (646, 48), (659, 41), (672, 22),
]
# 喙的顶部/底部轮廓、口沿和半宽，最后一圈收成圆钝的喙尖。
UPPER_BEAK = [
    (1655, 326, 1655, 450, 64), (1680, 343, 1680, 454, 51),
    (1704, 362, 1704, 458, 41), (1725, 384, 1726, 464, 32),
    (1743, 409, 1744, 466, 21), (1753, 431, 1754, 469, 11),
    (1758, 451, 1760, 473, 4), (1760, 463, 1761, 472, 1.6),
]
LOWER_BEAK = [
    (1655, 574, 1655, 450, 64), (1678, 565, 1677, 466, 56),
    (1700, 556, 1699, 480, 45), (1719, 543, 1719, 488, 33),
    (1734, 529, 1734, 495, 21), (1743, 516, 1742, 499, 11),
    (1747, 507, 1747, 500, 4), (1748, 503, 1748, 500, 1.6),
]
MOUTH_UV = (1701 / WIDTH, 1 - 462 / HEIGHT)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
verts, faces, uvcoords = [], [], []
mouth_faces = set()

def point(px, py, depth=0):
    return ((px-890)*SCALE, depth*SCALE, (465-py)*SCALE)

def vert(px, py, depth=0):
    verts.append(point(px,py,depth))
    uvcoords.append((px/WIDTH,1-py/HEIGHT))
    return len(verts)-1

def interpolate(table, x):
    # 用相邻控制点估计斜率，让截面变化在连接处保持平顺。
    for i, (a, b) in enumerate(zip(table, table[1:])):
        if x > b[0]:
            continue
        left = table[max(0, i - 1)]
        right = table[min(i + 2, len(table) - 1)]
        span = b[0] - a[0]
        t = (x - a[0]) / span
        values = []
        for k in range(1, len(a)):
            m0 = (b[k] - left[k]) / (b[0] - left[0]) * span
            m1 = (right[k] - a[k]) / (right[0] - a[0]) * span
            values.append((1 + 2*t)*(1-t)**2*a[k] + t*(1-t)**2*m0
                          + t*t*(3-2*t)*b[k] + t*t*(t-1)*m1)
        return values
    return table[-1][1:]


def bridge(first, second, closed=False, inner=False):
    for j in range(len(first) if closed else len(first) - 1):
        k = (j + 1) % len(first)
        if inner:
            mouth_faces.add(len(faces))
        faces.append((first[j], first[k], second[k], second[j]))


def cross_section(x_top, top, x_bottom, bottom, depth, notch=0, tail=False):
    ring = []
    for j in range(SIDES):
        a = 2 * math.pi * j / SIDES
        t = (1 - math.cos(a)) / 2
        x = x_bottom * (1 - t) + x_top * t + notch * math.sin(math.pi*t)**.8
        y = bottom * (1 - t) + top * t
        ring.append(vert(x, y, depth * math.sin(a)))
        if tail and x < 55:
            edge, = interpolate(TAIL_TEXTURE_EDGE, y)
            uvcoords[-1] = (max(x, edge) / WIDTH, 1 - y / HEIGHT)
    return ring


# 尾鳍沿完整截面接到尾柄，两侧没有单点粘接或平切缝。
tail_rings = []
for i in range(21):
    bottom_x, bottom, top_x, top, depth, notch = interpolate(TAIL, i / 20)
    tail_rings.append(cross_section(top_x, top, bottom_x, bottom, depth, notch, tail=True))
faces.append(tuple(tail_rings[0]))
for first, second in zip(tail_rings, tail_rings[1:]):
    bridge(first, second, closed=True)

# 横截面逐段变化，保留粗壮肩背与收细的尾柄。
ring = tail_rings[-1]
for i in range(1, RINGS):
    x = PROFILE[0][0] + (PROFILE[-1][0] - PROFILE[0][0]) * i / (RINGS - 1)
    top, bottom, depth = interpolate(PROFILE, x)
    next_ring = cross_section(x, top, x, bottom, depth)
    bridge(ring, next_ring, closed=True)
    ring = next_ring

# 上下喙共享头部轮廓和嘴角。口内另建面，侧视可看到真实开口。
quarter = SIDES // 4
inside_steps = 6
hinge = [ring[3*quarter]]
hinge.extend(vert(1655, 450, -64 + 128 * i / inside_steps) for i in range(1, inside_steps))
hinge.append(ring[quarter])


def jaw(base_arc, controls, upper):
    outer, inner = base_arc, hinge
    for tip_x, tip_y, lip_x, lip_y, width in controls[1:]:
        arc = []
        for j in range(len(base_arc)):
            angle = math.pi * (j / (len(base_arc) - 1) - .5)
            t = max(0, math.cos(angle))
            arc.append(vert(lip_x + (tip_x - lip_x) * t,
                            lip_y + (tip_y - lip_y) * t, width * math.sin(angle)))
        bridge(outer, arc)
        lining = [arc[0]]
        for i in range(1, inside_steps):
            across = 2 * i / inside_steps - 1
            recess = (1 - across**2) * min(8, (lip_x - 1655) * .22)
            lining.append(vert(lip_x - recess * .12, lip_y + (-recess if upper else recess), width * across))
        lining.append(arc[-1])
        bridge(inner, lining, inner=True)
        outer, inner = arc, lining
    faces.append(tuple(outer + inner[-2:0:-1]))


jaw(list(reversed(ring[quarter:3*quarter+1])), UPPER_BEAK, True)
jaw(ring[3*quarter:] + ring[:quarter+1], LOWER_BEAK, False)

def fin(base, outline, depth=0, steps=7):
    # 鳍根收为单点，其余轮廓沿两侧封边，避免重合顶点及零面积三角面。
    sides = []
    for side in (-1,1):
        root = vert(*base, depth + side * 1.3)
        rows = []
        for k in range(1, steps + 1):
            t = k / steps
            row = [vert(base[0] + (x - base[0]) * .965 * t,
                        base[1] + (y - base[1]) * .965 * t,
                        depth + side * (1.3 + 2.2 * math.sin(math.pi*t))) for x, y in outline]
            if rows:
                bridge(rows[-1], row)
            else:
                faces.extend((root, a, b) for a, b in zip(row, row[1:]))
            rows.append(row)
        sides.append([root] + [row[0] for row in rows] + rows[-1][1:-1]
                     + [row[-1] for row in reversed(rows)])
    bridge(*sides, closed=True)

fin((760,300),[(403,307),(440,239),(540,180),(680,126),(850,83),(1020,62),(1180,75),(1260,115),(1300,164)],steps=5)
fin((715,569),[(420,548),(475,636),(572,694),(677,746),(776,758),(865,708)],steps=5)
for side in (-1,1):
    fin((1288,497),[(978,387),(1050,376),(1150,411),(1240,469),(1313,501),(1250,571),(1132,615)],side*151,steps=5)
    fin((1215,653),[(1212,683),(1156,756),(1054,827),(1095,743)],side*47,steps=4)

mesh=bpy.data.meshes.new('ParrotfishSurface')
mesh.from_pydata(verts,[],faces); mesh.update()
fish=bpy.data.objects.new('Parrotfish',mesh); bpy.context.collection.objects.link(fish)
bpy.context.view_layer.objects.active=fish; fish.select_set(True)
uv=mesh.uv_layers.new(name='ReferenceProjection')
for poly in mesh.polygons:
    poly.use_smooth=True
    for li in poly.loop_indices:
        uv.data[li].uv = MOUTH_UV if poly.index in mouth_faces else uvcoords[mesh.loops[li].vertex_index]
mat=bpy.data.materials.new('Turquoise_Pink_Scales'); mat.use_nodes=True
bsdf = next(node for node in mat.node_tree.nodes if node.bl_idname == 'ShaderNodeBsdfPrincipled')
bsdf.inputs['Roughness'].default_value = .49
tex=mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load(str(OUT/'reference.png')); tex.image.pack()
mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color']); fish.data.materials.append(mat)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
tri=fish.modifiers.new('Export triangles','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=tri.name)
triangles=len(fish.data.polygons)
bpy.ops.export_scene.gltf(filepath=str(OUT/'parrotfish.glb'),export_format='GLB',use_selection=True,export_yup=True)
# 工作场景相机与灯光不会包含在 GLB 中。
scene=bpy.context.scene
scene.world.color=(.24,.24,.24)
bpy.ops.object.camera_add(location=(0,-3.4,0)); camera=bpy.context.object
camera.rotation_euler=(Vector((0,0,0))-camera.location).to_track_quat('-Z','Y').to_euler(); camera.data.type='ORTHO'; camera.data.ortho_scale=1.85; scene.camera=camera
for loc,power,size in [((1,-2,3),180,3),((-2,-1,1),95,2),((0,2,2),85,2)]:
    bpy.ops.object.light_add(type='AREA',location=loc); light=bpy.context.object; light.data.energy=power; light.data.shape='DISK'; light.data.size=size; light.rotation_euler=(-light.location).to_track_quat('-Z','Y').to_euler()
scene.render.engine='CYCLES'; scene.cycles.samples=24
scene.render.resolution_x=1400; scene.render.resolution_y=800; scene.render.resolution_percentage=100
scene.view_settings.view_transform='Standard'
scene.render.filepath=str(OUT/'preview.png')
bpy.ops.object.select_all(action='DESELECT'); fish.select_set(True); bpy.context.view_layer.objects.active=fish
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.region_3d.view_rotation=camera.rotation_euler.to_quaternion(); area.spaces.active.region_3d.view_distance=2.3; area.spaces.active.shading.type='MATERIAL'
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'parrotfish.blend'))
(OUT/'report.json').write_text(json.dumps({'triangles':triangles,'orientation':'head +X, glTF up +Y','material':'embedded reference color texture','method':'continuous body and tail mesh, modeled open beak with inner lips, reference projection','reference':'OpenAI imagegen generated reference'},indent=2)+'\n',encoding='utf-8')
bpy.ops.render.render(write_still=True)

# 额外渲染斜前视角，用来核对口腔深度和尾鳍连接。
target = Vector((.12, 0, 0))
camera.location = (1.7, -3.2, .46)
camera.rotation_euler = (target - camera.location).to_track_quat('-Z', 'Y').to_euler()
scene.render.filepath = str(OUT/'preview-three-quarter.png')
bpy.ops.render.render(write_still=True)

