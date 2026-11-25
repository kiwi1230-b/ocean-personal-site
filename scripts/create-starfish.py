import bpy
import math
import numpy as np
from pathlib import Path
from mathutils import Matrix, Vector

# 用正俯视参考提取五条腕足的轮廓。厚度与材质按海星结构另行制作。
OUT = Path(__file__).resolve().parents[1] / 'models-src/starfish-work'
CENTER = np.array([650, 628])
PIXEL_SCALE = .75 / 1170
SIDES, TOP_RINGS, BASE_RINGS = 384, 100, 38
SEED = 18
ARMS = [
    [(656,503),(656,410),(656,335),(654,279),(651,226),(649,167),(649,119),(650,82),(647,52)],
    [(751,577),(813,561),(875,542),(932,519),(992,495),(1051,476),(1102,456),(1145,442),(1181,435),(1202,431)],
    [(721,695),(767,750),(819,809),(870,867),(912,917),(944,962),(974,996),(998,1030),(1020,1061),(1035,1084)],
    [(593,694),(541,758),(485,821),(429,878),(387,925),(347,964),(318,999),(295,1028),(271,1053),(250,1071)],
    [(561,577),(498,565),(438,547),(379,521),(318,498),(260,479),(211,459),(170,447),(133,437),(110,432)],
]


def get_outline():
    image = bpy.data.images.load(str(OUT / 'reference.png'))
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgb = pixels.reshape(height, width, 4)[::-1, :, :3]
    mask = rgb[:, :, 0] - rgb[:, :, 2] > .19
    angles = np.arange(SIDES) * math.tau / SIDES
    directions = np.column_stack((np.cos(angles), np.sin(angles)))
    along_ray = np.arange(710)
    sample = np.rint(CENTER + directions[:, None] * along_ray[None, :, None]).astype(int)
    x, y = sample[..., 0], sample[..., 1]
    inside = (x >= 0) & (x < width) & (y >= 0) & (y < height)
    inside &= mask[y.clip(0, height - 1), x.clip(0, width - 1)]
    radii = np.max(np.where(inside, along_ray, 0), axis=1)
    assert radii.min() > 240 and radii.max() < 690, '参考图轮廓与建模坐标不符'
    weights = [1, 2, 3, 2, 1]
    radii = sum(w * np.roll(radii, k - 2) for k, w in enumerate(weights)) / sum(weights)
    bpy.data.images.remove(image)
    return radii[:, None] * directions


def distance_to_outline(points, outline):
    # 按批次求到边缘的距离，圆鼓的腕足自然向腕尖收薄。
    out = []
    segments = np.roll(outline, -1, axis=0) - outline
    length_squared = np.sum(segments**2, axis=1)
    for batch in np.array_split(points, math.ceil(len(points) / 1024)):
        delta = batch[:, None, :] - outline[None, :, :]
        fraction = np.clip(np.sum(delta * segments, axis=-1) / length_squared, 0, 1)
        delta -= fraction[..., None] * segments
        out.append(np.sqrt(np.min(np.sum(delta**2, axis=-1), axis=1)))
    return np.concatenate(out)


def tubercles(points):
    rng = np.random.default_rng(SEED)
    height = np.zeros(len(points))
    tint = np.zeros(len(points))
    centers = []
    for arm in ARMS:
        for i, (x, y) in enumerate(arm):
            centers.append((x, y, np.interp(i / (len(arm) - 1), [0, .68, 1], [24, 18, 10]), .009 - .005 * i / len(arm)))
    # 在中心盘与主斑点之间补少量不同大小的真实凸点。
    for _ in range(150):
        arm = ARMS[rng.integers(len(ARMS))]
        anchor = np.array(arm[rng.integers(0, len(arm) - 1)])
        x, y = anchor + rng.normal(0, 44, size=2)
        if min(math.hypot(x-cx, y-cy) - size for cx, cy, size, _ in centers) > 7:
            centers.append((x, y, rng.uniform(6, 11), rng.uniform(.0017, .0032)))
    for x, y, radius, rise in centers:
        delta = points - (np.array([x, y]) - CENTER)
        normalized = np.maximum(0, 1 - np.sum(delta**2, axis=1) / radius**2)
        height += rise * normalized**1.25
        tint = np.maximum(tint, normalized)
    return height, tint


