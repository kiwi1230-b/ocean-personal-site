import bpy
import bmesh
import math
import random
import numpy as np
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'models-src/branchB-work'
TARGET_TRIS = 19800
VOXEL_SIZE = .0065
SEED = 814
CENTER = Vector((0, 0, .77))
TRUNKS, BRANCHES, INNER_BRANCHES = 15, 70, 19
RING_SIDES = 12
UP = Vector((0, 0, 1))


def sphere_directions(count, low, high, phase=0):
    golden_angle = math.pi * (3 - math.sqrt(5))
    for i in range(count):
        z = low + (high - low) * (i + .5) / count
        r = math.sqrt(1 - z*z)
        a = phase + i * golden_angle
        yield Vector((r * math.cos(a), r * math.sin(a), z))


def axes(direction):
    across = direction.cross(UP if abs(direction.z) < .9 else Vector((1, 0, 0))).normalized()
    return across, direction.cross(across).normalized()


def crown_point(direction, distance):
    # 参考图的外轮廓接近球形，横向略宽，下端收拢到共同基部。
    return CENTER + Vector((direction.x * 1.08, direction.y * 1.02, direction.z * .99)) * distance


class CoralBranches:
    def __init__(self):
        self.rng = random.Random(SEED)
        self.vertices = []
        self.faces = []
        self.tips = []

    def wobble(self, direction, amount):
        across, up = axes(direction)
        return (direction + self.rng.uniform(-amount, amount) * across
                + self.rng.uniform(-amount, amount) * up).normalized()

    def tube(self, start, control, end, start_radius, end_radius, terminal=False):
        segments = max(5, math.ceil((end - start).length / .036))
        phase = self.rng.uniform(0, math.tau)
        rings = []
        for i in range(segments + 1):
            t = i / segments
            point = (1-t)**2 * start + 2*(1-t)*t * control + t*t * end
            direction = ((1-t)*(control-start) + t*(end-control)).normalized()
            radius = start_radius * (1-t) + end_radius * t
            radius *= 1 + .042*math.sin(phase + t*10) - .026*math.sin(t*17)
            rings.append(self.ring(point, direction, radius, phase))

        if terminal:
            for rise, width in [(.42, .92), (.69, .74), (.77, .51), (.60, .32), (.42, .21)]:
                rings.append(self.ring(end + direction*(rise*end_radius), direction, end_radius*width, phase))
            self.tips.append(end + direction * (.55 * end_radius))

        self.faces.append(tuple(reversed(rings[0])))
        for first, second in zip(rings, rings[1:]):
            for j in range(RING_SIDES):
                k = (j+1) % RING_SIDES
                self.faces.append((first[j], first[k], second[k], second[j]))
        self.faces.append(tuple(rings[-1]))

    def ring(self, point, direction, radius, phase):
        across, up = axes(direction)
        result = []
        for j in range(RING_SIDES):
            a = math.tau * j / RING_SIDES
            r = radius * (1 + .065*math.sin(3*a + phase) + .027*math.cos(5*a - phase))
            result.append(len(self.vertices))
            self.vertices.append(tuple(point + r*(math.cos(a)*across + math.sin(a)*up)))
        return result

    def make_scaffold(self):
        # 先搭内部主干，再从分叉节点向外长短枝，端点不从球心直接放射。
        self.tube(Vector((0, 0, .035)), Vector((.015, .01, .17)),
                  Vector((.018, .007, .37)), .145, .129)
        trunks = []
        for direction in sphere_directions(TRUNKS, -.77, .99, .36):
            root = Vector((direction.x*.068, direction.y*.068, .18))
            end = crown_point(direction, self.rng.uniform(.34, .44))
            elbow = Vector((end.x*.47, end.y*.47, .20 + end.z*.41))
            self.tube(root, elbow, end, self.rng.uniform(.082, .11), self.rng.uniform(.057, .074))
            trunks.append((direction, end, elbow))

        for count, low, high, inner in [(BRANCHES, -.94, .99, False), (INNER_BRANCHES, -.83, .94, True)]:
            for direction in sphere_directions(count, low, high, 1.07 if inner else .18):
                direction = self.wobble(direction, .095)
                _, trunk_end, trunk_elbow = max(trunks, key=lambda trunk: direction.dot(trunk[0]))
                root = trunk_end.lerp(trunk_elbow, self.rng.uniform(.1, .37))
                reach = self.rng.uniform(.34, .44) if inner else self.rng.uniform(.555, .65)
                node = crown_point(direction, reach)
                across, up = axes(direction)
                elbow = root.lerp(node, .53) + .032 * self.rng.uniform(-1, 1) * across
                radius = self.rng.uniform(.037, .053) if inner else self.rng.uniform(.039, .055)
                self.tube(root, elbow, node, radius*1.27, radius)

                forks = self.rng.choices([2, 3, 4], [44, 49, 7])[0]
                rotation = self.rng.uniform(0, math.tau)
                start = node.lerp(elbow, .12)
                for i in range(forks):
                    a = rotation + math.tau*i/forks + self.rng.uniform(-.20, .20)
                    sweep = math.cos(a)*across + math.sin(a)*up
                    spread = self.rng.uniform(.50, .93)
                    axis = (direction + spread*sweep + .12*UP).normalized()
                    length = self.rng.uniform(.108, .176) * (.84 if inner else 1)
                    end = start + length*axis
                    end.z = max(.085, end.z)
                    tip_radius = self.rng.uniform(.026, .039) * (.91 if inner else 1)
                    if i and any((tip - end).length < tip_radius*1.6 for tip in self.tips):
                        continue
                    control = start + length*(.38*direction + .20*sweep)
                    self.tube(start, control, end, radius*.77, tip_radius, terminal=True)


