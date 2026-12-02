import bpy
import math
from pathlib import Path
from mathutils import Vector

OUT = Path(__file__).resolve().parents[1] / 'models-src/table-work'
SIDES = 120
# 底部向外到盘底，经圆润边缘返回盘顶中心。
PROFILE = [(.01,0),(.18,0),(.28,.01),(.29,.04),(.20,.10),(.18,.19),(.22,.25),(.28,.29)]
PROFILE += [(.28+.71*i/12,.29+.065*(i/12)**.65) for i in range(1,13)]
PROFILE += [(1.025,.365),(1.035,.388),(1.023,.410),(1.00,.425)]
PROFILE += [(1-.99*i/16,.425+.012*math.sin(math.pi*i/16)) for i in range(1,17)]

OUT.mkdir(parents=True,exist_ok=True)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
vertices,faces=[],[]
for radius,z in PROFILE:
    for j in range(SIDES):
        angle=math.tau*j/SIDES
        fade=min(1,radius**2)
        r=radius*(1+fade*(.022*math.sin(7*angle)+.014*math.cos(11*angle+.3)))
        wave=fade*(.015*math.sin(6*angle+.5)+.008*math.cos(10*angle)+.004*math.sin(37*angle))
        vertices.append((r*math.cos(angle),r*math.sin(angle),z+wave))
for i in range(len(PROFILE)-1):
    for j in range(SIDES):
        k=(j+1)%SIDES
        faces.append((i*SIDES+j,i*SIDES+k,(i+1)*SIDES+k,(i+1)*SIDES+j))
faces.extend([tuple(reversed(range(SIDES))),tuple((len(PROFILE)-1)*SIDES+j for j in range(SIDES))])
mesh=bpy.data.meshes.new('Continuous stalk and plate')
mesh.from_pydata(vertices,[],faces)
mesh.update()
obj=bpy.data.objects.new('Table coral',mesh)
bpy.context.collection.objects.link(obj)
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.mesh.normals_make_consistent(inside=False)
bpy.ops.object.mode_set(mode='OBJECT')
tri=obj.modifiers.new('Triangle budget','TRIANGULATE')
bpy.ops.object.modifier_apply(modifier=tri.name)
assert len(obj.data.polygons)<=10000
for polygon in obj.data.polygons:
    polygon.use_smooth=True

material=bpy.data.materials.new('Pale lime coral')
material.use_nodes=True
nodes,links=material.node_tree.nodes,material.node_tree.links
shader=next(n for n in nodes if n.bl_idname=='ShaderNodeBsdfPrincipled')
shader.inputs['Roughness'].default_value=.68
shader.inputs['Specular IOR Level'].default_value=.22
coords=nodes.new('ShaderNodeTexCoord')
noise=nodes.new('ShaderNodeTexNoise')
noise.inputs['Scale'].default_value=12
noise.inputs['Detail'].default_value=3
links.new(coords.outputs['Object'],noise.inputs['Vector'])
ramp=nodes.new('ShaderNodeValToRGB')
ramp.color_ramp.elements[0].color=(.23,.27,.078,1)
ramp.color_ramp.elements[1].color=(.66,.69,.32,1)
links.new(noise.outputs['Fac'],ramp.inputs['Fac'])
pores=nodes.new('ShaderNodeTexVoronoi')
pores.inputs['Scale'].default_value=65
links.new(coords.outputs['Object'],pores.inputs['Vector'])
height=nodes.new('ShaderNodeValToRGB')
height.color_ramp.elements[0].position=.12
height.color_ramp.elements[0].color=(0,0,0,1)
height.color_ramp.elements[1].position=.5
height.color_ramp.elements[1].color=(.55,.55,.55,1)
height.color_ramp.elements.new(.32).color=(1,1,1,1)
links.new(pores.outputs['Distance'],height.inputs['Fac'])
bump=nodes.new('ShaderNodeBump')
bump.inputs['Strength'].default_value=.6
bump.inputs['Distance'].default_value=.014
links.new(height.outputs['Color'],bump.inputs['Height'])
links.new(bump.outputs['Normal'],shader.inputs['Normal'])
mix=nodes.new('ShaderNodeMixRGB')
mix.blend_type='MULTIPLY'
mix.inputs[0].default_value=.26
links.new(ramp.outputs['Color'],mix.inputs[1])
links.new(height.outputs['Color'],mix.inputs[2])
links.new(mix.outputs[0],shader.inputs['Base Color'])
obj.data.materials.append(material)

target=Vector((0,0,.24))
for position,power,size in [((-2,-3,4),330,2.4),((2,-1,2),90,2),((1,2,3),160,2)]:
    bpy.ops.object.light_add(type='AREA',location=position)
    lamp=bpy.context.object
    lamp.data.energy=power
    lamp.data.size=size
    lamp.rotation_euler=(target-lamp.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(1.4,-3.6,.91))
camera=bpy.context.object
camera.rotation_euler=(target-camera.location).to_track_quat('-Z','Y').to_euler()
camera.data.type='ORTHO'
camera.data.ortho_scale=2.5
scene=bpy.context.scene
scene.camera=camera
scene.render.engine='CYCLES'
scene.cycles.samples=32
scene.render.resolution_x=1000
scene.render.resolution_y=1000
scene.render.resolution_percentage=100
scene.view_settings.view_transform='Standard'
scene.view_settings.exposure=-.45
scene.world.color=(.20,.20,.20)
bpy.ops.object.select_all(action='DESELECT')
obj.select_set(True)
bpy.context.view_layer.objects.active=obj
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            area.spaces.active.shading.type='MATERIAL'
            area.spaces.active.region_3d.view_rotation=camera.rotation_euler.to_quaternion()
            area.spaces.active.region_3d.view_distance=3
            area.spaces.active.region_3d.view_location=target
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'table-coral.blend'))
scene.render.filepath=str(OUT/'preview.png')
bpy.ops.render.render(write_still=True)
print('TRIANGLES',len(obj.data.polygons))
