import bpy
import bmesh
import math
import os
import sys
import json
from mathutils import Vector

BASE = "/workspace/villa-rundgang"
TEX_DIR = os.path.join(BASE, "blender/textures")
MOD_DIR = os.path.join(BASE, "blender/models")
HDRI_PATH = os.path.join(BASE, "blender/hdri/autumn_hill_view.hdr")
OUT_DIR = os.path.join(BASE, "public/models")
META_PATH = os.path.join(BASE, "src/data/walkableMeta.json")

os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.exposure = 0.0
    return scene


def setup_world_hdri(scene, strength=1.6, rot_z_deg=25.0):
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = strength
    if os.path.exists(HDRI_PATH):
        env = nt.nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(HDRI_PATH, check_existing=True)
        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Rotation"].default_value = (0.0, 0.0, math.radians(rot_z_deg))
        nt.links.new(tc.outputs["Generated"], mp.inputs["Vector"])
        nt.links.new(mp.outputs["Vector"], env.inputs["Vector"])
        nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (0.85, 0.9, 0.98, 1.0)
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def make_pbr_mat(name, base_color=(0.8, 0.8, 0.8, 1.0), roughness=0.6, metallic=0.0,
                 tex_prefix=None, uv_scale=(1.0, 1.0), emission=None, emission_strength=0.0,
                 alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = base_color
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if alpha < 0.99:
        bsdf.inputs["Alpha"].default_value = alpha
        mat.blend_method = "BLEND"
    if emission is not None and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*emission[:3], 1.0)
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    if tex_prefix:
        diff_p = os.path.join(TEX_DIR, f"{tex_prefix}_diff.jpg")
        nor_p = os.path.join(TEX_DIR, f"{tex_prefix}_nor.jpg")
        rough_p = os.path.join(TEX_DIR, f"{tex_prefix}_rough.jpg")

        uv = nt.nodes.new("ShaderNodeUVMap")
        uv.uv_map = "UVMap"
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = (uv_scale[0], uv_scale[1], 1.0)
        nt.links.new(uv.outputs["UV"], mp.inputs["Vector"])

        if os.path.exists(diff_p):
            img_node = nt.nodes.new("ShaderNodeTexImage")
            img_node.image = bpy.data.images.load(diff_p, check_existing=True)
            nt.links.new(mp.outputs["Vector"], img_node.inputs["Vector"])
            # Tint with base_color via Multiply
            mix = nt.nodes.new("ShaderNodeMix")
            mix.data_type = "RGBA"
            mix.blend_type = "MULTIPLY"
            mix.inputs["Factor"].default_value = 0.85
            mix.inputs["B"].default_value = base_color
            nt.links.new(img_node.outputs["Color"], mix.inputs["A"])
            nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])

        if os.path.exists(rough_p):
            r_node = nt.nodes.new("ShaderNodeTexImage")
            r_node.image = bpy.data.images.load(rough_p, check_existing=True)
            r_node.image.colorspace_settings.name = "Non-Color"
            nt.links.new(mp.outputs["Vector"], r_node.inputs["Vector"])
            nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])

        if os.path.exists(nor_p):
            n_node = nt.nodes.new("ShaderNodeTexImage")
            n_node.image = bpy.data.images.load(nor_p, check_existing=True)
            n_node.image.colorspace_settings.name = "Non-Color"
            nmap = nt.nodes.new("ShaderNodeNormalMap")
            nmap.inputs["Strength"].default_value = 0.35
            nt.links.new(mp.outputs["Vector"], n_node.inputs["Vector"])
            nt.links.new(n_node.outputs["Color"], nmap.inputs["Color"])
            nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def create_materials():
    return {
        "plaster": make_pbr_mat("Mat_Plaster", (0.95, 0.93, 0.89, 1.0), 0.88, 0.0, "plastered_wall_04", (2.5, 2.5)),
        "plaster_warm": make_pbr_mat("Mat_PlasterWarm", (0.89, 0.85, 0.79, 1.0), 0.88, 0.0, "plastered_wall_04", (2.5, 2.5)),
        "ceiling": make_pbr_mat("Mat_Ceiling", (0.97, 0.96, 0.94, 1.0), 0.92, 0.0),
        "oak_floor": make_pbr_mat("Mat_OakFloor", (1.0, 0.92, 0.82, 1.0), 0.42, 0.0, "wood_floor_deck", (2.2, 2.2)),
        "smoked_oak": make_pbr_mat("Mat_SmokedOak", (0.76, 0.65, 0.54, 1.0), 0.44, 0.0, "laminate_floor_02", (3.5, 3.5)),
        "deck_wood": make_pbr_mat("Mat_DeckWood", (0.86, 0.72, 0.56, 1.0), 0.72, 0.0, "wood_floor_deck", (3.0, 3.0)),
        "slat_oak": make_pbr_mat("Mat_SlatOak", (0.78, 0.58, 0.39, 1.0), 0.52, 0.0, "wood_floor_deck", (1.2, 2.0)),
        "walnut": make_pbr_mat("Mat_Walnut", (0.28, 0.19, 0.13, 1.0), 0.46, 0.0, "wood_floor_deck", (1.5, 1.5)),
        "travertine": make_pbr_mat("Mat_Travertine", (0.89, 0.86, 0.81, 1.0), 0.56, 0.0, "grey_tiles", (3.0, 3.0)),
        "dark_stone": make_pbr_mat("Mat_DarkStone", (0.24, 0.24, 0.25, 1.0), 0.36, 0.05, "marble_01", (2.0, 2.0)),
        "light_marble": make_pbr_mat("Mat_LightMarble", (0.93, 0.91, 0.88, 1.0), 0.22, 0.0, "marble_01", (2.0, 2.0)),
        "dark_metal": make_pbr_mat("Mat_DarkMetal", (0.12, 0.12, 0.13, 1.0), 0.32, 0.82),
        "brass": make_pbr_mat("Mat_Brass", (0.76, 0.60, 0.34, 1.0), 0.26, 0.88),
        "steel": make_pbr_mat("Mat_Steel", (0.76, 0.78, 0.80, 1.0), 0.28, 0.86),
        "sofa_cream": make_pbr_mat("Mat_SofaCream", (0.86, 0.82, 0.75, 1.0), 0.92, 0.0),
        "sofa_taupe": make_pbr_mat("Mat_SofaTaupe", (0.70, 0.66, 0.60, 1.0), 0.92, 0.0),
        "rug_wool": make_pbr_mat("Mat_RugWool", (0.80, 0.76, 0.69, 1.0), 0.97, 0.0),
        "rug_border": make_pbr_mat("Mat_RugBorder", (0.34, 0.31, 0.28, 1.0), 0.92, 0.0),
        "ceramic_pot": make_pbr_mat("Mat_CeramicPot", (0.90, 0.88, 0.84, 1.0), 0.42, 0.0),
        "concrete_pot": make_pbr_mat("Mat_ConcretePot", (0.48, 0.47, 0.45, 1.0), 0.82, 0.0),
        "soil": make_pbr_mat("Mat_Soil", (0.16, 0.12, 0.09, 1.0), 0.96, 0.0),
        "white_matte": make_pbr_mat("Mat_WhiteMatte", (0.95, 0.94, 0.92, 1.0), 0.38, 0.0),
        "glass": make_pbr_mat("Mat_Glass", (0.78, 0.88, 0.94, 1.0), 0.05, 0.08, alpha=0.22),
        "mirror": make_pbr_mat("Mat_Mirror", (0.92, 0.94, 0.96, 1.0), 0.04, 0.95),
        "led_warm": make_pbr_mat("Mat_LedWarm", (1.0, 0.92, 0.78, 1.0), 0.2, 0.0, emission=(1.0, 0.88, 0.68), emission_strength=4.5),
        "hearth": make_pbr_mat("Mat_Hearth", (1.0, 0.55, 0.18, 1.0), 0.2, 0.0, emission=(1.0, 0.48, 0.12), emission_strength=6.0),
        "pillow_sage": make_pbr_mat("Mat_PillowSage", (0.52, 0.59, 0.50, 1.0), 0.88, 0.0),
        "pillow_terracotta": make_pbr_mat("Mat_PillowTerra", (0.68, 0.44, 0.34, 1.0), 0.88, 0.0),
        "bed_linen": make_pbr_mat("Mat_BedLinen", (0.94, 0.92, 0.89, 1.0), 0.90, 0.0),
        "wine_glow": make_pbr_mat("Mat_WineGlow", (0.95, 0.76, 0.48, 1.0), 0.25, 0.0, emission=(0.95, 0.72, 0.42), emission_strength=2.2),
    }


def add_box(name, loc, size, mat, bake_list=None, rot_z_deg=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (size[0], size[1], size[2])
    if rot_z_deg:
        obj.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    # Box-project clean UVMap scaled in world meters
    mesh = obj.data
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="UVMap")
    bm = bmesh.new()
    bm.from_mesh(mesh)
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            v = loop.vert.co
            if az >= ax and az >= ay:
                loop[uv_layer].uv = (v.x * 0.5, v.y * 0.5)
            elif ax >= ay:
                loop[uv_layer].uv = (v.y * 0.5, v.z * 0.5)
            else:
                loop[uv_layer].uv = (v.x * 0.5, v.z * 0.5)
    bm.to_mesh(mesh)
    bm.free()
    obj.data.materials.append(mat)
    if bake_list is not None:
        bake_list.append(obj)
    return obj