def make_geometry():
    outline = get_outline()
    top = np.sin(np.linspace(0, math.pi/2, TOP_RINGS + 1)[1:])
    bottom = np.sin(np.linspace(0, math.pi/2, BASE_RINGS + 1)[1:-1])[::-1]
    points = (np.r_[top, bottom][:, None, None] * outline[None, :, :]).reshape(-1, 2)
    distances = distance_to_outline(points, outline) * PIXEL_SCALE
    distances[(TOP_RINGS-1)*SIDES:TOP_RINGS*SIDES] = 0
    top_count = TOP_RINGS * SIDES
    edge_fade = np.minimum(1, distances[:top_count] / .018)
    height, tint = tubercles(points[:top_count])
    upper = .077 * (-np.expm1(-distances[:top_count] / .069))**.52
    upper += height * edge_fade
    lower = -.032 * (-np.expm1(-distances[top_count:] / .064))**.53
    xy = points * (PIXEL_SCALE, -PIXEL_SCALE)
    vertices = np.column_stack((xy, np.r_[upper, lower])).tolist()
    vertices.extend([(0, 0, .074), (0, 0, -.031)])
    face_bands = len(top) + len(bottom) - 1
    faces = []
    for i in range(face_bands):
        for j in range(SIDES):
            a = i*SIDES + j
            b = i*SIDES + (j+1) % SIDES
            faces.append((a, a+SIDES, b+SIDES, b))
    last = face_bands * SIDES
    faces.extend((len(vertices)-2, j, (j+1) % SIDES) for j in range(SIDES))
    faces.extend((len(vertices)-1, last + (j+1) % SIDES, last+j) for j in range(SIDES))
    mesh = bpy.data.meshes.new('Five-arm continuous surface')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    for name, data in [
        ('Tubercle', np.r_[tint * edge_fade, np.zeros(len(lower) + 2)]),
        ('Dorsal', np.r_[.58 + .42*edge_fade, .58*np.exp(lower / .009), 1, 0]),
    ]:
        attr = mesh.attributes.new(name, 'FLOAT', 'POINT')
        attr.data.foreach_set('value', data.astype(np.float32))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    model = bpy.data.objects.new('Starfish', mesh)
    bpy.context.collection.objects.link(model)
    bpy.context.view_layer.objects.active = model
    model.select_set(True)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    return model


