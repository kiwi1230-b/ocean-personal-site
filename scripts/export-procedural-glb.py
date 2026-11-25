import bpy
import math
import sys
from pathlib import Path

# 从当前 Blender 工程生成只含模型的 GLB；把程序材质烘焙成内嵌贴图。
TEXTURE_SIZE = 2048
BAKE_MARGIN = 3


def apply_model_modifiers(model):
    for modifier in list(model.modifiers):
        bpy.ops.object.modifier_apply(modifier=modifier.name)


def unwrap(model):
    for layer in list(model.data.uv_layers):
        model.data.uv_layers.remove(layer)
    model.data.uv_layers.new(name='Baked UV')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(85), island_margin=.0025,
                             margin_method='FRACTION', scale_to_bounds=True)
    bpy.ops.object.mode_set(mode='OBJECT')


def bake_map(scene, nodes, name, channel, colorspace):
    image = bpy.data.images.new(name=name, width=TEXTURE_SIZE, height=TEXTURE_SIZE, alpha=False)
    image.colorspace_settings.name = colorspace
    image.file_format = 'PNG'
    texture = nodes.new('ShaderNodeTexImage')
    texture.name = name
    texture.image = image
    for node in nodes:
        node.select = False
    texture.select = True
    nodes.active = texture
    scene.render.bake.margin = BAKE_MARGIN
    scene.render.bake.margin_type = 'EXTEND'
    scene.render.bake.use_clear = True
    bpy.ops.object.bake(type=channel)
    image.pack()
    return texture


def bake_material(scene, material, name):
    nodes, links = material.node_tree.nodes, material.node_tree.links
    surface = next(n for n in nodes if n.bl_idname == 'ShaderNodeBsdfPrincipled')
    output = next(n for n in nodes if n.bl_idname == 'ShaderNodeOutputMaterial' and n.is_active_output)
    base = surface.inputs['Base Color']
    normal = surface.inputs['Normal']
    # 只烘焙颜色本身，避免场景灯光被写进底色。
    emission = nodes.new('ShaderNodeEmission')
    emission.inputs['Color'].default_value = base.default_value
    if base.is_linked:
        links.new(base.links[0].from_socket, emission.inputs['Color'])
    links.new(emission.outputs[0], output.inputs['Surface'])
    color_map = bake_map(scene, nodes, name + ' base color', 'EMIT', 'sRGB')
    nodes.remove(emission)
    links.new(surface.outputs['BSDF'], output.inputs['Surface'])
    normal_map = bake_map(scene, nodes, name + ' normal', 'NORMAL', 'Non-Color') if normal.is_linked else None

    links.new(color_map.outputs['Color'], base)
    if normal_map is not None:
        tangent_normal = nodes.new('ShaderNodeNormalMap')
        links.new(normal_map.outputs['Color'], tangent_normal.inputs['Color'])
        links.new(tangent_normal.outputs['Normal'], normal)


def main():
    output = Path(sys.argv[sys.argv.index('--') + 1]).resolve()
    scene = bpy.context.scene
    mesh_objects = [obj for obj in scene.objects if obj.type == 'MESH']
    assert len(mesh_objects) == 1, '烘焙场景应只包含一个网格对象'
    model = mesh_objects[0]
    assert len(model.data.materials) == 1, '烘焙模型应只使用一个材质'
    bpy.ops.object.select_all(action='DESELECT')
    bpy.context.view_layer.objects.active = model
    model.select_set(True)
    apply_model_modifiers(model)
    unwrap(model)
    # 保留四边面进行展开，再在最终三角网格上烘焙以匹配 GLB 的切线基准。
    triangulate = model.modifiers.new('GLB bake triangulation', 'TRIANGULATE')
    bpy.ops.object.modifier_apply(modifier=triangulate.name)
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 8
    bake_material(scene, model.data.materials[0], output.stem)
    result = bpy.ops.export_scene.gltf(filepath=str(output), export_format='GLB',
                                      use_selection=True, export_yup=True,
                                      export_tangents=True)
    assert 'FINISHED' in result and output.is_file()
    print(f'{output.name}: {len(model.data.polygons)} triangles', flush=True)


if __name__ == '__main__':
    main()