def add_cyl(name, loc, radius, depth, mat, vertices=24, bake_list=None):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius, depth=depth, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.data.materials.append(mat)
    if bake_list is not None:
        bake_list.append(obj)
    return obj


def add_area_light(name, loc, rot_deg, energy, size_x, size_y, color=(1.0, 0.94, 0.85)):
    ldata = bpy.data.lights.new(name=name, type="AREA")
    ldata.energy = energy
    ldata.shape = "RECTANGLE"
    ldata.size = size_x
    ldata.size_y = size_y
    ldata.color = color
    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    lobj.location = loc
    lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    bpy.context.collection.objects.link(lobj)
    return lobj


def add_sun_light(name, rot_deg=(48, 0, -32), energy=3.8):
    ldata = bpy.data.lights.new(name=name, type="SUN")
    ldata.energy = energy
    ldata.angle = math.radians(2.5)
    ldata.color = (1.0, 0.86, 0.68)
    lobj = bpy.data.objects.new(name=name, object_data=ldata)
    lobj.rotation_euler = tuple(math.radians(a) for a in rot_deg)
    bpy.context.collection.objects.link(lobj)
    return lobj


def place_gltf(model_name, loc, rot_z_deg=0.0, target_height=None, ground_z=0.0, max_tris=2200):
    folder = os.path.join(MOD_DIR, model_name)
    if not os.path.isdir(folder):
        return None
    gltf_path = None
    for fn in os.listdir(folder):
        if fn.endswith(".gltf") or fn.endswith(".glb"):
            gltf_path = os.path.join(folder, fn)
            break
    if not gltf_path:
        return None

    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    imported = [o for o in bpy.context.scene.objects if o not in before]
    meshes = [o for o in imported if o.type == "MESH"]
    if not meshes:
        return None

    # Compute world bbox
    bpy.context.view_layer.update()
    min_v = Vector((1e9, 1e9, 1e9))
    max_v = Vector((-1e9, -1e9, -1e9))
    for o in meshes:
        for c in o.bound_box:
            wc = o.matrix_world @ Vector(c)
            min_v.x = min(min_v.x, wc.x); min_v.y = min(min_v.y, wc.y); min_v.z = min(min_v.z, wc.z)
            max_v.x = max(max_v.x, wc.x); max_v.y = max(max_v.y, wc.y); max_v.z = max(max_v.z, wc.z)

    h = max(max_v.z - min_v.z, 0.01)
    scale = (target_height / h) if target_height else 1.0
    cx = (min_v.x + max_v.x) * 0.5
    cy = (min_v.y + max_v.y) * 0.5

    parent = bpy.data.objects.new(f"Prop_{model_name}", None)
    bpy.context.collection.objects.link(parent)
    for o in imported:
        if o.parent is None:
            o.parent = parent
            o.location = (o.location.x - cx, o.location.y - cy, o.location.z - min_v.z)

    parent.scale = (scale, scale, scale)
    parent.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    parent.location = (loc[0], loc[1], ground_z)

    # Replace plaid/checked fabric image textures on imported furniture with plain modern boucle/linen colors
    for m in meshes:
        for slot in m.material_slots:
            mat = slot.material
            if not mat or not mat.use_nodes:
                continue
            nt = mat.node_tree
            for node in list(nt.nodes):
                if node.type == "TEX_IMAGE" and node.image and "fabric" in node.image.name.lower():
                    for link in list(node.outputs["Color"].links):
                        sock = link.to_socket
                        nt.links.remove(link)
                        if sock.name == "Base Color":
                            sock.default_value = (0.62, 0.58, 0.52, 1.0)
                    node.mute = True

    # Decimate heavy meshes for fast real-time WebGL performance
    for m in meshes:
        poly_count = len(m.data.polygons)
        if poly_count > max_tris:
            ratio = max(0.12, min(0.85, max_tris / float(poly_count)))
            mod = m.modifiers.new(name="Decimate", type="DECIMATE")
            mod.ratio = ratio
            bpy.context.view_layer.objects.active = m
            bpy.ops.object.modifier_apply(modifier=mod.name)
    return parent


def place_potted_plant(model_name, loc, rot_z_deg, total_height, mats, pot_style="ceramic", ground_z=0.0):
    pot_h = max(0.32, total_height * 0.25)
    pot_r = pot_h * 0.44
    pot_mat = mats["ceramic_pot"] if pot_style == "ceramic" else mats["concrete_pot"]
    add_cyl(f"Pot_{model_name}", (loc[0], loc[1], ground_z + pot_h * 0.5), pot_r, pot_h, pot_mat, 20)
    add_cyl(f"Soil_{model_name}", (loc[0], loc[1], ground_z + pot_h - 0.025), pot_r * 0.88, 0.03, mats["soil"], 16)
    place_gltf(model_name, loc, rot_z_deg=rot_z_deg, target_height=total_height - pot_h * 0.72, ground_z=ground_z + pot_h * 0.78, max_tris=1800)


def add_modern_sofa(prefix, loc, rot_z_deg, mats, fabric_key="sofa_cream", l_shape=True, ground_z=0.0):
    # Clean contemporary architectural sectional sofa (zero Chesterfield/antique!)
    parent = bpy.data.objects.new(f"Sofa_{prefix}", None)
    bpy.context.collection.objects.link(parent)
    parent.location = (loc[0], loc[1], ground_z)
    parent.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    fmat = mats[fabric_key]
    parts = [
        ("Base", (0.0, 0.0, 0.14), (2.75, 0.96, 0.16), fmat),
        ("Seat1", (-0.86, 0.04, 0.31), (0.86, 0.84, 0.20), fmat),
        ("Seat2", (0.0, 0.04, 0.31), (0.86, 0.84, 0.20), fmat),
        ("Seat3", (0.86, 0.04, 0.31), (0.86, 0.84, 0.20), fmat),
        ("Back", (0.0, -0.39, 0.54), (2.75, 0.18, 0.56), fmat),
        ("ArmL", (-1.31, 0.0, 0.42), (0.16, 0.96, 0.42), fmat),
        ("ArmR", (1.31, 0.0, 0.42), (0.16, 0.96, 0.42), fmat),
        ("Pil1", (-0.95, -0.22, 0.56), (0.46, 0.14, 0.36), mats["pillow_sage"]),
        ("Pil2", (0.92, -0.22, 0.56), (0.46, 0.14, 0.36), mats["pillow_terracotta"]),
    ]
    if l_shape:
        parts.append(("ChaiseBase", (-0.92, 0.82, 0.14), (0.92, 0.88, 0.16), fmat))
        parts.append(("ChaiseSeat", (-0.92, 0.82, 0.31), (0.86, 0.86, 0.20), fmat))
    for pname, ploc, psize, pmat in parts:
        o = add_box(f"{prefix}_{pname}", ploc, psize, pmat)
        o.parent = parent
    return parent


def add_modern_bed(prefix, loc, rot_z_deg, mats, ground_z=0.0):
    parent = bpy.data.objects.new(f"Bed_{prefix}", None)
    bpy.context.collection.objects.link(parent)
    parent.location = (loc[0], loc[1], ground_z)
    parent.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    parts = [
        ("Frame", (0.0, 0.0, 0.18), (1.96, 2.16, 0.26), mats["sofa_taupe"]),
        ("Mattress", (0.0, 0.02, 0.42), (1.84, 2.04, 0.24), mats["bed_linen"]),
        ("Duvet", (0.0, 0.24, 0.48), (1.88, 1.56, 0.16), mats["sofa_cream"]),
        ("Throw", (0.0, 0.78, 0.52), (1.90, 0.46, 0.10), mats["pillow_sage"]),
        ("Headboard", (0.0, -1.04, 0.68), (2.25, 0.12, 1.12), mats["sofa_taupe"]),
        ("PillowL", (-0.46, -0.74, 0.62), (0.72, 0.38, 0.18), mats["white_matte"]),
        ("PillowR", (0.46, -0.74, 0.62), (0.72, 0.38, 0.18), mats["white_matte"]),
    ]
    for pname, ploc, psize, pmat in parts:
        o = add_box(f"{prefix}_{pname}", ploc, psize, pmat)
        o.parent = parent
    return parent


def add_rug(prefix, loc, w, d, mats, bake_list, ground_z=0.0):
    add_box(f"{prefix}_Border", (loc[0], loc[1], ground_z + 0.008), (w, d, 0.014), mats["rug_border"], bake_list)
    add_box(f"{prefix}_Inner", (loc[0], loc[1], ground_z + 0.012), (w - 0.18, d - 0.18, 0.012), mats["rug_wool"], bake_list)


def add_slat_wall(prefix, x_pos, y_start, y_end, height, mats, bake_list, face_axis="X", ground_z=0.0):
    count = int(abs(y_end - y_start) / 0.14)
    for i in range(count):
        pos = min(y_start, y_end) + 0.07 + i * 0.14
        if face_axis == "X":
            add_box(f"{prefix}_{i}", (x_pos, pos, ground_z + height * 0.5), (0.05, 0.06, height - 0.08), mats["slat_oak"], bake_list)
        else:
            add_box(f"{prefix}_{i}", (pos, x_pos, ground_z + height * 0.5), (0.06, 0.05, height - 0.08), mats["slat_oak"], bake_list)


