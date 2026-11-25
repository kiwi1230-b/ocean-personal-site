import bpy, math, json
from pathlib import Path
from mathutils import Vector

# 参数集中配置；以参考图像素坐标雕出体积，X 为头部方向。
ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / 'models-src/parrotfish-work'
RINGS, SIDES = 78, 32
WIDTH, HEIGHT = 1774, 887
SCALE = 1.6 / 1750
PROFILE = [(365,352,520,32),(450,300,570,78),(600,225,634,130),(800,170,672,170),(1000,148,681,187),(1200,149,672,184),(1370,185,652,158),(1490,244,625,124),(1580,287,596,94),(1660,328,563,65),(1720,371,531,38),(1755,415,489,8)]
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
verts, faces, uvcoords = [], [], []

def point(px, py, depth=0):
    return ((px-890)*SCALE, depth*SCALE, (465-py)*SCALE)

def vert(px, py, depth=0):
    verts.append(point(px,py,depth))
    uvcoords.append((px/WIDTH,1-py/HEIGHT))
    return len(verts)-1

def profile(x):
    for a,b in zip(PROFILE,PROFILE[1:]):
        if a[0] <= x <= b[0]:
            t=(x-a[0])/(b[0]-a[0])
            return [a[k]*(1-t)+b[k]*t for k in range(1,4)]
    return PROFILE[-1][1:]

# 横截面逐段变化，保留粗壮肩背与收细的尾柄。
for i in range(RINGS):
    x=365+(1755-365)*i/(RINGS-1)
    top,bottom,depth=profile(x)
    for j in range(SIDES):
        a=2*math.pi*j/SIDES
        py=(top+bottom)/2+(bottom-top)/2*math.cos(a)
        vert(x,py,depth*math.sin(a))
for i in range(RINGS-1):
    for j in range(SIDES):
        a=i*SIDES+j; b=i*SIDES+(j+1)%SIDES
        faces.append((a,b,b+SIDES,a+SIDES))
faces.append(tuple(reversed(range(SIDES))))
faces.append(tuple((RINGS-1)*SIDES+j for j in range(SIDES)))

def fin(base, outline, depth=0, steps=7):
    # 双面薄体积鳍片，鳍条沿径向起伏。
    starts=[]
    for side in (-1,1):
        start=len(verts); starts.append(start)
        for k in range(steps+1):
            t=k/steps
            for j,(x,y) in enumerate(outline):
                x=base[0]+(x-base[0])*.965; y=base[1]+(y-base[1])*.965
                px=base[0]*(1-t)+x*t; py=base[1]*(1-t)+y*t
                vert(px,py,depth+side*(1.3+2.2*math.sin(math.pi*t)) + math.sin(j*math.pi)*t)
        n=len(outline)
        for k in range(steps):
            for j in range(n-1):
                a=start+k*n+j
                f=(a,a+1,a+n+1,a+n)
                faces.append(f if side==1 else tuple(reversed(f)))
    n=len(outline)
    for j in range(n-1):
        a=starts[0]+steps*n+j; b=starts[1]+steps*n+j
        faces.append((a,a+1,b+1,b))

fin((760,300),[(403,307),(440,239),(540,180),(680,126),(850,83),(1020,62),(1180,75),(1260,115),(1300,164)],steps=5)
fin((400,429),[(35,234),(62,286),(69,366),(66,452),(57,555),(32,674)],steps=7)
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
    for li in poly.loop_indices: uv.data[li].uv=uvcoords[mesh.loops[li].vertex_index]
mat=bpy.data.materials.new('Turquoise_Pink_Scales'); mat.use_nodes=True
bsdf=mat.node_tree.nodes.get('Principled BSDF'); bsdf.inputs['Roughness'].default_value=.43
tex=mat.node_tree.nodes.new('ShaderNodeTexImage'); tex.image=bpy.data.images.load(str(OUT/'reference.png')); tex.image.pack()
mat.node_tree.links.new(tex.outputs['Color'],bsdf.inputs['Base Color']); fish.data.materials.append(mat)
bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_all(action='SELECT'); bpy.ops.mesh.normals_make_consistent(inside=False); bpy.ops.object.mode_set(mode='OBJECT')
tri=fish.modifiers.new('Export triangles','TRIANGULATE'); bpy.ops.object.modifier_apply(modifier=tri.name)
if len(mesh.polygons)>6000:
    mod=fish.modifiers.new('Triangle budget','DECIMATE'); mod.ratio=5996/len(mesh.polygons); bpy.ops.object.modifier_apply(modifier=mod.name)
triangles=len(fish.data.polygons)
bpy.ops.export_scene.gltf(filepath=str(OUT/'parrotfish.glb'),export_format='GLB',use_selection=True,export_yup=True)
# 工作场景相机与灯光不会包含在 GLB 中。
scene=bpy.context.scene
scene.world.color=(.24,.24,.24)
bpy.ops.object.camera_add(location=(0,-3.4,.12)); camera=bpy.context.object
camera.rotation_euler=(Vector((0,0,0))-camera.location).to_track_quat('-Z','Y').to_euler(); camera.data.type='ORTHO'; camera.data.ortho_scale=1.85; scene.camera=camera
for loc,power,size in [((1,-2,3),180,3),((-2,-1,1),95,2),((0,2,2),130,2)]:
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
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'parrotfish.blend'))
(OUT/'report.json').write_text(json.dumps({'triangles':triangles,'orientation':'head +X, glTF up +Y','material':'embedded reference color texture','method':'volumetric loft with separate bilateral fins, reference projection','reference':'OpenAI imagegen generated reference'},indent=2),encoding='utf-8')
bpy.ops.render.render(write_still=True)