def apply_modifier(obj, modifier):
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier=modifier.name)


def remove_fragments(mesh):
    # 体素融合和减面可能在枝尖留下少量游离面，只保留相连的整株珊瑚。
    surface = bmesh.new()
    surface.from_mesh(mesh)
    remaining = set(surface.verts)
    groups = []
    while remaining:
        group = [remaining.pop()]
        for vertex in group:
            for edge in vertex.link_edges:
                neighbor = edge.other_vert(vertex)
                if neighbor in remaining:
                    remaining.remove(neighbor)
                    group.append(neighbor)
        groups.append(group)
    groups.sort(key=len, reverse=True)
    if len(groups) > 1:
        bmesh.ops.delete(surface, geom=[v for group in groups[1:] for v in group], context='VERTS')
        surface.to_mesh(mesh)
    surface.free()


def make_coral():
    tree = CoralBranches()
    tree.make_scaffold()
    mesh = bpy.data.meshes.new('Coral branching scaffold')
    mesh.from_pydata(tree.vertices, [], tree.faces)
    mesh.update()
    coral = bpy.data.objects.new('Orange bush coral', mesh)
    bpy.context.collection.objects.link(coral)
    coral.select_set(True)
    bpy.context.view_layer.objects.active = coral
    # 体素融合所有相交枝条，平滑接头，再在最终密度上进行减面。
    coral.data.remesh_voxel_size = VOXEL_SIZE
    bpy.ops.object.voxel_remesh()
    smooth = coral.modifiers.new('Soften branch junctions', 'SMOOTH')
    smooth.factor = .61
    smooth.iterations = 4
    apply_modifier(coral, smooth)
    apply_modifier(coral, coral.modifiers.new('Triangulation', 'TRIANGULATE'))
    model_tris = len(coral.data.polygons)
    if model_tris > TARGET_TRIS:
        simplify = coral.modifiers.new('Retain under 20k triangles', 'DECIMATE')
        simplify.ratio = TARGET_TRIS / model_tris
        apply_modifier(coral, simplify)
    mesh = coral.data
    remove_fragments(mesh)
    assert len(mesh.polygons) <= 20000 and all(len(p.vertices) == 3 for p in mesh.polygons)
    # 末梢色值使用顶点属性，旋转模型时颜色不会跟着光源或世界坐标漂移。
    positions = np.empty(len(mesh.vertices)*3, dtype=np.float32)
    mesh.vertices.foreach_get('co', positions)
    positions = positions.reshape(-1, 3)
    tips = np.array([tuple(tip) for tip in tree.tips], dtype=np.float32)
    near_tips = []
    for batch in np.array_split(positions, 12):
        nearest = np.sum((batch[:, None, :] - tips)**2, axis=-1).min(axis=1)
        near_tips.extend(np.exp(-nearest / .075**2))
    attr = mesh.attributes.new('Growing tips', 'FLOAT', 'POINT')
    attr.data.foreach_set('value', np.asarray(near_tips, dtype=np.float32))
    mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), dtype=bool))
    return coral