def add_panoramic_glazing(prefix, y_pos, x_min, x_max, height, mats, open_portal=None, ground_z=0.0):
    # Top & bottom anthracite aluminum tracks
    w = x_max - x_min
    cx = (x_min + x_max) * 0.5
    add_box(f"{prefix}_Top", (cx, y_pos, ground_z + height - 0.05), (w, 0.12, 0.10), mats["dark_metal"])
    add_box(f"{prefix}_Bot", (cx, y_pos, ground_z + 0.02), (w, 0.12, 0.04), mats["dark_metal"])

    # Mullions & glass panels (leaving open_portal clear so users walk straight out!)
    panels = 4
    pw = w / panels
    for i in range(panels + 1):
        mx = x_min + i * pw
        if open_portal and open_portal[0] < mx < open_portal[1]:
            continue
        add_box(f"{prefix}_Mul_{i}", (mx, y_pos, ground_z + height * 0.5), (0.065, 0.11, height), mats["dark_metal"])

    for i in range(panels):
        px0 = x_min + i * pw
        px1 = px0 + pw
        pm = (px0 + px1) * 0.5
        if open_portal and not (px1 <= open_portal[0] + 0.05 or px0 >= open_portal[1] - 0.05):
            continue
        add_box(f"{prefix}_Glass_{i}", (pm, y_pos, ground_z + height * 0.5), (pw - 0.06, 0.02, height - 0.12), mats["glass"])


def add_apartment_door(prefix, loc, rot_z_deg, mats, bake_list, ground_z=0.0):
    parent = bpy.data.objects.new(f"Door_{prefix}", None)
    bpy.context.collection.objects.link(parent)
    parent.location = (loc[0], loc[1], ground_z)
    parent.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    frame = add_box(f"{prefix}_Frame", (0.0, 0.0, 1.12), (1.16, 0.16, 2.24), mats["dark_metal"])
    leaf = add_box(f"{prefix}_Leaf", (0.0, 0.0, 1.09), (1.02, 0.07, 2.18), mats["walnut"], bake_list)
    handle = add_box(f"{prefix}_Handle", (0.38, 0.07, 1.05), (0.16, 0.05, 0.03), mats["brass"])
    for o in (frame, leaf, handle):
        o.parent = parent


def bake_architecture_lightmap(bake_objs, area_id):
    # Bake Cycles GI (direct + indirect, no base color) for ALL opaque meshes (architecture + furniture + props)
    # into one shared lightmap atlas. Original objects stay separate; the baked result is stored per-corner
    # in a FLOAT_COLOR attribute "LM" and later transferred to TEXCOORD_1 + a tiny white baseColor texture
    # in the GLB so three.js renders it as a light map (material.map stays the albedo).
    skip_mats = {"Mat_Glass", "Mat_Mirror"}
    sources = []
    for o in bpy.context.scene.objects:
        if o.type != "MESH" or len(o.data.polygons) == 0:
            continue
        names = {m.name.split(".")[0] for m in o.data.materials if m}
        if names & skip_mats:
            continue
        sources.append(o)

    depsgraph = bpy.context.evaluated_depsgraph_get()
    dup_map = {}
    for o in sources:
        eval_obj = o.evaluated_get(depsgraph)
        me = bpy.data.meshes.new_from_object(eval_obj, preserve_all_data_layers=True, depsgraph=depsgraph)
        d = bpy.data.objects.new("BAKE_" + o.name, me)
        d.matrix_world = o.matrix_world.copy()
        bpy.context.collection.objects.link(d)
        dup_map[d] = o

    bpy.ops.object.select_all(action="DESELECT")
    dups = list(dup_map.keys())
    for d in dups:
        d.select_set(True)
    bpy.context.view_layer.objects.active = dups[0]
    bpy.ops.object.join()
    atlas = bpy.context.view_layer.objects.active
    atlas.name = f"LMAtlas_{area_id}"
    # bake duplicates must not shadow the originals: hide originals from render while baking
    for o in sources:
        o.hide_render = True

    lm_uv = atlas.data.uv_layers.new(name="LightMap")
    atlas.data.uv_layers.active = lm_uv
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66.0), island_margin=0.004, area_weight=1.0)
    bpy.ops.object.mode_set(mode="OBJECT")

    size = 2048
    lm_img = bpy.data.images.new(f"LM_{area_id}", width=size, height=size, alpha=False, float_buffer=True)
    temp_nodes = []
    for mat in atlas.data.materials:
        if not mat:
            continue
        if not mat.use_nodes:
            mat.use_nodes = True
        nt = mat.node_tree
        img_node = nt.nodes.new("ShaderNodeTexImage")
        img_node.image = lm_img
        img_node.select = True
        nt.nodes.active = img_node
        temp_nodes.append((nt, img_node))

    bpy.ops.object.select_all(action="DESELECT")
    atlas.select_set(True)
    bpy.context.view_layer.objects.active = atlas

    bpy.context.scene.cycles.bake_type = "DIFFUSE"
    bpy.context.scene.render.bake.use_pass_direct = True
    bpy.context.scene.render.bake.use_pass_indirect = True
    bpy.context.scene.render.bake.use_pass_color = False
    bpy.context.scene.render.bake.margin = 8

    print(f"[BAKE] Baking Cycles GI lightmap for {area_id} ({size}x{size}, {len(sources)} objects)...")
    bpy.ops.object.bake(type="DIFFUSE")

    # Normalize exposure: scale so the 99.5th percentile luminance maps to ~0.92 (stored sRGB-encoded)
    W, H = lm_img.size
    import numpy as np
    arr = np.empty(W * H * 4, dtype=np.float32)
    lm_img.pixels.foreach_get(arr)
    arr = arr.reshape(-1, 4)
    lum = 0.2126 * arr[:, 0] + 0.7152 * arr[:, 1] + 0.0722 * arr[:, 2]
    p995 = float(np.percentile(lum, 99.5))
    norm = 0.92 / max(p995, 1e-4)
    rgb = np.clip(arr[:, :3] * norm, 0.0, 1.0)
    # slight contrast curve to deepen contact shadows
    rgb = np.power(rgb, 1.45)
    srgb = np.where(rgb <= 0.0031308, rgb * 12.92, 1.055 * np.power(rgb, 1 / 2.4) - 0.055)
    arr[:, :3] = srgb
    arr[:, 3] = 1.0
    lm_img.pixels.foreach_set(arr.reshape(-1))
    print(f"[BAKE] {area_id}: p99.5 luminance {p995:.3f}, normalization {norm:.3f}")

    # Bake ambient occlusion and multiply it in (squared) so contact shadows under furniture and in corners read clearly
    ao_img = bpy.data.images.new(f"AO_{area_id}", width=size, height=size, alpha=False, float_buffer=True)
    for nt, node in temp_nodes:
        node.image = ao_img
    bpy.context.scene.cycles.bake_type = "AO"
    prev_dist = bpy.context.scene.world.light_settings.distance if bpy.context.scene.world else 10
    if bpy.context.scene.world:
        bpy.context.scene.world.light_settings.distance = 1.6
    bpy.ops.object.bake(type="AO")
    ao = np.empty(W * H * 4, dtype=np.float32)
    ao_img.pixels.foreach_get(ao)
    ao = ao.reshape(-1, 4)
    ao_l = np.clip(0.2126 * ao[:, 0] + 0.7152 * ao[:, 1] + 0.0722 * ao[:, 2], 0.0, 1.0)
    # AO bake output is linear; ignore empty background
    ao_l = np.where(lum <= 1e-5, 1.0, ao_l)
    ao_factor = np.clip(0.28 + 0.72 * np.power(ao_l, 1.3), 0.0, 1.0)
    lin = np.clip(arr[:, :3], 0.0, 1.0)
    lin = np.where(lin <= 0.04045, lin / 12.92, np.power((lin + 0.055) / 1.055, 2.4))
    lin = lin * ao_factor[:, None]
    arr[:, :3] = np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1 / 2.4) - 0.055)
    lm_img.pixels.foreach_set(arr.reshape(-1))
    print(f"[BAKE] {area_id}: AO multiplied, mean AO {float(ao_l.mean()):.3f}")

    for nt, node in temp_nodes:
        nt.nodes.remove(node)

    # Replace the source objects by the baked atlas mesh (carries UVMap + LightMap UVs and all material slots)
    for o in sources:
        bpy.data.objects.remove(o, do_unlink=True)
    atlas.name = f"LightmapAtlas_{area_id}"
    if "UVMap" in atlas.data.uv_layers:
        atlas.data.uv_layers.active = atlas.data.uv_layers["UVMap"]
    atlas.data.uv_layers["UVMap"].active_render = True

    bpy.context.scene.render.image_settings.file_format = "JPEG"
    bpy.context.scene.render.image_settings.quality = 88
    desk = os.path.join(OUT_DIR, f"{area_id}_lm.jpg")
    lm_img.filepath_raw = desk
    lm_img.file_format = "JPEG"
    lm_img.save_render(desk)
    try:
        from PIL import Image
        im = Image.open(desk).convert("RGB")
        im.resize((1024, 1024), Image.LANCZOS).save(os.path.join(OUT_DIR, f"{area_id}_lm_mob.jpg"), "JPEG", quality=84, optimize=True)
        im.save(desk, "JPEG", quality=86, optimize=True)
    except Exception as e:
        print("PIL lightmap note:", e)
    return atlas


