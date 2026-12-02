import bpy
import math
import importlib.util
import numpy as np
from pathlib import Path
from mathutils import Vector
from mathutils.kdtree import KDTree

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'models-src/table-work'
DETAIL_SUBDIVISIONS = 3
CUP_COUNT = 13500
TEXTURE_SIZE = 4096
SEED = 52

# 复用项目烘焙工具，输出另存为 v2，便于比较。
spec = importlib.util.spec_from_file_location('baking', ROOT / 'scripts/export-procedural-glb.py')
baking = importlib.util.module_from_spec(spec)
spec.loader.exec_module(baking)
baking.TEXTURE_SIZE = TEXTURE_SIZE
baking.BAKE_MARGIN = 10
bpy.ops.wm.open_mainfile(filepath=str(OUT / 'table-coral.blend'))
low = bpy.data.objects['Table coral']
low.name = 'Table coral low - baked'
scene = bpy.context.scene

# 圆盘上下表面各占一个完整 UV 圆，短柄独占底部条带。
uv = low.data.uv_layers.new(name='Surface atlas')
for polygon in low.data.polygons:
    center = polygon.center
    stem = center.z < .276 and math.hypot(center.x, center.y) < .31
    angles = [math.atan2(low.data.vertices[low.data.loops[i].vertex_index].co.y,
                         low.data.vertices[low.data.loops[i].vertex_index].co.x) for i in polygon.loop_indices]
    seam = max(angles) - min(angles) > math.pi
    for i, angle in zip(polygon.loop_indices, angles):
        x, y, z = low.data.vertices[low.data.loops[i].vertex_index].co
        if stem:
            if seam and angle < 0:
                angle += math.tau
            coords = (.02 + .94 * ((angle + math.pi) / math.tau), .015 + .35 * z / .29)
        else:
            top = polygon.normal.z > .05
            coords = ((.25 if top else .75) + x*.224, .73 + y*.224)
        uv.data[i].uv = coords

# 高模细分后雕出每个小杯的凹心和凸起杯缘。
high = low.copy()
high.data = low.data.copy()
high.name = 'Table coral high - sculpt source'
bpy.context.collection.objects.link(high)
bpy.context.view_layer.objects.active = high
subdivision = high.modifiers.new('Micro cups sculpt resolution', 'SUBSURF')
subdivision.subdivision_type = 'SIMPLE'
subdivision.levels = DETAIL_SUBDIVISIONS
bpy.ops.object.modifier_apply(modifier=subdivision.name)
high.select_set(True)
low.select_set(False)
high.data.remesh_voxel_size = .0038
bpy.ops.object.voxel_remesh()
base = low.data
triangles = np.array([[tuple(base.vertices[i].co) for i in p.vertices] for p in base.polygons])
area = np.linalg.norm(np.cross(triangles[:,1]-triangles[:,0], triangles[:,2]-triangles[:,0]), axis=1)
rng = np.random.default_rng(SEED)
chosen = triangles[rng.choice(len(triangles), CUP_COUNT, p=area/area.sum())]
u = np.sqrt(rng.random((CUP_COUNT, 1)))
v = rng.random((CUP_COUNT, 1))
centers = chosen[:,0]*(1-u) + chosen[:,1]*u*(1-v) + chosen[:,2]*u*v
tree = KDTree(CUP_COUNT)
for i, center in enumerate(centers):
    tree.insert(center, i)
tree.balance()
radii = rng.uniform(.006, .012, CUP_COUNT)
shade = []
positions = np.empty(len(high.data.vertices)*3, dtype=np.float32)
normals = np.empty_like(positions)
high.data.vertices.foreach_get('co', positions)
high.data.vertices.foreach_get('normal', normals)
positions = positions.reshape(-1,3)
normals = normals.reshape(-1,3)
for vertex_index, position in enumerate(positions):
    _, index, distance = tree.find(position)
    t = distance / radii[index]
    rim = math.exp(-((t-.72)/.18)**2)
    pit = math.exp(-(t/.34)**2)
    displacement = .0036*rim - .0047*pit
    # 底面保持平整，盘缘也保留轻微珊瑚杯凸起。
    displacement *= min(1, max(0, position[2]/.025))
    positions[vertex_index] += normals[vertex_index] * displacement
    shade.append(.62 + .32*rim - .40*pit)
