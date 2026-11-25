import bpy
import math
import numpy as np
from collections import deque
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'models-src/fan-work'
PIXELS_PER_CELL = 4
FAN_HEIGHT = 2.2
MASK_THRESHOLD = .20
ORTHOGRAPHIC_WIDTH = 3.56


def branch_mask(image):
    width, height = image.size
    pixels = np.empty(width * height * 4, dtype=np.float32)
    image.pixels.foreach_get(pixels)
    rgba = pixels.reshape(height, width, 4)
    cell = PIXELS_PER_CELL
    red = rgba[:, :, 0] - (rgba[:, :, 1] + rgba[:, :, 2]) * .5
    red = red.reshape(height//cell, cell, width//cell, cell).mean(axis=(1, 3))
    mask = np.pad(red > MASK_THRESHOLD, 2)
    # 补齐仅在角点接触的对角格，避免枝条交接处产生非流形顶点。
    while True:
        a, b, c, d = mask[:-1, :-1], mask[:-1, 1:], mask[1:, :-1], mask[1:, 1:]
        diagonals = (a == d) & (b == c) & (a != b)
        if not diagonals.any():
            break
        for y, x in np.argwhere(diagonals):
            mask[y, x + 1 if mask[y, x] else x] = True

    # 从粗壮的树基向上保留连通枝条，清除边缘孤立像素。
    seen = np.zeros_like(mask)
    seed = next((y, mask.shape[1]//2 - 8) for y in range(mask.shape[0]) if mask[y, mask.shape[1]//2 - 8])
    seen[seed] = True
    queue = deque([seed])
    while queue:
        y, x = queue.popleft()
        for pos in [(y-1,x), (y+1,x), (y,x-1), (y,x+1)]:
            if mask[pos] and not seen[pos]:
                seen[pos] = True
                queue.append(pos)
    assert np.count_nonzero(seen) > .96 * np.count_nonzero(mask), '主干与其他枝条未连通'
    # 消除阴影引发的针孔；比两个枝条粗度小得多的孔才会填平。
    checked = seen.copy()
    for point in map(tuple, np.argwhere(~checked)):
        if checked[point]:
            continue
        checked[point] = True
        region = [point]
        for y, x in region:
            for ny, nx in [(y-1,x), (y+1,x), (y,x-1), (y,x+1)]:
                if 0 <= ny < seen.shape[0] and 0 <= nx < seen.shape[1] and not checked[ny, nx]:
                    checked[ny, nx] = True
                    region.append((ny, nx))
        if len(region) <= 12:
            for pixel in region:
                seen[pixel] = True
    return seen


def thickness_map(interior):
    # 栅格近似欧氏距离。枝心更厚，直径随参考图中枝条宽度而变化。
    d = np.where(interior, 1e4, 0.)
    height, width = d.shape
    diagonal = math.sqrt(2)
    for y in range(1, height - 1):
        for x in range(1, width - 1):
            if interior[y, x]:
                d[y, x] = min(d[y, x], d[y-1, x]+1, d[y, x-1]+1,
                              d[y-1, x-1]+diagonal, d[y-1, x+1]+diagonal)
    for y in range(height - 2, 0, -1):
        for x in range(width - 2, 0, -1):
            if interior[y, x]:
                d[y, x] = min(d[y, x], d[y+1, x]+1, d[y, x+1]+1,
                              d[y+1, x-1]+diagonal, d[y+1, x+1]+diagonal)
    return d


def make_fan(mask):
    height, width = mask.shape
    use_count = np.zeros((height + 1, width + 1), dtype=np.uint8)
    for dy in (0, 1):
        for dx in (0, 1):
            use_count[dy:height+dy, dx:width+dx] += mask
    d = thickness_map(use_count == 4)
    front = np.full(use_count.shape, -1, dtype=int)
    back = np.full_like(front, -1)
    scale = FAN_HEIGHT / (height - 4)
    base_z = np.nonzero(mask)[0].min()
    vertices, faces = [], []
    for y, x in np.argwhere(use_count):
        across = (x - width/2) * scale
        z = (y - base_z) * scale
        # 小幅前后起伏使轮廓保持扁平，同时避免像切割出来的平板。
        bend = .013 * math.sin(5*across + z*2) + .009 * math.sin(z*6 - across*4)
        depth = scale * (.36 + .86 * d[y, x]**.83)
        front[y, x] = len(vertices)
        vertices.append((across, bend - depth, z))
        back[y, x] = len(vertices)
        vertices.append((across, bend + depth, z))
    rim = {}
    for y, x in np.argwhere(mask):
        coords = [(y,x), (y,x+1), (y+1,x+1), (y+1,x)]
        faces.append(tuple(front[c] for c in coords))
        faces.append(tuple(back[c] for c in reversed(coords)))
        neighbors = [(y-1,x), (y,x+1), (y+1,x), (y,x-1)]
        for i, neighbor in enumerate(neighbors):
            if not mask[neighbor]:
                a, b = coords[i], coords[(i + 1) % 4]
                faces.append((front[b], front[a], back[a], back[b]))
                rim.setdefault(a, []).append(b)
                rim.setdefault(b, []).append(a)
    # 轻微平滑每个网眼的边界，去掉像素台阶，保留原图轮廓。
    points = np.array(vertices)
    for indices in (front, back):
        ids = [indices[p] for p in rim]
        adjacent = np.array([[indices[q] for q in rim[p]] for p in rim])
        for _ in range(5):
            points[ids] = .58 * points[ids] + .42 * points[adjacent].mean(axis=1)
    mesh = bpy.data.meshes.new('Closed sea fan branches')
    mesh.from_pydata(points.tolist(), [], faces)
    mesh.update()
    mesh.polygons.foreach_set('use_smooth', np.ones(len(faces), dtype=bool))
    model = bpy.data.objects.new('Sea fan coral', mesh)
    bpy.context.collection.objects.link(model)
    soften = model.modifiers.new('Round branches and junctions', 'SUBSURF')
    soften.levels = 1
    soften.render_levels = 1
    return model


def coral_material():
    material = bpy.data.materials.new('Deep crimson coral')
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
    shader.inputs['Roughness'].default_value = .64
    shader.inputs['Specular IOR Level'].default_value = .24
    texcoords = nodes.new('ShaderNodeTexCoord')
    texcoords.location = (-820, 30)
    color_noise = nodes.new('ShaderNodeTexNoise')
    color_noise.location = (-610, 180)
    color_noise.inputs['Scale'].default_value = 12
    color_noise.inputs['Detail'].default_value = 4
    links.new(texcoords.outputs['Object'], color_noise.inputs['Vector'])
    ramp = nodes.new('ShaderNodeValToRGB')
    ramp.location = (-380, 215)
    ramp.color_ramp.elements[0].position = .20
    ramp.color_ramp.elements[0].color = (.068, .0018, .0023, 1)
    ramp.color_ramp.elements[1].position = .8
    ramp.color_ramp.elements[1].color = (.32, .006, .004, 1)
    ramp.color_ramp.elements.new(.5).color = (.177, .0026, .0031, 1)
    links.new(color_noise.outputs['Fac'], ramp.inputs['Fac'])
    links.new(ramp.outputs['Color'], shader.inputs['Base Color'])
    fine = nodes.new('ShaderNodeTexNoise')
    fine.location = (-610, -105)
    fine.inputs['Scale'].default_value = 115
    fine.inputs['Detail'].default_value = 2
    links.new(texcoords.outputs['Object'], fine.inputs['Vector'])
    bump = nodes.new('ShaderNodeBump')
    bump.location = (-125, -105)
    bump.inputs['Strength'].default_value = .46
    bump.inputs['Distance'].default_value = .005
    links.new(fine.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    shader.location = (120, 180)
    return material


def aim(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
reference = bpy.data.images.load(str(OUT / 'reference.png'))
fan = make_fan(branch_mask(reference))
bpy.data.images.remove(reference)
fan.data.materials.append(coral_material())
target = Vector((0, 0, 1.11))
for name, pos, energy, size in [
    ('Key', (-2.9, -2.7, 4.0), 380, 2.3),
    ('Fill', (2.8, -2.1, 1.20), 95, 2.7),
    ('Rim', (1.2, 2.0, 3.7), 190, 2.5),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.name = name
    light.data.energy = energy
    light.data.size = size
    aim(light, target)
bpy.ops.object.camera_add(location=(0, -5.0, target.z))
camera = bpy.context.object
aim(camera, target)
camera.data.type = 'ORTHO'
camera.data.ortho_scale = ORTHOGRAPHIC_WIDTH
scene = bpy.context.scene
scene.camera = camera
scene.render.engine = 'CYCLES'
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 1260
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
background = next(n for n in scene.world.node_tree.nodes if n.bl_idname == 'ShaderNodeBackground')
background.inputs['Color'].default_value = (.44, .44, .44, 1)
background.inputs['Strength'].default_value = .55

bpy.ops.object.select_all(action='DESELECT')
fan.select_set(True)
bpy.context.view_layer.objects.active = fan
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.type = 'MATERIAL'
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.region_3d.view_distance = 4.3
            space.region_3d.view_location = target
bpy.context.preferences.filepaths.save_version = 0
scene.render.filepath = '//preview-front.png'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'sea-fan.blend'))
bpy.ops.render.render(write_still=True)
camera.location = (2.9, -5.0, 1.9)
aim(camera, target)
scene.render.filepath = '//preview-angle.png'
bpy.ops.render.render(write_still=True)