def export_glb(area_id):
    out_glb = os.path.join(OUT_DIR, f"{area_id}.glb")
    # Downscale all packed textures before export so GLBs stay lean (~1.5-2.5 MB each!)
    bpy.ops.export_scene.gltf(
        filepath=out_glb,
        export_format="GLB",
        export_draco_mesh_compression_enable=True,
        export_draco_mesh_compression_level=6,
        export_image_format="JPEG",
        export_image_quality=80,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_lights=False,
        export_cameras=False,
    )
    size_mb = os.path.getsize(out_glb) / (1024 * 1024)
    print(f"[EXPORT] {out_glb} ({size_mb:.2f} MB)")


def to_three(x, y, z):
    # Blender (X, Y, Z) -> glTF/Three.js (X, Z, -Y)
    return {"x": round(x, 3), "y": round(z, 3), "z": round(-y, 3)}


def box_to_three_bounds(x0, x1, y0, y1, floor_z=0.0):
    return {
        "minX": round(min(x0, x1), 3),
        "maxX": round(max(x0, x1), 3),
        "minZ": round(min(-y0, -y1), 3),
        "maxZ": round(max(-y0, -y1), 3),
        "floorY": round(floor_z, 3),
    }


def build_common():
    scene = clear_scene()
    setup_world_hdri(scene, strength=0.55, rot_z_deg=18)
    mats = create_materials()
    bake = []

    # 3 floors: Z = 0.0 (EG Foyer), 3.2 (1. OG), 6.4 (Penthouse), roof at 9.6
    # Outer shaft walls (X: -4.2..+4.2, Y: -3.2..+4.6)
    add_box("Wall_North", (0.0, -3.28, 4.8), (8.6, 0.16, 9.6), mats["plaster"], bake)
    add_box("Wall_West", (-4.28, 0.7, 4.8), (0.16, 8.0, 9.6), mats["plaster"], bake)
    add_box("Wall_East", (4.28, 0.7, 4.8), (0.16, 8.0, 9.6), mats["plaster"], bake)
    # South wall above ground entrance glazing (upper floors have panoramic stairwell glazing too!)
    add_panoramic_glazing("Foyer_SouthGlass_EG", 4.6, -4.1, 4.1, 3.05, mats, ground_z=0.0)
    add_panoramic_glazing("Foyer_SouthGlass_OG1", 4.6, -4.1, 4.1, 3.05, mats, ground_z=3.2)
    add_panoramic_glazing("Foyer_SouthGlass_PH", 4.6, -4.1, 4.1, 3.05, mats, ground_z=6.4)
    # Spandrel bands between floors
    add_box("Spandrel_1", (0.0, 4.6, 3.15), (8.4, 0.22, 0.26), mats["plaster"], bake)
    add_box("Spandrel_2", (0.0, 4.6, 6.35), (8.4, 0.22, 0.26), mats["plaster"], bake)

    # Skylight roof above Penthouse Podest (bright central glass skylight!)
    add_box("Roof_North", (0.0, -2.0, 9.65), (8.6, 2.4, 0.16), mats["ceiling"], bake)
    add_box("Roof_South", (0.0, 3.3, 9.65), (8.6, 2.6, 0.16), mats["ceiling"], bake)
    add_box("Roof_Skylight", (0.0, 0.6, 9.68), (5.2, 3.0, 0.04), mats["glass"])

    # Floor slabs:
    # Ground floor full slab (X: -4.2..4.2, Y: -3.2..4.6)
    add_box("Floor_EG", (0.0, 0.7, -0.06), (8.4, 7.8, 0.12), mats["travertine"], bake)
    # 1. OG & Penthouse landings on East/South side (leaving stairwell void X: -4.2..-1.1, Y: -3.2..+2.0 open!)
    for idx, z0 in [(1, 3.2), (2, 6.4)]:
        add_box(f"Landing_Main_{idx}", (1.55, 0.7, z0 - 0.08), (5.3, 7.8, 0.16), mats["travertine"], bake)
        add_box(f"Landing_South_{idx}", (-2.65, 3.3, z0 - 0.08), (3.1, 2.6, 0.16), mats["travertine"], bake)
        # Glass safety railing along stairwell edge (X = -1.1, Y = -3.0..+2.0)
        add_box(f"Rail_Glass_{idx}", (-1.12, -0.5, z0 + 0.52), (0.03, 4.9, 1.04), mats["glass"])
        add_box(f"Rail_Top_{idx}", (-1.12, -0.5, z0 + 1.05), (0.06, 4.94, 0.04), mats["dark_metal"])
        # Warm recessed LED cove strip
        add_box(f"Cove_{idx}", (1.5, 0.5, z0 + 3.08), (4.2, 0.08, 0.04), mats["led_warm"])

    add_box("Cove_EG", (1.5, 0.5, 3.06), (4.2, 0.08, 0.04), mats["led_warm"])

    # Walkable 2-flight U-turn oak staircases (EG->1.OG and 1.OG->PH)
    for f_idx, z_start in [(0, 0.0), (1, 3.2)]:
        # Flight A: X in [-3.9..-2.6], Y goes +2.0 -> -1.8, Z rises z_start -> z_start + 1.6 (10 steps)
        n_steps = 10
        for s in range(n_steps):
            frac = (s + 0.5) / n_steps
            sy = 2.0 - frac * 3.8
            sz = z_start + (s + 1) * (1.6 / n_steps)
            add_box(f"StepA_{f_idx}_{s}", (-3.25, sy, sz - 0.05), (1.3, 0.40, 0.10), mats["oak_floor"], bake)
        # Mid-landing: X in [-4.0..-1.1], Y in [-3.1..-1.8], Z = z_start + 1.6
        add_box(f"MidLand_{f_idx}", (-2.55, -2.45, z_start + 1.54), (2.9, 1.3, 0.12), mats["travertine"], bake)
        # Flight B: X in [-2.4..-1.15], Y goes -1.8 -> +2.0, Z rises z_start + 1.6 -> z_start + 3.2 (10 steps)
        for s in range(n_steps):
            frac = (s + 0.5) / n_steps
            sy = -1.8 + frac * 3.8
            sz = z_start + 1.6 + (s + 1) * (1.6 / n_steps)
            add_box(f"StepB_{f_idx}_{s}", (-1.78, sy, sz - 0.05), (1.25, 0.40, 0.10), mats["oak_floor"], bake)
        # Central stair stringer divider wall
        add_box(f"StairDivider_{f_idx}", (-2.52, 0.1, z_start + 1.6), (0.14, 3.8, 3.2), mats["plaster_warm"], bake)

    # Oak slat feature wall + brass mailboxes in EG Foyer
    add_slat_wall("Foyer_Slats", 4.18, 2.2, 4.1, 2.95, mats, bake, face_axis="X", ground_z=0.0)
    add_box("Mailboxes_Body", (4.06, 3.15, 1.35), (0.24, 1.15, 0.72), mats["dark_metal"], bake)
    for m in range(3):
        add_box(f"Mailbox_Plate_{m}", (3.93, 2.78 + m * 0.36, 1.35), (0.02, 0.30, 0.52), mats["brass"])

    # Elevator stainless-steel doors on all 3 floors (North wall, X = +1.8)
    for idx, z0 in [(0, 0.0), (1, 3.2), (2, 6.4)]:
        add_box(f"ElevFrame_{idx}", (1.8, -3.16, z0 + 1.15), (1.35, 0.12, 2.30), mats["dark_metal"])
        add_box(f"ElevDoorL_{idx}", (1.48, -3.12, z0 + 1.10), (0.58, 0.04, 2.18), mats["steel"])
        add_box(f"ElevDoorR_{idx}", (2.12, -3.12, z0 + 1.10), (0.58, 0.04, 2.18), mats["steel"])
        # Apartment doors on East wall (X = +4.2, Y = 0.4)
        add_apartment_door(f"AptDoor_WE{idx+1}", (4.18, 0.4, 0.0), 90.0, mats, bake, ground_z=z0)
        # Potted plant on each landing
        place_potted_plant("pachira_aquatica_01", (3.55, -2.4, 0.0), 30 + idx * 40, 1.65, mats, "ceramic", ground_z=z0)

    # Interior area lights + warm sun
    add_sun_light("Sun_Common", (46, 0, -25), 5.5)
    for z0 in (0.0, 3.2, 6.4):
        add_area_light(f"Fill_Floor_{z0}", (1.2, 1.2, z0 + 2.85), (0, 0, 0), 160, 2.8, 2.8, (1.0, 0.94, 0.86))
        add_area_light(f"Win_Floor_{z0}", (0.0, 4.2, z0 + 1.6), (-90, 0, 0), 220, 6.0, 2.4, (0.95, 0.97, 1.0))

    bake_architecture_lightmap(bake, "common")
    export_glb("common")

    return {
        "glb": "./models/common.glb",
        "lightmapDesktop": "./models/common_lm.jpg",
        "lightmapMobile": "./models/common_lm_mob.jpg",
        "walkZones": [
            # EG Foyer
            box_to_three_bounds(-3.9, 3.9, -2.9, 4.2, 0.0),
            # Mid-landing 1
            box_to_three_bounds(-3.9, -1.2, -3.0, -1.8, 1.6),
            # 1. OG Landing
            box_to_three_bounds(-1.0, 3.9, -2.9, 4.2, 3.2),
            box_to_three_bounds(-3.9, -1.0, 2.0, 4.2, 3.2),
            # Mid-landing 2
            box_to_three_bounds(-3.9, -1.2, -3.0, -1.8, 4.8),
            # Penthouse Landing
            box_to_three_bounds(-1.0, 3.9, -2.9, 4.2, 6.4),
            box_to_three_bounds(-3.9, -1.0, 2.0, 4.2, 6.4),
        ],
        "stairRamps": [
            # Flight 1A (EG -> Mid 1): Blender Y +2.0 -> -1.8 => Three Z -2.0 -> +1.8
            {"minX": -3.9, "maxX": -2.6, "minZ": -2.0, "maxZ": 1.8, "zStart": -2.0, "zEnd": 1.8, "yStart": 0.0, "yEnd": 1.6},
            # Flight 1B (Mid 1 -> 1. OG): Blender Y -1.8 -> +2.0 => Three Z +1.8 -> -2.0
            {"minX": -2.4, "maxX": -1.15, "minZ": -2.0, "maxZ": 1.8, "zStart": 1.8, "zEnd": -2.0, "yStart": 1.6, "yEnd": 3.2},
            # Flight 2A (1. OG -> Mid 2)
            {"minX": -3.9, "maxX": -2.6, "minZ": -2.0, "maxZ": 1.8, "zStart": -2.0, "zEnd": 1.8, "yStart": 3.2, "yEnd": 4.8},
            # Flight 2B (Mid 2 -> Penthouse)
            {"minX": -2.4, "maxX": -1.15, "minZ": -2.0, "maxZ": 1.8, "zStart": 1.8, "zEnd": -2.0, "yStart": 4.8, "yEnd": 6.4},
        ],
        "obstacles": [
            # Stair central divider wall
            {"minX": -2.62, "maxX": -2.42, "minZ": -1.85, "maxZ": 1.85, "minY": 0.0, "maxY": 6.5},
        ],
        "rooms": {
            "foyer_eg": {**to_three(0.6, 2.6, 0.0), "yaw": 0.45, "pitch": -0.02},
            "stairs_og1": {**to_three(1.0, 2.2, 3.2), "yaw": -0.65, "pitch": -0.03},
            "stairs_ph": {**to_three(1.0, 2.2, 6.4), "yaw": -0.65, "pitch": -0.03},
        },
        "portals": [
            {"id": "p_enter_we1", "label": "WE 01 betreten (EG)", "targetArea": "we1", "targetRoom": "we1_living", **to_three(3.85, 0.4, 1.35)},
            {"id": "p_enter_we2", "label": "WE 02 betreten (1. OG)", "targetArea": "we2", "targetRoom": "we2_living", **to_three(3.85, 0.4, 4.55)},
            {"id": "p_enter_we3", "label": "WE 03 betreten (Penthouse)", "targetArea": "we3", "targetRoom": "we3_living", **to_three(3.85, 0.4, 7.75)},
            {"id": "p_stairs_up_og1", "label": "Treppe hoch · 1. OG", "targetArea": "common", "targetRoom": "stairs_og1", **to_three(-3.2, 1.2, 0.9)},
            {"id": "p_stairs_up_ph", "label": "Treppe hoch · Penthouse", "targetArea": "common", "targetRoom": "stairs_ph", **to_three(-3.2, 1.2, 4.1)},
            {"id": "p_stairs_down_eg", "label": "Treppe runter · Foyer EG", "targetArea": "common", "targetRoom": "foyer_eg", **to_three(-1.8, 1.5, 3.9)},
        ],
    }


