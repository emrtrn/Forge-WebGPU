"""Blender 5.2, from the repo root. Optional -- Concrete Stone-bank ..."""
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.dont_write_bytecode = True
sys.path.insert(0, str(Path(__file__).resolve().parent))
from bridgeKit import ROOT, OUT, PARTS, layout

CACHE = ROOT/'.forge-cache'
SHOTS = CACHE/'bridge-shots'
SOURCES = dict(Stone='stone_wall', Masonry='rustic_stone_wall', Timber='weathered_planks',
               Post='rough_wood', Steel='blue_metal_plate', Concrete='concrete_wall_008')
WIDTHS = dict(Concrete=11.8, Stone=7.3, Timber=4.2)


def vec(x,y,z):
    return Vector((x,-z,y))


def material(name, rgb, rough=.75):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*rgb,1)
    shader.inputs['Roughness'].default_value = rough
    return mat


def surf(name):
    mat = material(name+' preview',(.4,.4,.4))
    nt = mat.node_tree
    link = nt.links.new
    shader = nt.nodes.get('Principled BSDF')
    def texture(kind):
        node = nt.nodes.new('ShaderNodeTexImage')
        path = CACHE/'road-surfaces'/f'{SOURCES[name]}_{kind}_1k.png'
        node.image = bpy.data.images.load(str(path),check_existing=True)
        if kind!='Diffuse':
            node.image.colorspace_settings.name = 'Non-Color'
        return node.outputs[0]
    color = texture('Diffuse')
    if name == 'Steel':
        hsv = nt.nodes.new('ShaderNodeHueSaturation')
        hsv.inputs['Saturation'].default_value = .09
        hsv.inputs['Value'].default_value = 4.
        link(color,hsv.inputs['Color'])
        color = hsv.outputs[0]
        shader.inputs['Metallic'].default_value = .78
    link(color,shader.inputs['Base Color'])
    split = nt.nodes.new('ShaderNodeSeparateColor')
    link(texture('arm'),split.inputs[0])
    link(split.outputs[1],shader.inputs['Roughness'])
    normals = nt.nodes.new('ShaderNodeNormalMap')
    link(texture('nor_gl'),normals.inputs['Color'])
    link(normals.outputs[0],shader.inputs['Normal'])
    return mat


def finish(obj, mat):
    obj.data.materials.append(mat)
    return obj


def environment(width, length, family):
    # 8 m channel, shallow shelf, then a 40 degree bank blending to the approach.
    edge = length/2-4.
    slope = 4/math.tan(math.radians(40))
    stations = [(0,-4),(3.45,-4),(4,-3),(4.6,-2.86),(edge-slope+1.19,-2.62),
                (edge-.24,-.20),(edge+.34,-.065),(160,-.065)]
    stations = [(-z,y) for z,y in stations[:0:-1]]+stations
    def strip(name,radius,profile,mat):
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata([vec(x,y,z) for z,y in profile for x in (-radius,radius)],[],
                         [(i,i+2,i+3,i+1) for i in range(0,2*len(profile)-2,2)])
        obj = bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        finish(obj,mat)

    ground = material('Bank',(.235,.258,.115))
    water = material('Water',(.035,.121,.123),.165)
    for mat,scale,strength in ((ground,1.,.24),(water,3.,.12)):
        nt = mat.node_tree
        tex = nt.nodes.new('ShaderNodeTexCoord')
        noise = nt.nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = scale
        nt.links.new(tex.outputs['Object'],noise.inputs[0])
        bump = nt.nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = strength
        bump.inputs['Distance'].default_value = .065
        nt.links.new(noise.outputs[0],bump.inputs['Height'])
        bsdf = nt.nodes.get('Principled BSDF')
        nt.links.new(bump.outputs[0],bsdf.inputs['Normal'])
        if mat == ground:
            ramp = nt.nodes.new('ShaderNodeValToRGB')
            ramp.color_ramp.elements[0].color = (.08,.107,.052,1)
            ramp.color_ramp.elements[1].color = (.36,.291,.125,1)
            nt.links.new(noise.outputs[0],ramp.inputs[0])
            nt.links.new(ramp.outputs[0],bsdf.inputs['Base Color'])
    strip('Valley',200,stations,ground)
    strip('Stream',200,[(-4.4,-3),(4.4,-3)],water)
    asphalt = dict(Concrete=(.103,.101,.097), Stone=(.184,.165,.13),Timber=(.32,.239,.144))
    strip('Road',width/2,[(-120,.015),(120,.015)],material('Wearing course',asphalt[family]))
    # Shallow edge reveal on approach.
    for s in (-1,1):
        bpy.ops.mesh.primitive_cube_add(size=1,location=vec(s*(width/2-.02),-.04,0))
        edge = bpy.context.object
        edge.dimensions = (.04,240,.10)
        finish(edge,bpy.data.materials['Wearing course'])


