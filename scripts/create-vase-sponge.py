import bpy
import math
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'models-src/vase-work'
SIDES = 96
# 从平底中心沿外壁、外翻口沿、内壁回到内底，形成真实闭合厚壁。
PROFILE = [(0.01,0),(.18,0),(.28,0),(.30,.025)]
PROFILE += [(.30+.085*t+.23*t**3, .04+1.06*t) for t in [i/20 for i in range(21)]]
PROFILE += [(.65,1.14),(.70,1.16),(.725,1.19),(.72,1.215),(.69,1.23),(.655,1.225),(.62,1.20),(.585,1.16)]
PROFILE += [(.235+.075*t+.235*t**3,.12+1.02*t) for t in [1-i/20 for i in range(21)]]
PROFILE += [(.18,.105),(.10,.10),(.01,.10)]

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
vertices, faces = [], []
for radius, height in PROFILE:
    weight = min(1,height/.20)
    for j in range(SIDES):
        angle = math.tau*j/SIDES
        ripple = .014*math.sin(7*angle+.6)+.009*math.cos(11*angle+height*4)
        rim_wave = .022*math.sin(5*angle+.5)+.011*math.cos(9*angle)
        r = radius*(1+weight*(.025*math.sin(3*angle+height*2)+ripple))
        z = height + rim_wave*(height/1.23)**5
        vertices.append((r*math.cos(angle),r*math.sin(angle),z))
for i in range(len(PROFILE)-1):
    for j in range(SIDES):
        k = (j+1)%SIDES
        faces.append((i*SIDES+j,i*SIDES+k,(i+1)*SIDES+k,(i+1)*SIDES+j))
faces.extend([tuple(reversed(range(SIDES))),tuple((len(PROFILE)-1)*SIDES+j for j in range(SIDES))])
mesh=bpy.data.meshes.new('Thick sponge cup')
mesh.from_pydata(vertices,[],faces)
mesh.update()
obj=bpy.data.objects.new('Vase sponge',mesh)
bpy.context.collection.objects.link(obj)
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
tri=obj.modifiers.new('Triangles','TRIANGULATE')
bpy.ops.object.modifier_apply(modifier=tri.name)
if len(mesh.polygons)>9900:
    decimate=obj.modifiers.new('Under 10000 triangles','DECIMATE')
    decimate.ratio=9800/len(mesh.polygons)
    bpy.ops.object.modifier_apply(modifier=decimate.name)
for polygon in obj.data.polygons:
    polygon.use_smooth=True

material=bpy.data.materials.new('Orange red porous sponge')
material.use_nodes=True
nodes,links=material.node_tree.nodes,material.node_tree.links
shader=next(n for n in nodes if n.bl_idname=='ShaderNodeBsdfPrincipled')
shader.inputs['Roughness'].default_value=.73
shader.inputs['Specular IOR Level'].default_value=.22
noise=nodes.new('ShaderNodeTexNoise')
noise.inputs['Scale'].default_value=9
noise.inputs['Detail'].default_value=4
coords=nodes.new('ShaderNodeTexCoord')
links.new(coords.outputs['Object'],noise.inputs['Vector'])
ramp=nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=(.28,.018,.002,1)
ramp.color_ramp.elements[1].color=(.88,.153,.008,1)
links.new(noise.outputs['Fac'],ramp.inputs['Fac'])
pores=nodes.new('ShaderNodeTexVoronoi')
pores.inputs['Scale'].default_value=155
links.new(coords.outputs['Object'],pores.inputs['Vector'])
height=nodes.new('ShaderNodeValToRGB')
height.color_ramp.elements[0].position=.16
height.color_ramp.elements[0].color=(0,0,0,1)
height.color_ramp.elements[1].position=.43
height.color_ramp.elements[1].color=(1,1,1,1)
links.new(pores.outputs['Distance'],height.inputs['Fac'])
bump=nodes.new('ShaderNodeBump')
bump.inputs['Strength'].default_value=.75
bump.inputs['Distance'].default_value=.009
links.new(height.outputs['Color'],bump.inputs['Height'])
links.new(bump.outputs['Normal'],shader.inputs['Normal'])
mix=nodes.new('ShaderNodeMixRGB')
mix.blend_type='MULTIPLY'
mix.inputs[0].default_value=.45
links.new(ramp.outputs['Color'],mix.inputs[1])
links.new(height.outputs['Color'],mix.inputs[2])
links.new(mix.outputs[0],shader.inputs['Base Color'])
obj.data.materials.append(material)

target=Vector((0,0,.62))
for position,power,size in [((-2,-3,4),330,2.4),((2,-1,2),90,2),((1,2,3),160,2)]:
    bpy.ops.object.light_add(type='AREA',location=position)
    lamp=bpy.context.object
    lamp.data.energy=power
    lamp.data.size=size
    lamp.rotation_euler=(target-lamp.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(1.9,-3.4,2.7))
camera=bpy.context.object
camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
camera.data.ortho_scale=1.85
scene=bpy.context.scene
scene.camera=camera
scene.render.engine='CYCLES'
scene.cycles.samples=32
scene.render.resolution_x=1000
scene.render.resolution_y=1000
scene.render.resolution_percentage=100
scene.view_settings.view_transform='Standard'
scene.world.color=(.20,.20,.20)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.shading.type='MATERIAL'
            area.spaces.active.region_3d.view_rotation=camera.rotation_euler.to_quaternion()
            area.spaces.active.region_3d.view_distance=2.5
            area.spaces.active.region_3d.view_location=target
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'vase-sponge.blend'))
scene.render.filepath=str(OUT/'preview.png')
bpy.ops.render.render(write_still=True)
print('TRIANGLES',len(obj.data.polygons))