def build_we1():
    scene = clear_scene()
    setup_world_hdri(scene, strength=0.6, rot_z_deg=20)
    mats = create_materials()
    bake = []
    H = 2.85

    # Floors: Main living/kitchen (X:-5.4..5.4, Y:-3.4..3.6), Bedroom (X:-5.4..-0.6, Y:-7.4..-3.4), Terrace (X:-5.4..5.4, Y:3.6..7.6)
    add_box("Floor_Main", (0.0, 0.1, -0.05), (10.8, 7.0, 0.10), mats["oak_floor"], bake)
    add_box("Floor_Bed", (-3.0, -5.4, -0.05), (4.8, 4.0, 0.10), mats["oak_floor"], bake)
    add_box("Floor_Terrace", (0.0, 5.6, -0.07), (10.8, 4.0, 0.10), mats["deck_wood"], bake)

    # Ceilings
    add_box("Ceil_Main", (0.0, 0.1, H + 0.05), (10.8, 7.0, 0.10), mats["ceiling"], bake)
    add_box("Ceil_Bed", (-3.0, -5.4, H + 0.05), (4.8, 4.0, 0.10), mats["ceiling"], bake)
    # Recessed ceiling LED curtain cove along South window
    add_box("Cove_South", (0.0, 3.35, H - 0.03), (10.2, 0.12, 0.05), mats["led_warm"])

    # Perimeter Walls
    add_box("Wall_West_Main", (-5.48, 0.1, H * 0.5), (0.16, 7.0, H), mats["plaster"], bake)
    add_box("Wall_East_Main", (5.48, 0.1, H * 0.5), (0.16, 7.0, H), mats["plaster"], bake)
    # North wall with 1.5m open doorway to bedroom (X: -2.2..-0.7)
    add_box("Wall_North_L", (-3.85, -3.46, H * 0.5), (3.3, 0.14, H), mats["plaster"], bake)
    add_box("Wall_North_R", (2.35, -3.46, H * 0.5), (6.3, 0.14, H), mats["plaster"], bake)
    add_box("Wall_North_Lintel", (-1.45, -3.46, H - 0.28), (1.55, 0.14, 0.56), mats["plaster"], bake)

    # Bedroom walls
    add_box("Wall_Bed_N", (-3.0, -7.48, H * 0.5), (4.96, 0.16, H), mats["plaster_warm"], bake)
    add_box("Wall_Bed_E", (-0.54, -5.4, H * 0.5), (0.14, 4.1, H), mats["plaster"], bake)
    add_box("Wall_Bed_W_L", (-5.48, -6.7, H * 0.5), (0.16, 1.5, H), mats["plaster"], bake)
    add_box("Wall_Bed_W_R", (-5.48, -4.1, H * 0.5), (0.16, 1.4, H), mats["plaster"], bake)
    add_box("Wall_Bed_Win", (-5.48, -5.4, H * 0.5), (0.04, 1.3, H - 0.4), mats["glass"])

    # South panoramic glazing with open 2.6m sliding-glass portal (X: -1.3..+1.3) to walk onto Terrace!
    add_panoramic_glazing("WE1_SouthGlass", 3.6, -5.4, 5.4, H, mats, open_portal=(-1.3, 1.3))

    # Terrace pergola (anthracite steel posts + cedar slats)
    for px in (-5.0, 5.0):
        add_box(f"PergPost_{px}", (px, 7.35, H * 0.5), (0.14, 0.14, H), mats["dark_metal"])
    add_box("PergBeam", (0.0, 7.35, H - 0.08), (10.2, 0.16, 0.16), mats["dark_metal"])
    for i in range(9):
        add_box(f"PergSlat_{i}", (0.0, 4.0 + i * 0.40, H + 0.02), (9.9, 0.09, 0.08), mats["slat_oak"], bake)

    # Architectural oak wood-slat feature wall on West living wall
    add_slat_wall("WE1_Slats", -5.36, -2.0, 2.4, H, mats, bake, face_axis="X")
    # Apartment entrance door back to Foyer EG
    add_apartment_door("WE1_ExitDoor", (1.2, -3.38, 0.0), 0.0, mats, bake)

    # Living Area Furniture (modern only, potted indoor plants!)
    add_rug("WE1_Rug", (-2.6, 0.4, 0.0), 3.9, 2.9, mats, bake)
    add_modern_sofa("WE1_Sofa", (-3.1, -0.5, 0.0), 0.0, mats, "sofa_cream", l_shape=True)
    place_gltf("modern_coffee_table_01", (-2.4, 1.05, 0.0), rot_z_deg=0, target_height=0.40, max_tris=1800)
    place_gltf("mid_century_lounge_chair", (-0.6, 0.85, 0.0), rot_z_deg=-135, target_height=0.84, max_tris=2000)
    place_gltf("dining_table", (-2.2, -2.35, 0.0), rot_z_deg=0, target_height=0.76, max_tris=1800)
    for cx, cy, cr in [(-2.6, -1.75, 180), (-1.8, -1.75, 180), (-2.6, -2.95, 0), (-1.8, -2.95, 0)]:
        place_gltf("dining_chair_02", (cx, cy, 0.0), rot_z_deg=cr, target_height=0.84, max_tris=1200)
    # Brass linear pendant over dining
    add_box("Pendant_Bar", (-2.2, -2.35, 2.02), (1.35, 0.05, 0.05), mats["brass"])
    add_box("Pendant_Glow", (-2.2, -2.35, 1.99), (1.28, 0.03, 0.02), mats["led_warm"])

    # Open Designer Kitchen (East zone X: +1.8..+5.4)
    add_box("Kitchen_TallWall", (5.05, 0.0, H * 0.5), (0.68, 5.2, H - 0.04), mats["walnut"], bake)
    add_box("Kitchen_Oven", (4.69, 0.6, 1.25), (0.04, 0.62, 0.62), mats["dark_metal"])
    add_box("Kitchen_WineNiche", (4.72, -1.35, 1.45), (0.12, 0.86, 1.85), mats["wine_glow"])
    add_box("Kitchen_IslandBase", (3.15, 0.2, 0.45), (1.05, 2.85, 0.90), mats["dark_stone"], bake)
    add_box("Kitchen_IslandTop", (3.15, 0.2, 0.92), (1.12, 2.92, 0.05), mats["light_marble"], bake)
    for by in (-0.65, 0.2, 1.05):
        place_gltf("bar_chair_round_01", (2.25, by, 0.0), rot_z_deg=90, target_height=0.72, max_tris=1200)

    # Potted indoor plants (ALL in modern ceramic/concrete planters!)
    place_potted_plant("pachira_aquatica_01", (-4.75, 2.85, 0.0), 25, 1.78, mats, "ceramic")
    place_potted_plant("calathea_orbifolia_01", (4.45, 2.85, 0.0), -35, 0.98, mats, "concrete")

    # Master Bedroom Furniture
    add_modern_bed("WE1_Bed", (-3.1, -6.15, 0.0), 0.0, mats)
    place_gltf("side_table_01", (-4.45, -6.85, 0.0), rot_z_deg=0, target_height=0.52, max_tris=1200)
    place_gltf("side_table_01", (-1.75, -6.85, 0.0), rot_z_deg=0, target_height=0.52, max_tris=1200)
    add_box("Bed_Wardrobe", (-0.88, -5.4, H * 0.5), (0.58, 3.2, H - 0.06), mats["white_matte"], bake)
    place_potted_plant("pachira_aquatica_01", (-4.85, -4.1, 0.0), 45, 1.55, mats, "ceramic")

    # Garden Terrace Furniture
    place_gltf("outdoor_table_chair_set_01", (-2.2, 5.7, 0.0), rot_z_deg=15, target_height=0.78, max_tris=2200)
    place_potted_plant("pachira_aquatica_01", (4.5, 6.7, 0.0), -20, 1.55, mats, "concrete")
    place_potted_plant("calathea_orbifolia_01", (-4.7, 6.7, 0.0), 30, 1.05, mats, "concrete")

    # Lights for Cycles GI lightmap bake
    add_sun_light("Sun_WE1", (44, 0, -28), 6.0)
    add_area_light("Sky_South", (0.0, 4.1, 1.5), (-90, 0, 0), 70, 9.6, 2.5, (0.95, 0.97, 1.0))
    add_area_light("Warm_Living", (-2.5, 0.3, H - 0.12), (0, 0, 0), 140, 3.5, 2.8, (1.0, 0.93, 0.82))
    add_area_light("Warm_Kitchen", (3.2, 0.2, H - 0.12), (0, 0, 0), 140, 2.5, 3.2, (1.0, 0.94, 0.85))
    add_area_light("Warm_Bed", (-3.0, -5.4, H - 0.12), (0, 0, 0), 110, 2.8, 2.6, (1.0, 0.91, 0.80))

    bake_architecture_lightmap(bake, "we1")
    export_glb("we1")

    return {
        "glb": "./models/we1.glb",
        "lightmapDesktop": "./models/we1_lm.jpg",
        "lightmapMobile": "./models/we1_lm_mob.jpg",
        "walkZones": [
            box_to_three_bounds(-5.1, 5.1, -3.1, 3.35, 0.0),
            # Open sliding-glass portal connecting Living -> Terrace
            box_to_three_bounds(-1.15, 1.15, 3.2, 4.0, 0.0),
            box_to_three_bounds(-5.1, 5.1, 3.85, 7.25, 0.0),
            # Open doorway connecting Living -> Bedroom
            box_to_three_bounds(-2.05, -0.85, -3.8, -3.0, 0.0),
            box_to_three_bounds(-5.1, -1.3, -7.1, -3.7, 0.0),
        ],
        "stairRamps": [],
        "obstacles": [
            # Sofa & coffee table
            {"minX": -4.55, "maxX": -1.65, "minZ": -1.35, "maxZ": 1.05, "minY": 0.0, "maxY": 1.2},
            # Kitchen island
            {"minX": 2.45, "maxX": 3.85, "minZ": -1.75, "maxZ": 1.35, "minY": 0.0, "maxY": 1.2},
            # Kitchen tall cabinetry
            {"minX": 4.55, "maxX": 5.4, "minZ": -2.7, "maxZ": 2.7, "minY": 0.0, "maxY": 2.8},
            # Bedroom king bed
            {"minX": -4.15, "maxX": -2.05, "minZ": 5.0, "maxZ": 7.25, "minY": 0.0, "maxY": 1.2},
        ],
        "rooms": {
            "we1_living": {**to_three(0.4, 1.8, 0.0), "yaw": 0.55, "pitch": -0.02},
            "we1_kitchen": {**to_three(1.55, -0.2, 0.0), "yaw": -1.35, "pitch": -0.03},
            "we1_bedroom": {**to_three(-1.6, -4.3, 0.0), "yaw": 2.35, "pitch": -0.03},
            "we1_terrace": {**to_three(0.8, 5.8, 0.0), "yaw": 2.65, "pitch": -0.02},
        },
        "portals": [
            {"id": "p_we1_to_foyer", "label": "Zurück ins Foyer (EG)", "targetArea": "common", "targetRoom": "foyer_eg", **to_three(1.2, -3.2, 1.35)},
        ],
    }