def make_material():
    material = bpy.data.materials.new('Vermilion skin and orange tubercles')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
    shader.inputs['Roughness'].default_value = .62
    shader.inputs['Specular IOR Level'].default_value = .20
    shader.inputs['Subsurface Weight'].default_value = .018
    shader.inputs['Subsurface Scale'].default_value = .012
    coords = nodes.new('ShaderNodeTexCoord')
    coords.location = (-1040, 100)
    clouds = nodes.new('ShaderNodeTexNoise')
    clouds.label = '橙红色斑驳'
    clouds.location = (-840, 210)
    clouds.inputs['Scale'].default_value = 31
    clouds.inputs['Detail'].default_value = 3.3
    links.new(coords.outputs['Object'], clouds.inputs['Vector'])
    palette = nodes.new('ShaderNodeValToRGB')
    palette.location = (-605, 285)
    palette.color_ramp.elements[0].position = .22
    palette.color_ramp.elements[0].color = (.26, .012, .003, 1)
    palette.color_ramp.elements[1].position = .77
    palette.color_ramp.elements[1].color = (.74, .123, .009, 1)
    palette.color_ramp.elements.new(.49).color = (.52, .044, .004, 1)
    links.new(clouds.outputs['Fac'], palette.inputs['Fac'])
    pores = nodes.new('ShaderNodeTexVoronoi')
    pores.label = '密集小圆颗粒'
    pores.location = (-840, -65)
    pores.inputs['Scale'].default_value = 245
    links.new(coords.outputs['Object'], pores.inputs['Vector'])
    bead_height = nodes.new('ShaderNodeValToRGB')
    bead_height.location = (-618, -55)
    bead_height.color_ramp.interpolation = 'EASE'
    bead_height.color_ramp.elements[0].position = .11
    bead_height.color_ramp.elements[0].color = (1, 1, 1, 1)
    bead_height.color_ramp.elements[1].position = .49
    bead_height.color_ramp.elements[1].color = (0, 0, 0, 1)
    links.new(pores.outputs['Distance'], bead_height.inputs['Fac'])
    bump = nodes.new('ShaderNodeBump')
    bump.location = (-100, -175)
    bump.inputs['Strength'].default_value = .58
    bump.inputs['Distance'].default_value = .0013
    links.new(bead_height.outputs['Color'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], shader.inputs['Normal'])

    dorsal = nodes.new('ShaderNodeAttribute')
    dorsal.attribute_name = 'Dorsal'
    dorsal.location = (-618, 530)
    tubercle = nodes.new('ShaderNodeAttribute')
    tubercle.attribute_name = 'Tubercle'
    tubercle.location = (-360, 540)
    base = nodes.new('ShaderNodeMixRGB')
    base.location = (-352, 240)
    base.inputs[1].default_value = (.43, .172, .069, 1)
    links.new(dorsal.outputs['Fac'], base.inputs[0])
    links.new(palette.outputs['Color'], base.inputs[2])
    grains = nodes.new('ShaderNodeMixRGB')
    grains.location = (-153, 240)
    grains.inputs[2].default_value = (.64, .098, .008, 1)
    links.new(bead_height.outputs['Color'], grains.inputs[0])
    links.new(base.outputs[0], grains.inputs[1])
    spots = nodes.new('ShaderNodeMixRGB')
    spots.location = (54, 240)
    spots.inputs[2].default_value = (.77, .124, .013, 1)
    links.new(tubercle.outputs['Fac'], spots.inputs[0])
    links.new(grains.outputs[0], spots.inputs[1])
    links.new(spots.outputs[0], shader.inputs['Base Color'])
    shader.location = (275, 240)
    next(n for n in nodes if n.bl_idname == 'ShaderNodeOutputMaterial').location = (586, 240)
    return material


def lights():
    for name, loc, power, size in [
        ('Key', (-.68, .28, .62), 37, .53),
        ('Fill', (.58, -.36, .66), 9, .83),
        ('Rim', (.33, .62, .45), 8, .55),
    ]:
        bpy.ops.object.light_add(type='AREA', location=loc)
        light = bpy.context.object
        light.name = name
        light.data.energy = power
        light.data.size = size
        light.rotation_euler = (-light.location).to_track_quat('-Z', 'Y').to_euler()


def camera_position(camera, position):
    camera.location = position
    backward = camera.location.normalized()
    right = Vector((0, 1, 0)).cross(backward).normalized()
    up = backward.cross(right)
    camera.rotation_euler = Matrix((right, up, backward)).transposed().to_euler()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
starfish = make_geometry()
starfish.data.materials.append(make_material())
lights()
bpy.ops.object.camera_add()
camera = bpy.context.object
camera.data.type = 'ORTHO'
camera.data.ortho_scale = .92
scene = bpy.context.scene
scene.camera = camera
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 1050
scene.render.resolution_y = 1050
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
scene.view_settings.exposure = -.52
scene.world.use_nodes = True
background = next(n for n in scene.world.node_tree.nodes if n.bl_idname == 'ShaderNodeBackground')
background.inputs['Color'].default_value = (.26, .26, .26, 1)
background.inputs['Strength'].default_value = .32
camera.location = (0, 0, 1.5)
camera.rotation_euler = (0, 0, 0)
bpy.ops.object.select_all(action='DESELECT')
starfish.select_set(True)
bpy.context.view_layer.objects.active = starfish
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.type = 'MATERIAL'
            space.region_3d.view_rotation = Vector((-.33, .65, -1)).to_track_quat('-Z', 'Y')
            space.region_3d.view_distance = 1.28
            space.region_3d.view_location = (0, 0, .02)
bpy.context.preferences.filepaths.save_version = 0
scene.render.filepath = '//preview-top.png'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'starfish.blend'))
bpy.ops.render.render(write_still=True)
camera_position(camera, (.19, -.75, .83))
scene.render.filepath = '//preview-angle.png'
bpy.ops.render.render(write_still=True)