def make_material():
    material = bpy.data.materials.new('Orange coral with inset pores')
    material.diffuse_color = (.76, .112, .012, 1)
    material.use_nodes = True
    nodes, links = material.node_tree.nodes, material.node_tree.links
    shader = next(n for n in nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
    shader.inputs['Roughness'].default_value = .54
    shader.inputs['Specular IOR Level'].default_value = .28
    coords = nodes.new('ShaderNodeTexCoord')
    coords.location = (-1000, 20)

    color_noise = nodes.new('ShaderNodeTexNoise')
    color_noise.location = (-820, 220)
    color_noise.inputs['Scale'].default_value = 13
    color_noise.inputs['Detail'].default_value = 3.8
    links.new(coords.outputs['Object'], color_noise.inputs['Vector'])
    color = nodes.new('ShaderNodeValToRGB')
    color.location = (-590, 260)
    color.color_ramp.elements[0].position = .20
    color.color_ramp.elements[0].color = (.24, .024, .004, 1)
    color.color_ramp.elements[1].position = .80
    color.color_ramp.elements[1].color = (.87, .163, .010, 1)
    color.color_ramp.elements.new(.50).color = (.70, .079, .004, 1)
    links.new(color_noise.outputs['Fac'], color.inputs['Fac'])
    growth = nodes.new('ShaderNodeAttribute')
    growth.attribute_name = 'Growing tips'
    growth.location = (-574, 494)
    tip_color = nodes.new('ShaderNodeMixRGB')
    tip_color.location = (-310, 280)
    tip_color.inputs[2].default_value = (.98, .222, .010, 1)
    links.new(growth.outputs['Fac'], tip_color.inputs[0])
    links.new(color.outputs['Color'], tip_color.inputs[1])

    pores = nodes.new('ShaderNodeTexVoronoi')
    pores.label = '珊瑚杯微孔'
    pores.location = (-813, -67)
    pores.inputs['Scale'].default_value = 91
    links.new(coords.outputs['Object'], pores.inputs['Vector'])
    cups = nodes.new('ShaderNodeValToRGB')
    cups.location = (-580, -30)
    cups.color_ramp.interpolation = 'EASE'
    cups.color_ramp.elements[0].position = .17
    cups.color_ramp.elements[0].color = (0, 0, 0, 1)
    cups.color_ramp.elements[1].position = .53
    cups.color_ramp.elements[1].color = (.67, .67, .67, 1)
    cups.color_ramp.elements.new(.35).color = (1, 1, 1, 1)
    links.new(pores.outputs['Distance'], cups.inputs['Fac'])
    bump = nodes.new('ShaderNodeBump')
    bump.location = (-65, -115)
    bump.inputs['Strength'].default_value = .62
    bump.inputs['Distance'].default_value = .006
    links.new(cups.outputs['Color'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], shader.inputs['Normal'])
    pigment = nodes.new('ShaderNodeMixRGB')
    pigment.blend_type = 'MULTIPLY'
    pigment.location = (-79, 258)
    pigment.inputs[0].default_value = .37
    links.new(tip_color.outputs[0], pigment.inputs[1])
    links.new(cups.outputs['Color'], pigment.inputs[2])
    links.new(pigment.outputs[0], shader.inputs['Base Color'])
    shader.location = (174, 254)
    next(n for n in nodes if n.bl_idname == 'ShaderNodeOutputMaterial').location = (475, 254)
    return material


def aim(obj, target):
    obj.rotation_euler = (target - obj.location).to_track_quat('-Z', 'Y').to_euler()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
coral = make_coral()
coral.data.materials.append(make_material())
target = Vector((0, 0, .77))
for name, pos, energy, size in [
    ('Key', (-2.4, -3.3, 4.1), 315, 2.2),
    ('Fill', (2.5, -2.3, 1.65), 94, 2.4),
    ('Rim', (1.1, 2.2, 3.1), 165, 1.85),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.name = name
    light.data.energy = energy
    light.data.size = size
    aim(light, target)
bpy.ops.object.camera_add(location=(2.15, -3.5, 2.40))
camera = bpy.context.object
aim(camera, target)
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 2.10
scene = bpy.context.scene
scene.camera = camera
scene.render.engine = 'CYCLES'
scene.cycles.samples = 40
scene.cycles.use_denoising = True
scene.render.resolution_x = 1100
scene.render.resolution_y = 1050
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
scene.view_settings.exposure = -.43
background = next(n for n in scene.world.node_tree.nodes if n.bl_idname == 'ShaderNodeBackground')
background.inputs['Color'].default_value = (.43, .43, .43, 1)
background.inputs['Strength'].default_value = .46
bpy.ops.object.select_all(action='DESELECT')
coral.select_set(True)
bpy.context.view_layer.objects.active = coral
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == 'VIEW_3D':
            space = area.spaces.active
            space.overlay.show_overlays = False
            space.shading.type = 'MATERIAL'
            space.region_3d.view_rotation = camera.rotation_euler.to_quaternion()
            space.region_3d.view_distance = 2.85
            space.region_3d.view_location = target
bpy.context.preferences.filepaths.save_version = 0
scene.render.filepath = '//preview.png'
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'bush-coral.blend'))
bpy.ops.render.render(write_still=True)
camera.location = (-2.8, 2.8, 2.29)
aim(camera, target)
scene.render.filepath = '//preview-back.png'
bpy.ops.render.render(write_still=True)