def build_we2():
    scene = clear_scene()
    setup_world_hdri(scene, strength=0.6, rot_z_deg=35)
    mats = create_materials()
    bake = []
    H = 2.85

    # Floors: Living (X:-5.2..2.2, Y:-3.2..3.5), Spa Bath (X:2.2..5.4, Y:-3.2..3.5), Bedroom (X:-5.2..-0.4, Y:-7.2..-3.2), Balcony (X:-5.2..5.2, Y:3.5..6.4)
    add_box("Floor_Living", (-1.5, 0.15, -0.05), (7.4, 6.7, 0.10), mats["smoked_oak"], bake)
    add_box("Floor_Bath", (3.8, 0.15, -0.05), (3.2, 6.7, 0.10), mats["travertine"], bake)
    add_box("Floor_Bed", (-2.8, -5.2, -0.05), (4.8, 4.0, 0.10), mats["smoked_oak"], bake)
    add_box("Floor_Balc", (0.0, 4.95, -0.07), (10.4, 2.9, 0.10), mats["deck_wood"], bake)

    add_box("Ceil_Main", (0.1, 0.15, H + 0.05), (10.6, 6.7, 0.10), mats["ceiling"], bake)
    add_box("Ceil_Bed", (-2.8, -5.2, H + 0.05), (4.8, 4.0, 0.10), mats["ceiling"], bake)
    add_box("Cove_South", (-1.4, 3.28, H - 0.03), (7.0, 0.12, 0.05), mats["led_warm"])

    # Perimeter walls
    add_box("Wall_W", (-5.28, 0.15, H * 0.5), (0.16, 6.8, H), mats["plaster"], bake)
    add_box("Wall_E", (5.48, 0.15, H * 0.5), (0.16, 6.8, H), mats["travertine"], bake)
    # Partition between Living and Spa Bath with open 1.4m doorway (Y: -2.4..-1.0)
    add_box("Wall_BathPart_S", (2.2, 1.25, H * 0.5), (0.16, 4.5, H), mats["plaster_warm"], bake)
    add_box("Wall_BathPart_N", (2.2, -2.8, H * 0.5), (0.16, 0.85, H), mats["plaster_warm"], bake)
    add_box("Wall_BathPart_Lintel", (2.2, -1.7, H - 0.28), (0.16, 1.45, 0.56), mats["plaster_warm"], bake)

    # North wall with bedroom doorway (X: -2.2..-0.7)
    add_box("Wall_N_L", (-3.75, -3.26, H * 0.5), (3.0, 0.14, H), mats["plaster"], bake)
    add_box("Wall_N_R", (2.35, -3.26, H * 0.5), (6.3, 0.14, H), mats["plaster"], bake)
    add_box("Wall_N_Lintel", (-1.45, -3.26, H - 0.28), (1.55, 0.14, 0.56), mats["plaster"], bake)

    # Bedroom walls
    add_box("Wall_Bed_N", (-2.8, -7.28, H * 0.5), (4.96, 0.16, H), mats["plaster_warm"], bake)
    add_box("Wall_Bed_E", (-0.34, -5.2, H * 0.5), (0.14, 4.1, H), mats["plaster"], bake)
    add_box("Wall_Bed_W", (-5.28, -5.2, H * 0.5), (0.16, 4.1, H), mats["plaster"], bake)

    # South panoramic glazing with open sliding portal (X: -1.2..+1.2) to South Balcony
    add_panoramic_glazing("WE2_SouthGlass", 3.5, -5.2, 5.4, H, mats, open_portal=(-1.2, 1.2))
    # Balcony glass balustrade + cover roof
    add_box("Balc_Glass", (0.0, 6.35, 0.54), (10.3, 0.04, 1.08), mats["glass"])
    add_box("Balc_Rail", (0.0, 6.35, 1.10), (10.36, 0.06, 0.05), mats["dark_metal"])
    add_box("Balc_Roof", (0.0, 4.95, H + 0.06), (10.5, 3.0, 0.14), mats["plaster"], bake)

    # Fireplace feature wall on West living wall
    add_box("Fireplace_Body", (-4.88, 0.2, H * 0.5), (0.68, 2.3, H - 0.04), mats["travertine"], bake)
    add_box("Fireplace_Niche", (-4.53, 0.2, 0.68), (0.08, 1.45, 0.36), mats["dark_metal"])
    add_box("Fireplace_Flame", (-4.51, 0.2, 0.64), (0.04, 1.15, 0.14), mats["hearth"])
    add_apartment_door("WE2_ExitDoor", (0.9, -3.18, 0.0), 0.0, mats, bake)

    # Living Furniture
    add_rug("WE2_Rug", (-1.8, 0.3, 0.0), 3.6, 2.8, mats, bake)
    add_modern_sofa("WE2_Sofa", (-1.5, -0.3, 0.0), -90.0, mats, "sofa_taupe", l_shape=False)
    place_gltf("coffee_table_round_01", (-2.6, 0.4, 0.0), rot_z_deg=0, target_height=0.42, max_tris=1600)
    place_gltf("modern_arm_chair_01", (-2.6, 1.85, 0.0), rot_z_deg=155, target_height=0.82, max_tris=1800)
    place_gltf("modern_wooden_cabinet", (1.65, 1.2, 0.0), rot_z_deg=-90, target_height=0.82, max_tris=1600)
    place_potted_plant("pachira_aquatica_01", (-4.55, 2.75, 0.0), 20, 1.75, mats, "ceramic")
    place_potted_plant("calathea_orbifolia_01", (1.6, 2.8, 0.0), -40, 0.96, mats, "concrete")

    # Spa Bathroom (East zone X: 2.2..5.4)
    # Freestanding sculptural tub facing panoramic window
    add_cyl("Tub_L", (3.35, 2.1, 0.31), 0.42, 0.62, mats["white_matte"], 24, bake)
    add_cyl("Tub_R", (4.35, 2.1, 0.31), 0.42, 0.62, mats["white_matte"], 24, bake)
    add_box("Tub_Mid", (3.85, 2.1, 0.31), (1.0, 0.84, 0.62), mats["white_matte"], bake)
    # Floating oak double vanity + backlit mirror on East wall
    add_box("Vanity_Cab", (5.06, -0.3, 0.72), (0.58, 2.1, 0.46), mats["slat_oak"], bake)
    add_box("Vanity_Top", (5.06, -0.3, 0.97), (0.62, 2.14, 0.05), mats["light_marble"], bake)
    add_box("Mirror_Glow", (5.36, -0.3, 1.62), (0.04, 1.98, 0.98), mats["led_warm"])
    add_box("Mirror_Glass", (5.33, -0.3, 1.62), (0.02, 1.90, 0.90), mats["mirror"])
    # Walk-in glass rain shower
    add_box("Shower_Glass", (3.65, -2.05, 1.15), (0.03, 1.2, 2.3), mats["glass"])
    place_potted_plant("calathea_orbifolia_01", (2.75, 2.8, 0.0), 35, 0.92, mats, "concrete")

    # Bedroom
    add_modern_bed("WE2_Bed", (-2.9, -5.95, 0.0), 0.0, mats)
    add_slat_wall("WE2_BedSlats", -7.16, -4.8, -0.8, H, mats, bake, face_axis="Y")
    place_gltf("side_table_01", (-4.25, -6.65, 0.0), rot_z_deg=0, target_height=0.52, max_tris=1200)
    place_gltf("side_table_01", (-1.55, -6.65, 0.0), rot_z_deg=0, target_height=0.52, max_tris=1200)
    place_potted_plant("pachira_aquatica_01", (-4.6, -4.0, 0.0), 20, 1.55, mats, "ceramic")

    # Balcony lounge
    place_gltf("mid_century_lounge_chair", (-2.8, 5.0, 0.0), rot_z_deg=25, target_height=0.82, max_tris=1800)
    place_gltf("side_table_01", (-1.75, 5.1, 0.0), rot_z_deg=0, target_height=0.48, max_tris=1200)

    add_sun_light("Sun_WE2", (44, 0, -25), 6.0)
    add_area_light("Sky_S2", (0.0, 4.0, 1.5), (-90, 0, 0), 70, 9.5, 2.5, (0.95, 0.97, 1.0))
    add_area_light("Warm_L2", (-1.8, 0.2, H - 0.12), (0, 0, 0), 140, 3.2, 2.8, (1.0, 0.93, 0.82))
    add_area_light("Warm_Bath2", (3.8, 0.2, H - 0.12), (0, 0, 0), 130, 2.0, 3.0, (1.0, 0.95, 0.88))
    add_area_light("Warm_Bed2", (-2.8, -5.2, H - 0.12), (0, 0, 0), 110, 2.6, 2.4, (1.0, 0.91, 0.80))

    bake_architecture_lightmap(bake, "we2")
    export_glb("we2")

    return {
        "glb": "./models/we2.glb",
        "lightmapDesktop": "./models/we2_lm.jpg",
        "lightmapMobile": "./models/we2_lm_mob.jpg",
        "walkZones": [
            box_to_three_bounds(-4.9, 1.95, -2.95, 3.25, 0.0),
            # Living -> Balcony open portal
            box_to_three_bounds(-1.05, 1.05, 3.1, 3.85, 0.0),
            box_to_three_bounds(-4.9, 4.9, 3.75, 6.05, 0.0),
            # Living -> Spa Bath doorway
            box_to_three_bounds(1.8, 2.6, -2.25, -1.15, 0.0),
            box_to_three_bounds(2.5, 4.85, -2.95, 3.15, 0.0),
            # Living -> Bedroom doorway
            box_to_three_bounds(-2.05, -0.85, -3.6, -2.9, 0.0),
            box_to_three_bounds(-4.9, -0.7, -6.9, -3.5, 0.0),
        ],
        "stairRamps": [],
        "obstacles": [
            {"minX": -2.2, "maxX": -0.8, "minZ": -1.15, "maxZ": 1.65, "minY": 0.0, "maxY": 1.2},
            {"minX": 2.9, "maxX": 4.8, "minZ": -2.6, "maxZ": -1.55, "minY": 0.0, "maxY": 1.0},
            {"minX": -3.95, "maxX": -1.85, "minZ": 4.8, "maxZ": 7.05, "minY": 0.0, "maxY": 1.2},
        ],
        "rooms": {
            "we2_living": {**to_three(0.4, 2.0, 0.0), "yaw": 0.85, "pitch": -0.02},
            "we2_bath": {**to_three(3.5, -0.6, 0.0), "yaw": 0.05, "pitch": -0.04},
            "we2_bedroom": {**to_three(-1.5, -4.1, 0.0), "yaw": 2.35, "pitch": -0.03},
            "we2_balcony": {**to_three(0.6, 5.1, 0.0), "yaw": 2.55, "pitch": -0.02},
        },
        "portals": [
            {"id": "p_we2_to_stairs", "label": "Zurück ins Treppenhaus (1. OG)", "targetArea": "common", "targetRoom": "stairs_og1", **to_three(0.9, -3.0, 1.35)},
        ],
    }