high.data.vertices.foreach_set('co', positions.ravel())
high.data.update()
attribute = high.data.attributes.new('Cup pigment', 'FLOAT', 'POINT')
attribute.data.foreach_set('value', shade)
material = low.data.materials[0].copy()
high.data.materials.clear()
high.data.materials.append(material)
nodes, links = material.node_tree.nodes, material.node_tree.links
shader = next(n for n in nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
for link in list(shader.inputs['Normal'].links):
    links.remove(link)
pigment = nodes.new('ShaderNodeAttribute')
pigment.attribute_name = 'Cup pigment'
ramp = nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].position = .12
ramp.color_ramp.elements[0].color = (.10,.13,.025,1)
ramp.color_ramp.elements[1].position = .96
ramp.color_ramp.elements[1].color = (.57,.62,.27,1)
ramp.color_ramp.elements.new(.60).color = (.31,.38,.10,1)
links.new(pigment.outputs['Fac'], ramp.inputs['Fac'])
links.new(ramp.outputs['Color'], shader.inputs['Base Color'])

# 高模颜色与切线法线投射到低模的独立材质。
low_material = bpy.data.materials.new('Baked coral PBR')
low_material.use_nodes = True
low.data.materials.clear()
low.data.materials.append(low_material)
low_nodes = low_material.node_tree.nodes
low_links = low_material.node_tree.links
low_shader = next(n for n in low_nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
low_shader.inputs['Roughness'].default_value = .73
low_shader.inputs['Specular IOR Level'].default_value = .20
bpy.ops.object.select_all(action='DESELECT')
high.select_set(True)
low.select_set(True)
bpy.context.view_layer.objects.active = low
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.render.bake.use_selected_to_active = True
scene.render.bake.cage_extrusion = .027
scene.render.bake.max_ray_distance = .055
output = next(n for n in nodes if n.bl_idname == 'ShaderNodeOutputMaterial')
emission = nodes.new('ShaderNodeEmission')
links.new(ramp.outputs['Color'], emission.inputs['Color'])
links.new(emission.outputs[0], output.inputs['Surface'])
color_map = baking.bake_map(scene, low_nodes, 'Table coral color 4K', 'EMIT', 'sRGB')
nodes.remove(emission)
links.new(shader.outputs[0], output.inputs['Surface'])
normal_map = baking.bake_map(scene, low_nodes, 'Table coral normal 4K', 'NORMAL', 'Non-Color')
normal = low_nodes.new('ShaderNodeNormalMap')
low_links.new(color_map.outputs['Color'], low_shader.inputs['Base Color'])
low_links.new(normal_map.outputs['Color'], normal.inputs['Color'])
low_links.new(normal.outputs['Normal'], low_shader.inputs['Normal'])
scene.render.bake.use_selected_to_active = False
high.select_set(False)
high.hide_render = True
high.hide_set(True)
low['triangle_count'] = len(low.data.polygons)
low['baking_source_triangles'] = len(high.data.polygons)
assert len(low.data.polygons) <= 10000
bpy.ops.export_scene.gltf(filepath=str(OUT/'table-coral-v2.glb'), export_format='GLB', use_selection=True, export_tangents=True)

# 为盘底补柔和反光，便于对照参考图的短柄与杯状细节。
bpy.ops.object.light_add(type='AREA', location=(0,-2,.15))
fill = bpy.context.object
fill.data.energy = 36
fill.data.size = 2
fill.rotation_euler = (Vector((0,0,.24))-fill.location).to_track_quat('-Z','Y').to_euler()
camera = scene.camera
camera.location = (1.4,-3.6,1.05)
camera.rotation_euler = (Vector((0,0,.24))-camera.location).to_track_quat('-Z','Y').to_euler()
scene.render.resolution_x = 1200
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.cycles.samples = 48
scene.view_settings.exposure = -.70
bpy.ops.object.select_all(action='DESELECT')
low.select_set(True)
bpy.context.view_layer.objects.active = low
bpy.context.preferences.filepaths.save_version = 0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'table-coral-v2.blend'))
scene.render.filepath = str(OUT/'preview-v2.png')
bpy.ops.render.render(write_still=True)
print('BAKED', len(low.data.polygons), 'from', len(high.data.polygons), flush=True)