def figure(x,z):
    jacket = material('Canvas',(.53,.136,.036))
    jeans = material('Denim',(.031,.054,.086))
    skin = material('Skin',(.415,.218,.126))
    dark = material('Boots',(.034,.025,.022))
    def limb(p,q,rx,rz,mat):
        a,b = (vec(x+u,.015+v,z+w) for u,v,w in (p,q))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16,ring_count=12,location=(a+b)/2)
        ob = finish(bpy.context.object,mat)
        ob.scale = (rx,rz,(a-b).length/2)
        ob.rotation_euler = (b-a).to_track_quat('Z','Y').to_euler()
        for poly in ob.data.polygons:
            poly.use_smooth = True
    limb((0,.8,0),(0,1.58,0),.217,.142,jacket)
    limb((0,1.435,0),(0,1.8,0),.108,.119,skin)
    limb((0,1.653,-.017),(0,1.8,-.017),.116,.123,dark)
    for s in (-1,1):
        u = s*.099
        limb((u,.395,s*.095),(u,.985,0),.103,.107,jeans)
        limb((u,.045,s*.145),(u,.57,s*.08),.077,.081,jeans)
        limb((u,0,s*.145+.04),(u,.143,s*.145+.04),.084,.151,dark)
        limb((2*u,1.468,0),(2.43*u,1.08,-s*.066),.078,.082,jacket)
        limb((2.43*u,1.195,-s*.066),(2.5*u,.888,-s*.14),.061,.063,jacket)
        limb((2.5*u,.955,-s*.14),(2.5*u,.797,-s*.14),.045,.052,skin)


def daylight():
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    devices = prefs.get_devices_for_type('OPTIX')
    if any(d.type=='OPTIX' for d in devices):
        prefs.compute_device_type = 'OPTIX'
        for device in devices:
            device.use = device.type=='OPTIX'
        scene.cycles.device = 'GPU'
    scene.cycles.samples = 10
    scene.cycles.max_bounces = 4
    scene.cycles.use_denoising = True
    scene.render.resolution_x,scene.render.resolution_y = 1600,900
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    scene.render.use_overwrite = True
    scene.world = bpy.data.worlds.new('Sky')
    scene.world.use_nodes = True
    bg = scene.world.node_tree.nodes['Background']
    bg.inputs[0].default_value = (.55,.73,1.,1)
    bg.inputs[1].default_value = .89
    scene.view_settings.exposure = .48
    scene.view_settings.look = 'AgX - Medium High Contrast'
    bpy.ops.object.light_add(type='SUN')
    sun = bpy.context.object
    sun.rotation_euler = vec(-.75,-1.,.58).to_track_quat('-Z','Y').to_euler()
    sun.data.energy = 3.6
    sun.data.angle = .065
    bpy.ops.object.camera_add()
    scene.camera = bpy.context.object
    scene.camera.data.clip_end = 500.
    return scene


def shoot(family,w,length,views):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = daylight()
    materials, models = {}, {}
    for name in PARTS:
        bpy.ops.import_scene.gltf(filepath=str(OUT/family/(name+'.glb')))
        ob, = bpy.context.selected_objects
        models[name] = ob.data
        for i,slot in enumerate(ob.data.materials):
            key = slot.name.split('.')[0]
            if key not in materials:
                materials[key] = surf(key)
            ob.data.materials[i] = materials[key]
        bpy.data.objects.remove(ob,do_unlink=True)
    for name,x,z,sx,sz,flip in layout(family,w,length):
        ob = bpy.data.objects.new(name,models[name])
        bpy.context.collection.objects.link(ob)
        ob.location = vec(x,0,z)
        ob.scale = (sx,sz,1.)
        ob.rotation_euler.z = math.pi if flip else 0.
    environment(w,length,family)
    figure(w/2-.585,-3.4)
    ratio = length/33
    for view in views:
        eye,look,lens = {
            'road': ((w*.26,1.55,-length/2-(6.7 if family=='Concrete' else 4.3)),
                     (w*.12,.405,0),27),
            'bank': ((22*ratio+w*.5,3.85,-17*ratio),(0,-.91,-3.05*ratio),27),
            'water': ((w/2+4.7,-2.67,-2.45),(w/2-1.85,-1.41,.68),23),
            'detail': ((w/2+2.39,1.16,-3.85),(w/2+.23,.37,-1.08),34)
        }[view.split('-')[0]]
        cam = scene.camera
        cam.location = vec(*eye)
        cam.rotation_euler = (vec(*look)-cam.location).to_track_quat('-Z','Y').to_euler()
        cam.data.lens = lens
        scene.render.filepath = str(SHOTS/f'{family.lower()}-{view}.png')
        bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    SHOTS.mkdir(exist_ok=True)
    filters = [a.lower() for a in sys.argv[sys.argv.index('--')+1:]] if '--' in sys.argv else []
    jobs = [(f,w,33,['bank','detail','water','road']) for f,w in WIDTHS.items()]
    jobs += [('Concrete',11.8,59,['bank-long']), ('Concrete',8.8,33,['bank-narrow'])]
    for family,w,length,views in jobs:
        selected = [v for v in views if not filters or family.lower() in filters
                    or (family+'-'+v).lower() in filters]
        if selected:
            shoot(family,w,length,selected)