def build_we3():
    scene = clear_scene()
    setup_world_hdri(scene, strength=0.6, rot_z_deg=12)
    mats = create_materials()
    bake = []
    H = 3.10  # Lofty penthouse ceiling height!

    # Floors: Main Penthouse (X:-4.8..4.8, Y:-3.2..3.2), Master Spa (X:-4.8..-0.2, Y:-6.8..-3.2), Wrap-around Rooftop Deck
    add_box("Floor_Main", (0.0, 0.0, -0.05), (9.6, 6.4, 0.10), mats["oak_floor"], bake)
    add_box("Floor_Spa", (-2.5, -5.0, -0.05), (4.6, 3.6, 0.10), mats["dark_stone"], bake)
    add_box("Floor_Roof_S", (-0.9, 5.4, -0.07), (13.0, 4.4, 0.10), mats["deck_wood"], bake)
    add_box("Floor_Roof_W", (-6.1, 0.0, -0.07), (2.6, 6.4, 0.10), mats["deck_wood"], bake)

    add_box("Ceil_Main", (0.0, 0.0, H + 0.05), (9.6, 6.4, 0.10), mats["ceiling"], bake)
    add_box("Ceil_Spa", (-2.5, -5.0, H + 0.05), (4.6, 3.6, 0.10), mats["ceiling"], bake)
    add_box("Cove_PH_S", (0.0, 2.98, H - 0.03), (9.0, 0.12, 0.05), mats["led_warm"])

    # Perimeter walls
    add_box("Wall_E", (4.88, 0.0, H * 0.5), (0.16, 6.5, H), mats["plaster"], bake)
    # North wall with Master Spa doorway (X: -2.0..-0.5)
    add_box("Wall_N_L", (-3.45, -3.26, H * 0.5), (2.8, 0.14, H), mats["plaster"], bake)
    add_box("Wall_N_R", (2.2, -3.26, H * 0.5), (5.4, 0.14, H), mats["plaster"], bake)
    add_box("Wall_N_Lintel", (-1.25, -3.26, H - 0.35), (1.55, 0.14, 0.70), mats["plaster"], bake)

    # Master Spa walls
    add_box("Wall_Spa_N", (-2.5, -6.88, H * 0.5), (4.76, 0.16, H), mats["dark_stone"], bake)
    add_box("Wall_Spa_E", (-0.14, -5.0, H * 0.5), (0.14, 3.7, H), mats["travertine"], bake)
    add_box("Wall_Spa_W", (-4.88, -5.0, H * 0.5), (0.16, 3.7, H), mats["travertine"], bake)

    # Corner-glazed South & West panoramic walls with open 2.6m sliding portal onto Rooftop Terrace!
    add_panoramic_glazing("WE3_SouthGlass", 3.2, -4.8, 4.8, H, mats, open_portal=(-1.3, 1.3))
    # West panoramic glazing
    add_box("WE3_WestGlass", (-4.8, 0.0, H * 0.5), (0.04, 6.2, H - 0.14), mats["glass"])
    add_box("WE3_WestTop", (-4.8, 0.0, H - 0.05), (0.12, 6.4, 0.10), mats["dark_metal"])
    for wy in (-3.1, -1.0, 1.0, 3.1):
        add_box(f"WE3_WMul_{wy}", (-4.8, wy, H * 0.5), (0.11, 0.07, H), mats["dark_metal"])

    # Rooftop Pergola & Glass Balustrade
    for px in (-4.4, 4.4):
        add_box(f"PH_PergP_{px}", (px, 7.2, H * 0.5), (0.15, 0.15, H), mats["dark_metal"])
    add_box("PH_PergB", (0.0, 7.2, H - 0.08), (9.0, 0.16, 0.16), mats["dark_metal"])
    for i in range(9):
        add_box(f"PH_Slat_{i}", (0.0, 3.6 + i * 0.43, H + 0.02), (8.7, 0.09, 0.08), mats["slat_oak"], bake)
    add_box("PH_Bal_S", (-0.9, 7.55, 0.54), (12.9, 0.04, 1.08), mats["glass"])
    add_box("PH_Bal_STop", (-0.9, 7.55, 1.10), (12.96, 0.06, 0.05), mats["dark_metal"])
    add_box("PH_Bal_W", (-7.35, 2.2, 0.54), (0.04, 10.7, 1.08), mats["glass"])
    add_box("PH_Bal_WTop", (-7.35, 2.2, 1.10), (0.06, 10.76, 0.05), mats["dark_metal"])

    # Oak acoustic slat wall & Penthouse exit door
    add_slat_wall("PH_Slats", -3.15, -4.6, -2.2, H, mats, bake, face_axis="Y")
    add_apartment_door("WE3_ExitDoor", (0.8, -3.18, 0.0), 0.0, mats, bake)

    # Penthouse Living Furniture
    add_rug("WE3_Rug", (-1.8, 0.2, 0.0), 3.8, 2.9, mats, bake)
    add_modern_sofa("WE3_Sofa", (-2.2, -0.5, 0.0), 0.0, mats, "sofa_cream", l_shape=True)
    place_gltf("modern_coffee_table_02", (-1.7, 0.95, 0.0), rot_z_deg=0, target_height=0.40, max_tris=1800)
    place_gltf("mid_century_lounge_chair", (-0.1, 0.9, 0.0), rot_z_deg=-130, target_height=0.84, max_tris=1800)
    place_potted_plant("pachira_aquatica_01", (-4.15, 2.5, 0.0), 35, 1.85, mats, "concrete")
    place_potted_plant("calathea_orbifolia_01", (4.15, 2.5, 0.0), -25, 0.98, mats, "ceramic")

    # Show Kitchen & Wine Wall (East zone)
    add_box("PH_TallWall", (4.48, 0.0, H * 0.5), (0.68, 5.2, H - 0.04), mats["dark_stone"], bake)
    add_box("PH_WineWall", (4.12, -1.2, 1.55), (0.10, 1.65, 2.2), mats["wine_glow"])
    add_box("PH_Island", (2.75, 0.1, 0.46), (1.08, 2.95, 0.92), mats["dark_stone"], bake)
    add_box("PH_IslandTop", (2.75, 0.1, 0.94), (1.14, 3.02, 0.05), mats["light_marble"], bake)
    add_box("PH_Pendant", (2.75, 0.1, 2.15), (0.06, 1.85, 0.06), mats["brass"])
    add_box("PH_PendantGlow", (2.75, 0.1, 2.12), (0.03, 1.78, 0.02), mats["led_warm"])
    for by in (-0.75, 0.1, 0.95):
        place_gltf("bar_chair_round_01", (1.85, by, 0.0), rot_z_deg=90, target_height=0.72, max_tris=1200)

    # Master Spa (North-West room)
    add_cyl("PH_TubL", (-3.55, -5.6, 0.31), 0.42, 0.62, mats["white_matte"], 24, bake)
    add_cyl("PH_TubR", (-2.55, -5.6, 0.31), 0.42, 0.62, mats["white_matte"], 24, bake)
    add_box("PH_TubMid", (-3.05, -5.6, 0.31), (1.0, 0.84, 0.62), mats["white_matte"], bake)
    add_box("PH_Vanity", (-0.58, -5.0, 0.72), (0.58, 2.1, 0.46), mats["walnut"], bake)
    add_box("PH_MirrorGlow", (-0.24, -5.0, 1.62), (0.04, 1.96, 0.96), mats["led_warm"])
    add_box("PH_Mirror", (-0.27, -5.0, 1.62), (0.02, 1.88, 0.88), mats["mirror"])
    place_potted_plant("calathea_orbifolia_01", (-4.3, -4.1, 0.0), 40, 0.95, mats, "concrete")

    # Rooftop Terrace Lounge & Dining
    place_gltf("outdoor_table_chair_set_01", (-2.4, 5.5, 0.0), rot_z_deg=10, target_height=0.78, max_tris=2200)
    place_potted_plant("pachira_aquatica_01", (4.5, 6.7, 0.0), -20, 1.65, mats, "concrete")
    place_potted_plant("calathea_orbifolia_01", (-6.2, 6.6, 0.0), 45, 1.05, mats, "concrete")

    add_sun_light("Sun_WE3", (42, 0, -24), 6.0)
    add_area_light("Sky_PH_S", (0.0, 3.8, 1.6), (-90, 0, 0), 75, 9.2, 2.8, (0.95, 0.97, 1.0))
    add_area_light("Sky_PH_W", (-5.2, 0.0, 1.6), (0, 90, 0), 50, 5.8, 2.6, (0.98, 0.95, 0.90))
    add_area_light("Warm_PH_L", (-1.8, 0.2, H - 0.14), (0, 0, 0), 140, 3.2, 2.8, (1.0, 0.93, 0.82))
    add_area_light("Warm_PH_K", (2.8, 0.1, H - 0.14), (0, 0, 0), 140, 2.2, 3.0, (1.0, 0.94, 0.85))
    add_area_light("Warm_PH_Spa", (-2.5, -5.0, H - 0.14), (0, 0, 0), 130, 2.4, 2.4, (1.0, 0.94, 0.86))

    bake_architecture_lightmap(bake, "we3")
    export_glb("we3")

    return {
        "glb": "./models/we3.glb",
        "lightmapDesktop": "./models/we3_lm.jpg",
        "lightmapMobile": "./models/we3_lm_mob.jpg",
        "walkZones": [
            box_to_three_bounds(-4.5, 4.5, -2.9, 2.95, 0.0),
            # Open sliding portal Living -> Rooftop
            box_to_three_bounds(-1.15, 1.15, 2.8, 3.6, 0.0),
            box_to_three_bounds(-7.0, 5.2, 3.45, 7.2, 0.0),
            box_to_three_bounds(-7.0, -5.1, -2.8, 3.6, 0.0),
            # Living -> Master Spa doorway
            box_to_three_bounds(-1.85, -0.65, -3.6, -2.8, 0.0),
            box_to_three_bounds(-4.5, -0.9, -6.5, -3.5, 0.0),
        ],
        "stairRamps": [],
        "obstacles": [
            {"minX": -3.65, "maxX": -0.75, "minZ": -1.35, "maxZ": 1.05, "minY": 0.0, "maxY": 1.2},
            {"minX": 2.05, "maxX": 3.45, "minZ": -1.7, "maxZ": 1.5, "minY": 0.0, "maxY": 1.2},
            {"minX": 4.0, "maxX": 4.8, "minZ": -2.7, "maxZ": 2.7, "minY": 0.0, "maxY": 3.0},
            {"minX": -4.05, "maxX": -2.05, "minZ": 5.1, "maxZ": 6.1, "minY": 0.0, "maxY": 1.0},
        ],
        "rooms": {
            "we3_living": {**to_three(0.4, 1.8, 0.0), "yaw": 0.65, "pitch": -0.02},
            "we3_kitchen": {**to_three(1.15, -0.2, 0.0), "yaw": -1.35, "pitch": -0.03},
            "we3_bath": {**to_three(-1.4, -4.2, 0.0), "yaw": 2.15, "pitch": -0.04},
            "we3_rooftop": {**to_three(1.2, 5.6, 0.0), "yaw": 2.55, "pitch": -0.02},
        },
        "portals": [
            {"id": "p_we3_to_stairs", "label": "Zurück ins Treppenhaus (Penthouse)", "targetArea": "common", "targetRoom": "stairs_ph", **to_three(0.8, -3.0, 1.35)},
        ],
    }


def main():
    targets = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else ["common", "we1", "we2", "we3"]
    meta = {}
    if os.path.exists(META_PATH):
        try:
            with open(META_PATH, "r") as f:
                meta = json.load(f)
        except Exception:
            meta = {}

    builders = {"common": build_common, "we1": build_we1, "we2": build_we2, "we3": build_we3}
    for t in targets:
        if t in builders:
            meta[t] = builders[t]()

    with open(META_PATH, "w") as f:
        json.dump(meta, f, indent=2)
    print(f"[DONE] Wrote metadata to {META_PATH} for {list(meta.keys())}")


if __name__ == "__main__":
    main()
