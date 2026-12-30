[... earlier output omitted: 34 lines, 1272 characters dropped from the start ...]
    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.045
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = 'OPENIMAGEDENOISE'
    scene.cycles.denoising_input_passes = 'RGB_ALBEDO_NORMAL'
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 2
    scene.cycles.transparent_max_bounces = 4
    scene.cycles.sample_clamp_indirect = 9.0
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False

    scene.render.resolution_x = res_x
    scene.render.resolution_y = res_y
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = 'JPEG'
    scene.render.image_settings.quality = 89

    scene.view_settings.view_transform = 'AgX'
    try:
        scene.view_settings.look = 'AgX - Punchy'
    except Exception:
        scene.view_settings.look = 'None'
    scene.view_settings.exposure = exposure
    scene.view_settings.gamma = 1.0


def setup_world(hdri_name="autumn_hill_view.hdr", strength=1.5, rot_z=0.35):
    scene = bpy.context.scene
    world = bpy.data.worlds.new("World")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    env = nt.nodes.new("ShaderNodeTexEnvironment")
    mapping = nt.nodes.new("ShaderNodeMapping")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")

    hdri_path = os.path.join(HDRI_DIR, hdri_name)
    if os.path.exists(hdri_path):
        env.image = bpy.data.images.load(hdri_path, check_existing=True)
    bg.inputs["Strength"].default_value = strength
    mapping.inputs["Rotation"].default_value = (0.0, 0.0, rot_z)

    nt.links.new(tex_coord.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], env.inputs["Vector"])
    nt.links.new(env.outputs["Color"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])


def make_pbr_mat(name, tex_prefix=None, color=(0.85, 0.85, 0.85, 1.0), roughness=0.5,
                 metallic=0.0, scale=(0.45, 0.45, 0.45), mix_color=None, mix_factor=0.35,
                 bump_strength=0.12, alpha=1.0, emission_strength=0.0,
                 emission_color=(1, 0.90, 0.72, 1), coat=0.0, woven_rug=False, noise_scale=85.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Alpha"].default_value = alpha
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
    if emission_strength > 0:
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = emission_color
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = emission_strength

    if woven_rug:
        # Multi-scale woven wool rug with organic color variation & visible tactile weave
        tc = nt.nodes.new("ShaderNodeTexCoord")
        n1 = nt.nodes.new("ShaderNodeTexNoise")
        n1.inputs["Scale"].default_value = noise_scale
        n1.inputs["Detail"].default_value = 8.0
        n1.inputs["Roughness"].default_value = 0.7
        wave = nt.nodes.new("ShaderNodeTexWave")
        wave.wave_type = 'BANDS'
        wave.inputs["Scale"].default_value = 26.0
        wave.inputs["Distortion"].default_value = 1.6
        mix_col = nt.nodes.new("ShaderNodeMix")
        mix_col.data_type = 'RGBA'
        mix_col.inputs[0].default_value = 0.35
        darker = (color[0]*0.78, color[1]*0.76, color[2]*0.72, 1.0)
        mix_col.inputs[6].default_value = color
        mix_col.inputs[7].default_value = darker
        nt.links.new(tc.outputs["Object"], n1.inputs["Vector"])
        nt.links.new(tc.outputs["Object"], wave.inputs["Vector"])
        nt.links.new(wave.outputs["Fac"], mix_col.inputs[0])
        nt.links.new(mix_col.outputs[2], bsdf.inputs["Base Color"])
        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.015
        nt.links.new(n1.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        return mat

    if tex_prefix:
        diff_p = os.path.join(TEX_DIR, f"{tex_prefix}_diff.jpg")
        rough_p = os.path.join(TEX_DIR, f"{tex_prefix}_rough.jpg")

        tc = nt.nodes.new("ShaderNodeTexCoord")
        mp = nt.nodes.new("ShaderNodeMapping")
        mp.inputs["Scale"].default_value = scale
        nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])

        if os.path.exists(diff_p):
            img_node = nt.nodes.new("ShaderNodeTexImage")
            img_node.image = bpy.data.images.load(diff_p, check_existing=True)
            img_node.projection = 'BOX'
            img_node.projection_blend = 0.15
            nt.links.new(mp.outputs["Vector"], img_node.inputs["Vector"])

            if mix_color:
                mix = nt.nodes.new("ShaderNodeMix")
                mix.data_type = 'RGBA'
                mix.blend_type = 'MIX'
                mix.inputs[0].default_value = mix_factor
                mix.inputs[7].default_value = mix_color
                nt.links.new(img_node.outputs["Color"], mix.inputs[6])
                nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
            else:
                nt.links.new(img_node.outputs["Color"], bsdf.inputs["Base Color"])

            if bump_strength > 0:
                bump = nt.nodes.new("ShaderNodeBump")
                bump.inputs["Strength"].default_value = bump_strength
                bump.inputs["Distance"].default_value = 0.006
                nt.links.new(img_node.outputs["Color"], bump.inputs["Height"])
                nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
        else:
            bsdf.inputs["Base Color"].default_value = color

        if os.path.exists(rough_p):
            r_node = nt.nodes.new("ShaderNodeTexImage")
            r_node.image = bpy.data.images.load(rough_p, check_existing=True)
            r_node.image.colorspace_settings.name = 'Non-Color'
            r_node.projection = 'BOX'
            r_node.projection_blend = 0.15
            nt.links.new(mp.outputs["Vector"], r_node.inputs["Vector"])
            nt.links.new(r_node.outputs["Color"], bsdf.inputs["Roughness"])
    else:
        bsdf.inputs["Base Color"].default_value = color

    return mat


def place_gltf(model_id, location=(0, 0, 0), rot_z_deg=0.0, scale=1.0, ground_z=None, target_height=None, name_prefix=None):
    mdir = os.path.join(MODELS_DIR, model_id)
    done = os.path.join(mdir, ".done")
    if not os.path.exists(done):
        return None
    gltf_name = open(done).read().strip()
    gltf_path = os.path.join(mdir, gltf_name)

    before = set(bpy.context.scene.objects)
    bpy.ops.import_scene.gltf(filepath=gltf_path)
    after = set(bpy.context.scene.objects)
    new_objs = list(after - before)
    if not new_objs:
        return None

    root = bpy.data.objects.new(name_prefix or f"PH_{model_id}", None)
    bpy.context.collection.objects.link(root)
    roots = [o for o in new_objs if o.parent not in new_objs]
    for o in roots:
        o.parent = root

    bpy.context.view_layer.update()

    meshes = [o for o in new_objs if o.type == 'MESH']
    if meshes:
        min_v = Vector((1e9, 1e9, 1e9))
        max_v = Vector((-1e9, -1e9, -1e9))
        for m in meshes:
            for corner in m.bound_box:
                wc = m.matrix_world @ Vector(corner)
                min_v.x = min(min_v.x, wc.x)
                min_v.y = min(min_v.y, wc.y)
                min_v.z = min(min_v.z, wc.z)
                max_v.x = max(max_v.x, wc.x)
                max_v.y = max(max_v.y, wc.y)
                max_v.z = max(max_v.z, wc.z)
        cur_h = max(0.01, max_v.z - min_v.z)
        if target_height is not None:
            scale = target_height / cur_h
        cx = (min_v.x + max_v.x) * 0.5
        cy = (min_v.y + max_v.y) * 0.5
        cz = min_v.z
        for o in roots:
            o.location.x -= cx
            o.location.y -= cy
            o.location.z -= cz

    root.scale = (scale, scale, scale)
    root.rotation_euler = (0.0, 0.0, math.radians(rot_z_deg))
    z_pos = ground_z if ground_z is not None else location[2]
    root.location = (location[0], location[1], z_pos)
    bpy.context.view_layer.update()
    return root


def add_box(name, loc, size, mat=None, rot=(0, 0, 0), bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if bevel > 0:
        mod = obj.modifiers.new("Bevel", 'BEVEL')
        mod.width = bevel
        mod.segments = 3
        bpy.ops.object.shade_smooth()
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_cyl(name, loc, radius, depth, mat=None, rot=(0, 0, 0), verts=36):
    bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=radius, depth=depth, location=loc, rotation=rot)
    obj = bpy.context.active_object
    obj.name = name
    bpy.ops.object.shade_smooth()
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_sphere(name, loc, radius, mat=None, scale=(1, 1, 1)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=18, radius=radius, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.shade_smooth()
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_wood_slat_wall(name, center, width, height, axis, mats):
    """Architectural acoustic wood-slat feature wall with dark felt backing."""
    x, y, z = center
    slat_count = max(8, int(width / 0.085))
    if axis == "x":
        add_box(f"{name}_felt", (x, y, z), (width, 0.02, height), mats["dark_felt"])
        for i in range(slat_count):
            sx = x - width / 2 + (i + 0.5) * (width / slat_count)
            add_box(f"{name}_s{i}", (sx, y + 0.022, z), (0.042, 0.032, height), mats["wood"])
    else:
        add_box(f"{name}_felt", (x, y, z), (0.02, width, height), mats["dark_felt"])
        for i in range(slat_count):
            sy = y - width / 2 + (i + 0.5) * (width / slat_count)
            add_box(f"{name}_s{i}", (x + 0.022, sy, z), (0.032, 0.042, height), mats["wood"])


def add_modern_pendant(name, loc, ceiling_z, mats, style="globe"):
    """Sleek modern architectural brass & frosted-glass pendant lamp (never industrial)."""
    x, y, z = loc
    rod_h = max(0.15, ceiling_z - z)
    add_cyl(f"{name}_canopy", (x, y, ceiling_z - 0.015), 0.06, 0.03, mats["dark_metal"])
    add_cyl(f"{name}_rod", (x, y, z + rod_h / 2), 0.008, rod_h, mats["brass"])
    if style == "globe":
        add_cyl(f"{name}_cap", (x, y, z + 0.12), 0.045, 0.08, mats["brass"])
        add_sphere(f"{name}_globe", (x, y, z), 0.13, mats["lamp_glow"])
    else:  # linear bar
        add_box(f"{name}_bar", (x, y, z), (1.35, 0.055, 0.045), mats["brass"], bevel=0.008)
        add_box(f"{name}_led", (x, y, z - 0.022), (1.28, 0.035, 0.012), mats["lamp_glow"])


def add_modern_bar_stool(name, loc, mats):
    """Sleek contemporary minimalist matte-black steel + warm leather/bouclé bar stool."""
    x, y, z = loc
    # Slender black steel sled frame
    for lx in [-0.16, 0.16]:
        for ly in [-0.16, 0.16]:
            add_cyl(f"{name}_leg_{lx}_{ly}", (x + lx, y + ly, z + 0.34), 0.012, 0.68, mats["dark_metal"])
    add_box(f"{name}_footF", (x, y + 0.16, z + 0.22), (0.34, 0.016, 0.016), mats["dark_metal"])
    add_box(f"{name}_footB", (x, y - 0.16, z + 0.22), (0.34, 0.016, 0.016), mats["dark_metal"])
    # Curved upholstered seat + low lumbar back
    add_box(f"{name}_seat", (x, y, z + 0.70), (0.40, 0.38, 0.075), mats["leather"], bevel=0.025)
    add_box(f"{name}_back", (x, y + 0.17, z + 0.84), (0.40, 0.065, 0.22), mats["leather"], bevel=0.025)


def add_modern_dining_set(center, mats):
    """Architectural solid-oak dining table with sculptural steel base + 6 upholstered designer chairs."""
    cx, cy = center
    # Solid oak slab top
    add_box("ModDiningTop", (cx, cy, 0.755), (1.05, 2.35, 0.055), mats["wood"], bevel=0.012)
    # Sculptural matte-black architectural pedestal legs
    for dy in [-0.72, 0.72]:
        add_box(f"ModDiningLeg_{dy}", (cx, cy + dy, 0.365), (0.72, 0.07, 0.73), mats["dark_metal"], bevel=0.01)
    # 6 sleek upholstered dining chairs facing table
    for idx, dy in enumerate([-0.72, 0.0, 0.72]):
        for side, sx in [(-1, cx - 0.68), (1, cx + 0.68)]:
            add_box(f"MChairSeat_{idx}_{side}", (sx, cy + dy, 0.45), (0.46, 0.46, 0.07), mats["upholstery"], bevel=0.025)
            add_box(f"MChairBack_{idx}_{side}", (sx + side * 0.20, cy + dy, 0.69), (0.065, 0.44, 0.42), mats["upholstery"], rot=(0, side * 0.10, 0), bevel=0.025)
            for lx in [-0.18, 0.18]:
                for ly in [-0.18, 0.18]:
                    add_cyl(f"MChairLeg_{idx}_{side}_{lx}_{ly}", (sx + lx, cy + dy + ly, 0.22), 0.013, 0.44, mats["dark_metal"])



def place_potted_plant(model_id, location, rot_z_deg, target_height, mats, pot_key="ceramic"):
    """Place a Poly Haven plant inside a sleek modern ceramic/concrete architectural planter with soil."""
    x, y, z = location
    pot_h = max(0.32, target_height * 0.28)
    pot_r = max(0.16, target_height * 0.14)
    # Modern tapered architectural planter + soil disc
    add_cyl(f"Pot_{model_id}_{x:.1f}_{y:.1f}", (x, y, z + pot_h * 0.5), pot_r, pot_h, mats[pot_key], verts=36)
    add_cyl(f"PotRim_{model_id}_{x:.1f}_{y:.1f}", (x, y, z + pot_h - 0.015), pot_r * 1.03, 0.03, mats[pot_key], verts=36)
    add_cyl(f"Soil_{model_id}_{x:.1f}_{y:.1f}", (x, y, z + pot_h - 0.03), pot_r * 0.90, 0.03, mats["dark_felt"], verts=24)
    # Plant stem sits firmly inside the soil
    place_gltf(model_id, (x, y, z + pot_h * 0.72), rot_z_deg=rot_z_deg, target_height=target_height * 0.85, ground_z=z + pot_h * 0.72)


def add_modern_sofa(name, center, rot_z_deg, mats, is_outdoor=False):
    """Sleek contemporary low-profile modular bouclé/linen sofa (replaces antique carved Chesterfield sofas)."""
    cx, cy, cz = center
    grp = bpy.data.objects.new(name, None)
    bpy.context.collection.objects.link(grp)
    grp.location = (cx, cy, cz)
    grp.rotation_euler = (0, 0, math.radians(rot_z_deg))

    mat_main = mats["upholstery"] if not is_outdoor else mats["bed_fabric"]
    parts = []
    # Base plinth + 4 slender black-steel legs
    for lx in [-1.18, 1.18]:
        for ly in [-0.36, 0.36]:
            parts.append(add_cyl(f"{name}_leg_{lx}_{ly}", (lx, ly, 0.075), 0.016, 0.15, mats["dark_metal"]))
    parts.append(add_box(f"{name}_base", (0, 0, 0.22), (2.56, 0.96, 0.16), mat_main, bevel=0.03))
    # 3 plush beveled seat cushions
    for ix, sx in enumerate([-0.76, 0.0, 0.76]):
        parts.append(add_box(f"{name}_seat_{ix}", (sx, 0.05, 0.37), (0.74, 0.82, 0.17), mat_main, bevel=0.055))
    # Low architectural backrest & armrests
    parts.append(add_box(f"{name}_back", (0, -0.39, 0.56), (2.56, 0.20, 0.52), mat_main, bevel=0.05))
    parts.append(add_box(f"{name}_armL", (-1.19, 0.02, 0.46), (0.20, 0.94, 0.36), mat_main, bevel=0.045))
    parts.append(add_box(f"{name}_armR", ( 1.19, 0.02, 0.46), (0.20, 0.94, 0.36), mat_main, bevel=0.045))
    # 3 back cushions + 2 accent throw pillows + draped throw blanket
    for ix, sx in enumerate([-0.74, 0.0, 0.74]):
        parts.append(add_box(f"{name}_bc_{ix}", (sx, -0.24, 0.60), (0.72, 0.18, 0.38), mat_main, rot=(0.14, 0, 0), bevel=0.06))
    parts.append(add_box(f"{name}_pil1", (-0.92, -0.14, 0.57), (0.38, 0.14, 0.38), mats["pillow_accent"], rot=(0.22, 0.08, 0.25), bevel=0.05))
    parts.append(add_box(f"{name}_pil2", ( 0.92, -0.14, 0.57), (0.38, 0.14, 0.38), mats["pillow_olive"], rot=(0.20, -0.06, -0.25), bevel=0.05))
    parts.append(add_box(f"{name}_throw", (-0.42, 0.18, 0.465), (0.64, 0.68, 0.04), mats["blanket"], rot=(0.06, 0, 0.08), bevel=0.018))

    for p in parts:
        p.parent = grp
    return grp

def add_book_stack(name, loc, mats):
    """Stylized stack of architectural hardcover coffee-table books."""
    x, y, z = loc
    add_box(f"{name}_b1", (x, y, z + 0.018), (0.28, 0.22, 0.032), mats["book1"], rot=(0, 0, 0.12), bevel=0.003)
    add_box(f"{name}_b2", (x + 0.01, y - 0.01, z + 0.048), (0.24, 0.19, 0.026), mats["book2"], rot=(0, 0, -0.08), bevel=0.003)
    add_box(f"{name}_b3", (x, y + 0.01, z + 0.072), (0.20, 0.16, 0.022), mats["book3"], rot=(0, 0, 0.22), bevel=0.003)


def add_framed_art(name, loc, w, h, mats, rot_z=0.0, canvas_key="art1"):
    """Gallery-grade framed abstract architectural artwork."""
    x, y, z = loc
    add_box(f"{name}_frame", (x, y, z), (w + 0.06, 0.04, h + 0.06), mats["dark_metal"], rot=(0, 0, rot_z), bevel=0.004)
    add_box(f"{name}_mat", (x, y, z), (w, 0.046, h), mats["ceiling"], rot=(0, 0, rot_z))
    add_box(f"{name}_art", (x, y, z), (w * 0.80, 0.052, h * 0.80), mats[canvas_key], rot=(0, 0, rot_z))


def add_pleated_curtain(name, x, y, h, width, mat):
    folds = 11
    bm = bmesh.new()
    segs_z = 8
    verts_grid = []
    for iz in range(segs_z + 1):
        row = []
        z = (iz / segs_z) * h
        for ix in range(folds * 2 + 1):
            t = ix / (folds * 2)
            px = x - width / 2 + t * width
            py = y + math.sin(t * folds * math.pi * 2) * 0.055
            row.append(bm.verts.new((px, py, z)))
        verts_grid.append(row)
    for iz in range(segs_z):
        for ix in range(folds * 2):
            bm.faces.new((verts_grid[iz][ix], verts_grid[iz][ix+1], verts_grid[iz+1][ix+1], verts_grid[iz+1][ix]))
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.shade_smooth()
    obj.select_set(False)
    obj.data.materials.append(mat)
    return obj


def add_area_light(name, loc, rot, energy, size_x, size_y, color=(1.0, 0.96, 0.90)):
    ld = bpy.data.lights.new(name=name, type='AREA')
    ld.energy = energy
    ld.shape = 'RECTANGLE'
    ld.size = size_x
    ld.size_y = size_y
    ld.color = color
    lo = bpy.data.objects.new(name=name, object_data=ld)
    bpy.context.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = rot
    return lo


def add_sun(name, rot, energy=6.5, color=(1.0, 0.88, 0.70), angle=0.028):
    """Low late-afternoon golden sun casting warm architectural patches across the floor."""
    ld = bpy.data.lights.new(name=name, type='SUN')
    ld.energy = energy
    ld.color = color
    ld.angle = angle
    lo = bpy.data.objects.new(name=name, object_data=ld)
    bpy.context.collection.objects.link(lo)
    lo.rotation_euler = rot
    return lo


def add_camera(loc, rot_z=0.0, is_pano=True, lens=24.0, pitch=0.0):
    cd = bpy.data.cameras.new("Cam")
    if is_pano:
        cd.type = 'PANO'
        cd.panorama_type = 'EQUIRECTANGULAR'
    else:
        cd.type = 'PERSP'
        cd.lens = lens
    co = bpy.data.objects.new("Cam", cd)
    bpy.context.collection.objects.link(co)
    co.location = loc
    co.rotation_euler = (math.radians(90 + pitch), 0.0, rot_z)
    bpy.context.scene.camera = co
    return co


def create_material_library(theme="warm_oak"):
    mats = {}
    if theme == "warm_oak":
        mats["floor"] = make_pbr_mat("FloorOak", "laminate_floor_02", scale=(0.45, 0.45, 0.45), mix_color=(0.62, 0.46, 0.30, 1.0), mix_factor=0.28, roughness=0.32, bump_strength=0.10, coat=0.16)
        mats["wall"] = make_pbr_mat("WallPlaster", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.95, 0.93, 0.89, 1.0), mix_factor=0.72, roughness=0.74, bump_strength=0.07)
        mats["accent_wall"] = make_pbr_mat("AccentWall", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.74, 0.69, 0.63, 1.0), mix_factor=0.65, roughness=0.76, bump_strength=0.10)
        mats["rug"] = make_pbr_mat("Rug", color=(0.74, 0.68, 0.60, 1.0), roughness=0.96, bump_strength=0.35, woven_rug=True, noise_scale=75.0)
        mats["wood"] = make_pbr_mat("WoodOak", "laminate_floor_02", scale=(0.8, 0.8, 0.8), mix_color=(0.58, 0.42, 0.27, 1.0), mix_factor=0.38, roughness=0.30, bump_strength=0.08)
        mats["upholstery"] = make_pbr_mat("Upholstery", color=(0.82, 0.78, 0.72, 1.0), roughness=0.90, bump_strength=0.22, woven_rug=True, noise_scale=130.0)
    elif theme == "bel_etage":
        mats["floor"] = make_pbr_mat("FloorOak2", "laminate_floor_02", scale=(0.45, 0.45, 0.45), mix_color=(0.54, 0.40, 0.28, 1.0), mix_factor=0.36, roughness=0.30, bump_strength=0.10, coat=0.18)
        mats["wall"] = make_pbr_mat("WallPlaster2", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.94, 0.93, 0.90, 1.0), mix_factor=0.74, roughness=0.74, bump_strength=0.07)
        mats["accent_wall"] = make_pbr_mat("AccentSage", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.56, 0.61, 0.54, 1.0), mix_factor=0.72, roughness=0.76, bump_strength=0.10)
        mats["rug"] = make_pbr_mat("Rug2", color=(0.76, 0.73, 0.67, 1.0), roughness=0.96, bump_strength=0.35, woven_rug=True, noise_scale=75.0)
        mats["wood"] = make_pbr_mat("WoodWalnut", "laminate_floor_02", scale=(0.8, 0.8, 0.8), mix_color=(0.34, 0.22, 0.14, 1.0), mix_factor=0.58, roughness=0.28, bump_strength=0.08)
        mats["upholstery"] = make_pbr_mat("Upholstery2", color=(0.74, 0.72, 0.66, 1.0), roughness=0.90, bump_strength=0.22, woven_rug=True, noise_scale=130.0)
    else:  # penthouse / common
        mats["floor"] = make_pbr_mat("FloorSmoked", "laminate_floor_02", scale=(0.42, 0.42, 0.42), mix_color=(0.38, 0.30, 0.23, 1.0), mix_factor=0.50, roughness=0.26, bump_strength=0.10, coat=0.20)
        mats["wall"] = make_pbr_mat("WallWhite", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.95, 0.94, 0.92, 1.0), mix_factor=0.76, roughness=0.72, bump_strength=0.06)
        mats["accent_wall"] = make_pbr_mat("AccentCharcoal", "plastered_wall_04", scale=(0.55, 0.55, 0.55), mix_color=(0.26, 0.28, 0.30, 1.0), mix_factor=0.76, roughness=0.76, bump_strength=0.10)
        mats["rug"] = make_pbr_mat("Rug3", color=(0.64, 0.62, 0.59, 1.0), roughness=0.96, bump_strength=0.35, woven_rug=True, noise_scale=75.0)
        mats["wood"] = make_pbr_mat("WoodDark", "laminate_floor_02", scale=(0.8, 0.8, 0.8), mix_color=(0.28, 0.19, 0.13, 1.0), mix_factor=0.62, roughness=0.26, bump_strength=0.08)
        mats["upholstery"] = make_pbr_mat("Upholstery3", color=(0.76, 0.74, 0.71, 1.0), roughness=0.88, bump_strength=0.22, woven_rug=True, noise_scale=130.0)

    mats["ceiling"] = make_pbr_mat("Ceiling", color=(0.96, 0.95, 0.93, 1.0), roughness=0.86)
    mats["skirting"] = make_pbr_mat("Skirting", color=(0.14, 0.14, 0.15, 1.0), roughness=0.45)
    mats["dark_felt"] = make_pbr_mat("DarkFelt", color=(0.08, 0.08, 0.09, 1.0), roughness=0.95)
    mats["deck"] = make_pbr_mat("WoodDeck", "wood_floor_deck", scale=(0.55, 0.55, 0.55), mix_color=(0.52, 0.38, 0.25, 1.0), mix_factor=0.28, roughness=0.48, bump_strength=0.14)
    mats["marble"] = make_pbr_mat("Marble", "marble_01", scale=(0.45, 0.45, 0.45), mix_color=(0.94, 0.92, 0.89, 1.0), mix_factor=0.22, roughness=0.14, bump_strength=0.05, coat=0.28)
    mats["dark_marble"] = make_pbr_mat("DarkMarble", "marble_01", scale=(0.45, 0.45, 0.45), mix_color=(0.16, 0.17, 0.19, 1.0), mix_factor=0.72, roughness=0.12, bump_strength=0.06, coat=0.32)
    mats["tile"] = make_pbr_mat("StoneTile", "grey_tiles", scale=(0.5, 0.5, 0.5), mix_color=(0.76, 0.74, 0.70, 1.0), mix_factor=0.42, roughness=0.32, bump_strength=0.10)
    mats["concrete"] = make_pbr_mat("ArchConcrete", "plastered_wall_04", scale=(0.45, 0.45, 0.45), mix_color=(0.62, 0.61, 0.59, 1.0), mix_factor=0.60, roughness=0.65, bump_strength=0.12)
    mats["dark_metal"] = make_pbr_mat("DarkMetal", color=(0.07, 0.07, 0.08, 1.0), roughness=0.28, metallic=0.88)
    mats["steel"] = make_pbr_mat("BrushedSteel", color=(0.74, 0.75, 0.77, 1.0), roughness=0.24, metallic=0.92)
    mats["brass"] = make_pbr_mat("Brass", color=(0.78, 0.59, 0.28, 1.0), roughness=0.22, metallic=0.92)
    mats["chrome"] = make_pbr_mat("Chrome", color=(0.90, 0.92, 0.94, 1.0), roughness=0.08, metallic=0.98)
    mats["cabinet"] = make_pbr_mat("CabinetMatte", color=(0.14, 0.15, 0.16, 1.0), roughness=0.36, metallic=0.05)
    mats["leather"] = make_pbr_mat("CognacLeather", color=(0.38, 0.21, 0.12, 1.0), roughness=0.38, coat=0.18)
    mats["ceramic"] = make_pbr_mat("CeramicWhite", color=(0.96, 0.95, 0.93, 1.0), roughness=0.10, coat=0.30)
    mats["glass"] = make_pbr_mat("Glass", color=(0.88, 0.94, 0.96, 1.0), roughness=0.03, metallic=0.08, alpha=0.14)
    mats["curtain"] = make_pbr_mat("Curtain", color=(0.92, 0.89, 0.84, 1.0), roughness=0.92, bump_strength=0.16, woven_rug=True, noise_scale=160.0)
    mats["bed_fabric"] = make_pbr_mat("BedFabric", color=(0.78, 0.74, 0.68, 1.0), roughness=0.90, bump_strength=0.22, woven_rug=True, noise_scale=120.0)
    mats["bed_sheet"] = make_pbr_mat("BedSheet", color=(0.95, 0.94, 0.91, 1.0), roughness=0.86, bump_strength=0.08, woven_rug=True, noise_scale=150.0)
    mats["blanket"] = make_pbr_mat("Blanket", color=(0.56, 0.46, 0.38, 1.0), roughness=0.92, bump_strength=0.26, woven_rug=True, noise_scale=95.0)
    mats["pillow_accent"] = make_pbr_mat("PillowAcc", color=(0.64, 0.36, 0.24, 1.0), roughness=0.90, bump_strength=0.22, woven_rug=True, noise_scale=110.0)
    mats["pillow_olive"] = make_pbr_mat("PillowOlive", color=(0.36, 0.42, 0.32, 1.0), roughness=0.90, bump_strength=0.22, woven_rug=True, noise_scale=110.0)
    mats["lamp_glow"] = make_pbr_mat("LampGlow", color=(1.0, 0.92, 0.76, 1.0), roughness=0.2, emission_strength=18.0, emission_color=(1.0, 0.86, 0.62, 1.0))
    mats["led_strip"] = make_pbr_mat("LedStrip", color=(1.0, 0.90, 0.72, 1.0), roughness=0.3, emission_strength=9.0, emission_color=(1.0, 0.86, 0.64, 1.0))
    mats["facade"] = make_pbr_mat("Facade", "plastered_wall_04", scale=(0.4, 0.4, 0.4), mix_color=(0.93, 0.90, 0.85, 1.0), mix_factor=0.72, roughness=0.75, bump_strength=0.08)
    mats["fire"] = make_pbr_mat("Fire", color=(1.0, 0.50, 0.10, 1.0), emission_strength=26.0, emission_color=(1.0, 0.48, 0.08, 1.0))
    mats["art1"] = make_pbr_mat("Art1", color=(0.62, 0.48, 0.36, 1.0), roughness=0.82, bump_strength=0.14, woven_rug=True, noise_scale=18.0)
    mats["art2"] = make_pbr_mat("Art2", color=(0.24, 0.31, 0.34, 1.0), roughness=0.82, bump_strength=0.14, woven_rug=True, noise_scale=18.0)
    mats["book1"] = make_pbr_mat("Book1", color=(0.18, 0.24, 0.28, 1.0), roughness=0.55)
    mats["book2"] = make_pbr_mat("Book2", color=(0.66, 0.42, 0.28, 1.0), roughness=0.55)
    mats["book3"] = make_pbr_mat("Book3", color=(0.86, 0.83, 0.76, 1.0), roughness=0.55)
    mats["wine_bottle"] = make_pbr_mat("WineBottle", color=(0.08, 0.18, 0.09, 1.0), roughness=0.12, coat=0.4)
    return mats


def build_room_shell(w, d, h, mats, win_front=True, win_right=False):
    add_box("Floor", (0, 0, -0.05), (w + 0.4, d + 0.4, 0.1), mats["floor"])
    add_box("Ceiling", (0, 0, h + 0.05), (w + 0.4, d + 0.4, 0.1), mats["ceiling"])

    # Back wall + contrasting dark shadow-gap skirting
    add_box("WallBack", (0, -d / 2 - 0.1, h / 2), (w + 0.4, 0.2, h + 0.2), mats["accent_wall"])
    add_box("BaseBack", (0, -d / 2 + 0.012, 0.045), (w, 0.024, 0.09), mats["skirting"])

    if win_front:
        add_box("FrontHeader", (0, d / 2 + 0.1, h - 0.12), (w + 0.4, 0.2, 0.24), mats["wall"])
        # Warm indirect LED curtain cove glow above window
        add_box("CoveLED", (0, d / 2 - 0.06, h - 0.02), (w - 0.9, 0.04, 0.02), mats["led_strip"])
        add_box("FrontPillarL", (-w / 2 + 0.22, d / 2 + 0.1, h / 2), (0.44, 0.25, h), mats["wall"])
        add_box("FrontPillarR", (w / 2 - 0.22, d / 2 + 0.1, h / 2), (0.44, 0.25, h), mats["wall"])
        add_box("WinTrackBot", (0, d / 2 + 0.05, 0.025), (w - 0.88, 0.10, 0.05), mats["dark_metal"])
        add_box("WinTrackTop", (0, d / 2 + 0.05, h - 0.24), (w - 0.88, 0.10, 0.05), mats["dark_metal"])
        for mx in [-w * 0.17, w * 0.17]:
            add_box(f"Mullion_{mx}", (mx, d / 2 + 0.05, (h - 0.24) / 2), (0.048, 0.09, h - 0.24), mats["dark_metal"])
        add_pleated_curtain("CurtainL", -w / 2 + 0.72, d / 2 - 0.14, h - 0.10, 0.85, mats["curtain"])
        add_pleated_curtain("CurtainR",  w / 2 - 0.72, d / 2 - 0.14, h - 0.10, 0.85, mats["curtain"])
    else:
        add_box("WallFront", (0, d / 2 + 0.1, h / 2), (w + 0.4, 0.2, h + 0.2), mats["wall"])

    add_box("WallLeft", (-w / 2 - 0.1, 0, h / 2), (0.2, d + 0.4, h + 0.2), mats["wall"])
    add_box("BaseLeft", (-w / 2 + 0.012, 0, 0.045), (0.024, d, 0.09), mats["skirting"])

    if win_right:
        add_box("RightHeader", (w / 2 + 0.1, 0, h - 0.12), (0.2, d + 0.4, 0.24), mats["wall"])
        add_box("RightPillarB", (w / 2 + 0.1, -d / 2 + 0.35, h / 2), (0.25, 0.7, h), mats["wall"])
        add_box("RightPillarF", (w / 2 + 0.1, d / 2 - 0.35, h / 2), (0.25, 0.7, h), mats["wall"])
        add_box("RightMullion", (w / 2 + 0.05, 0, (h - 0.24) / 2), (0.08, 0.048, h - 0.24), mats["dark_metal"])
    else:
        add_box("WallRight", (w / 2 + 0.1, 0, h / 2), (0.2, d + 0.4, h + 0.2), mats["wall"])
        add_box("BaseRight", (w / 2 - 0.012, 0, 0.045), (0.024, d, 0.09), mats["skirting"])

    # Recessed architectural downlights
    for lx in [-w * 0.28, w * 0.28]:
        for ly in [-d * 0.24, d * 0.24]:
            add_cyl(f"SpotRing_{lx}_{ly}", (lx, ly, h - 0.008), 0.068, 0.015, mats["dark_metal"])
            add_cyl(f"Spot_{lx}_{ly}", (lx, ly, h - 0.012), 0.050, 0.015, mats["lamp_glow"])

    # Sleek wood terrace outside window with ultra-clear dark-framed glass railing & real potted plants
    # (No fake white wall, no fake green plane — real 4K HDRI hills/trees show directly beyond!)
    add_box("OuterDeck", (0, d / 2 + 1.65, -0.04), (w + 3.2, 3.1, 0.08), mats["deck"])
    add_box("BalGlass", (0, d / 2 + 3.15, 0.54), (w + 3.0, 0.025, 1.06), mats["glass"])
    add_box("BalRail", (0, d / 2 + 3.15, 1.08), (w + 3.0, 0.045, 0.04), mats["dark_metal"])
    for px in [-w * 0.45, 0.0, w * 0.45]:
        add_box(f"BalPost_{px}", (px, d / 2 + 3.15, 0.54), (0.045, 0.045, 1.08), mats["dark_metal"])
    # Real 3D plants on the terrace framing the photographic hills horizon
    place_potted_plant("potted_plant_01", (-w * 0.38, d / 2 + 2.35, 0.0), 25, 1.25, mats, "concrete")
    place_gltf("potted_plant_02", ( w * 0.38, d / 2 + 2.30, 0.0), rot_z_deg=-40, target_height=1.35, ground_z=0.0)


def build_living_scene(mats, theme="warm_oak", height=2.85, corner_glass=False):
    w, d, h = 8.4, 6.4, height
    build_room_shell(w, d, h, mats, win_front=True, win_right=corner_glass)

    # Architectural vertical oak/walnut wood-slat feature walls (left TV/fireplace wall & back dining accent)
    add_wood_slat_wall("TVSlats", (-w / 2 + 0.01, 0.25, h / 2), 3.4, h - 0.14, "y", mats)
    add_wood_slat_wall("BackSlats", (2.15, -d / 2 + 0.01, h / 2), 2.4, h - 0.14, "x", mats)

    # Richly textured woven wool area rug with dark border trim
    add_box("RugBorder", (-1.55, 0.35, 0.008), (3.92, 2.92, 0.016), mats["dark_felt"])
    add_box("Rug", (-1.55, 0.35, 0.014), (3.76, 2.76, 0.020), mats["rug"], bevel=0.006)

    # Real Poly Haven CC0 modern lounge seating & coffee table
    add_modern_sofa("ModernSofa", (-1.65, -1.12, 0.0), 0, mats, is_outdoor=False)

    arm_id = "mid_century_lounge_chair" if theme != "warm_oak" else "modern_arm_chair_01"
    place_gltf(arm_id, (-0.10, 0.88, 0.0), rot_z_deg=-135, target_height=0.82, ground_z=0.0)
    place_gltf("Ottoman_01", (-2.98, 0.42, 0.0), rot_z_deg=25, target_height=0.44, ground_z=0.0)

    ct_id = "modern_coffee_table_01" if theme != "bel_etage" else "modern_coffee_table_02"
    place_gltf(ct_id, (-1.65, 0.35, 0.0), rot_z_deg=0, target_height=0.42, ground_z=0.0)
    place_gltf("ceramic_vase_01", (-1.42, 0.38, 0.42), rot_z_deg=15, target_height=0.25, ground_z=0.42)
    place_gltf("brass_vase_01", (-1.22, 0.26, 0.42), rot_z_deg=0, target_height=0.18, ground_z=0.42)
    add_book_stack("CoffeeBooks", (-1.95, 0.35, 0.42), mats)

    # Fluted modern wooden sideboard + TV + warm architectural fireplace on left wood-slat wall
    place_gltf("modern_wooden_cabinet", (-3.72, 0.25, 0.0), rot_z_deg=90, target_height=0.76, ground_z=0.0)
    add_box("TVFrame", (-4.10, 0.25, 1.54), (0.045, 1.62, 0.92), mats["dark_metal"], bevel=0.006)
    add_box("FireplaceBox", (-3.96, 0.25, 0.88), (0.26, 1.25, 0.22), mats["dark_metal"])
    add_box("FireplaceFlame", (-3.92, 0.25, 0.86), (0.09, 0.92, 0.09), mats["fire"])

    # Sleek modern solid-oak dining table & 6 upholstered chairs (replaces rustic plaid tablecloth!)
    add_modern_dining_set((2.15, -0.15), mats)
    place_gltf("ceramic_vase_01", (2.15, -0.15, 0.78), rot_z_deg=35, target_height=0.28, ground_z=0.78)
    add_book_stack("DiningBooks", (2.15, -0.65, 0.78), mats)

    # Sleek modern architectural pendants (linear brass bar over dining, globe over lounge)
    place_gltf("modern_ceiling_lamp_01", (-1.65, 0.1, h - 0.58), rot_z_deg=0, target_height=0.58, ground_z=h - 0.58)
    add_modern_pendant("DiningBar", (2.15, -0.15, 1.88), h, mats, style="linear")

    # Warm floor lamp in sofa corner
    add_cyl("FLBase", (-3.32, -1.65, 0.02), 0.16, 0.03, mats["dark_metal"])
    add_cyl("FLPole", (-3.32, -1.65, 0.86), 0.015, 1.68, mats["brass"])
    add_sphere("FLGlobe", (-3.32, -1.65, 1.72), 0.14, mats["lamp_glow"])

    # Framed gallery abstract artworks on back wall
    add_framed_art("ArtL1", (-2.15, -d / 2 + 0.03, 1.62), 0.92, 1.15, mats, canvas_key="art1")
    add_framed_art("ArtL2", (-1.05, -d / 2 + 0.03, 1.62), 0.92, 1.15, mats, canvas_key="art2")
    add_framed_art("ArtR1", ( 2.15, -d / 2 + 0.05, 1.62), 1.35, 0.95, mats, canvas_key="art1")

    # Steel shelving unit styled with books & vases + lush indoor plants
    place_gltf("steel_frame_shelves_01", (3.62, -2.52, 0.0), rot_z_deg=-40, target_height=1.88, ground_z=0.0)
    add_book_stack("ShelfBooks1", (3.55, -2.48, 0.92), mats)
    place_potted_plant("pachira_aquatica_01", (-3.35, 2.25, 0.0), 20, 1.62, mats, "concrete")
    place_gltf("potted_plant_04", (3.42, 2.15, 0.0), rot_z_deg=-30, target_height=1.22, ground_z=0.0)
    place_potted_plant("calathea_orbifolia_01", (-3.38, -2.35, 0.0), 40, 0.88, mats, "ceramic")

    # Golden late-afternoon sunlight streaming diagonally across oak floor + balanced window sky fill
    add_sun("Sun", (math.radians(66), math.radians(18), math.radians(-32)), energy=7.2, color=(1.0, 0.87, 0.68))
    add_area_light("WinFill", (0, d / 2 - 0.1, h * 0.55), (math.radians(90), 0, 0), energy=420, size_x=w * 0.78, size_y=h * 0.72, color=(0.90, 0.95, 1.0))
    add_area_light("WarmAccent", (-1.5, -0.8, h - 0.2), (0, 0, 0), energy=150, size_x=3.5, size_y=2.5, color=(1.0, 0.90, 0.76))


def build_kitchen_scene(mats, theme="warm_oak", height=2.85):
    w, d, h = 6.8, 5.6, height
    build_room_shell(w, d, h, mats, win_front=True)

    island_mat = mats["dark_marble"] if theme == "penthouse" else mats["marble"]

    # Wood-slat accent on left wall
    add_wood_slat_wall("KitSlats", (-w / 2 + 0.01, -0.2, h / 2), 2.8, h - 0.14, "y", mats)

    # Full floor-to-ceiling designer cabinetry wall with tall appliance towers, upper cabinets, marble backsplash & LED strip
    add_box("CabTallL", (-2.20, -d / 2 + 0.35, 1.32), (1.35, 0.68, 2.64), mats["cabinet"], bevel=0.006)
    add_box("CabTallR", ( 2.20, -d / 2 + 0.35, 1.32), (1.35, 0.68, 2.64), mats["cabinet"], bevel=0.006)
    add_box("CabLowMid", (0.0, -d / 2 + 0.35, 0.45), (3.05, 0.68, 0.90), mats["cabinet"], bevel=0.006)
    add_box("CabUpMid", (0.0, -d / 2 + 0.22, 2.18), (3.05, 0.42, 0.92), mats["wood"], bevel=0.006)
    add_box("NicheCounter", (0.0, -d / 2 + 0.38, 0.92), (3.06, 0.68, 0.045), island_mat, bevel=0.006)
    add_box("NicheBack", (0.0, -d / 2 + 0.04, 1.34), (3.06, 0.04, 0.80), island_mat)
    add_box("NicheLED", (0.0, -d / 2 + 0.34, 1.71), (2.95, 0.035, 0.025), mats["led_strip"])

    # Built-in double ovens (left tower) + espresso machine on counter
    add_box("Oven1", (-2.20, -d / 2 + 0.70, 1.48), (0.62, 0.03, 0.56), mats["dark_metal"], bevel=0.005)
    add_box("Oven1Handle", (-2.20, -d / 2 + 0.74, 1.70), (0.52, 0.02, 0.02), mats["steel"])
    add_box("Oven2", (-2.20, -d / 2 + 0.70, 0.88), (0.62, 0.03, 0.45), mats["dark_metal"], bevel=0.005)
    add_box("Espresso", (-0.95, -d / 2 + 0.44, 1.12), (0.34, 0.32, 0.36), mats["steel"], bevel=0.01)
    # Backlit glass wine climate cabinet (right tower) with wine bottles
    add_box("WineRecess", (2.20, -d / 2 + 0.56, 1.38), (0.66, 0.25, 1.52), mats["dark_felt"])
    add_box("WineLED", (2.20, -d / 2 + 0.58, 2.10), (0.60, 0.03, 0.02), mats["led_strip"])
    for wy in [0.90, 1.25, 1.60, 1.92]:
        add_box(f"WineShelf_{wy}", (2.20, -d / 2 + 0.56, wy), (0.62, 0.22, 0.02), mats["wood"])
        for wx in [2.02, 2.14, 2.26, 2.38]:
            add_cyl(f"WB_{wy}_{wx}", (wx, -d / 2 + 0.58, wy + 0.14), 0.035, 0.26, mats["wine_bottle"])
    add_box("WineDoorGlass", (2.20, -d / 2 + 0.70, 1.38), (0.68, 0.02, 1.54), mats["glass"])

    # Freestanding waterfall marble & oak kitchen island
    add_box("IslandBase", (0, 0.30, 0.44), (3.15, 1.02, 0.88), mats["wood"], bevel=0.012)
    add_box("IslandTop", (0, 0.30, 0.91), (3.32, 1.18, 0.06), island_mat, bevel=0.010)
    add_box("IslandSideL", (-1.63, 0.30, 0.45), (0.06, 1.18, 0.90), island_mat, bevel=0.008)
    add_box("IslandSideR", ( 1.63, 0.30, 0.45), (0.06, 1.18, 0.90), island_mat, bevel=0.008)
    add_box("Cooktop", (-0.75, 0.30, 0.945), (0.85, 0.54, 0.012), mats["dark_metal"])
    add_box("Sink", (0.75, 0.30, 0.935), (0.65, 0.44, 0.03), mats["dark_metal"])
    add_cyl("FaucetStem", (0.75, 0.02, 1.12), 0.015, 0.36, mats["brass"])
    add_cyl("FaucetSpout", (0.75, 0.12, 1.28), 0.013, 0.20, mats["brass"], rot=(math.radians(90), 0, 0))

    # 3 sleek modern leather & black-steel bar stools (NO antique carved stools!)
    for idx, sx in enumerate([-0.92, 0.0, 0.92]):
        add_modern_bar_stool(f"BarStool_{idx}", (sx, 1.12, 0.0), mats)

    # 3 sleek modern brass & frosted-globe pendants over island (NO industrial factory lamps!)
    for idx, lx in enumerate([-0.92, 0.0, 0.92]):
        add_modern_pendant(f"KitGlobe_{idx}", (lx, 0.30, 1.88), h, mats, style="globe")

    # Styled island decor: ceramic vase, brass vase, cookbook stack, potted plants, gallery art
    place_gltf("ceramic_vase_01", (0.05, 0.38, 0.94), rot_z_deg=20, target_height=0.25, ground_z=0.94)
    place_gltf("brass_vase_01", (-0.18, 0.44, 0.94), rot_z_deg=0, target_height=0.18, ground_z=0.94)
    add_book_stack("KitBooks", (0.12, -d / 2 + 0.48, 0.945), mats)
    place_potted_plant("pachira_aquatica_01", (2.68, 1.92, 0.0), -25, 1.45, mats, "ceramic")
    place_gltf("potted_plant_04", (-2.68, 1.82, 0.0), rot_z_deg=30, target_height=1.08, ground_z=0.0)
    add_framed_art("KitArtR", (w / 2 - 0.03, 0.25, 1.55), 1.05, 1.20, mats, rot_z=math.radians(90), canvas_key="art2")

    add_sun("Sun", (math.radians(64), math.radians(-14), math.radians(-24)), energy=6.8, color=(1.0, 0.87, 0.68))
    add_area_light("WinFill", (0, d / 2 - 0.1, h * 0.55), (math.radians(90), 0, 0), energy=400, size_x=w * 0.78, size_y=h * 0.72, color=(0.90, 0.95, 1.0))
    add_area_light("CeilingFill", (0, 0, h - 0.15), (0, 0, 0), energy=150, size_x=3.5, size_y=2.5, color=(1.0, 0.91, 0.78))


def build_bedroom_scene(mats, theme="warm_oak", height=2.80):
    w, d, h = 5.8, 5.2, height
    build_room_shell(w, d, h, mats, win_front=True)

    # Wood-slat headboard feature wall
    add_wood_slat_wall("BedSlats", (0, -d / 2 + 0.01, h / 2), 3.4, h - 0.14, "x", mats)

    # Woven wool rug with border
    add_box("BedRugBorder", (0, -0.25, 0.008), (3.72, 3.32, 0.016), mats["dark_felt"])
    add_box("BedRug", (0, -0.25, 0.014), (3.58, 3.18, 0.020), mats["rug"], bevel=0.006)

    # Upholstered luxury king bed with layered bedding, throw blanket & accent pillows
    add_box("BedFrame", (0, -1.25, 0.22), (2.10, 2.25, 0.34), mats["bed_fabric"], bevel=0.05)
    add_box("Headboard", (0, -2.36, 0.74), (2.42, 0.16, 1.22), mats["bed_fabric"], bevel=0.06)
    add_box("Mattress", (0, -1.22, 0.48), (1.96, 2.08, 0.24), mats["bed_sheet"], bevel=0.06)
    add_box("Blanket", (0, -0.78, 0.54), (2.04, 1.32, 0.20), mats["blanket"], bevel=0.07)
    for px in [-0.48, 0.48]:
        add_box(f"BedPil_{px}", (px, -1.98, 0.68), (0.68, 0.38, 0.18), mats["bed_sheet"], rot=(0.25, 0, 0), bevel=0.07)
        add_box(f"BedDec_{px}", (px, -1.72, 0.66), (0.48, 0.22, 0.28), mats["pillow_accent"], rot=(0.22, 0, 0), bevel=0.06)

    for nx in [-1.50, 1.50]:
        place_gltf("ClassicNightstand_01", (nx, -2.10, 0.0), rot_z_deg=0, target_height=0.58, ground_z=0.0)
        place_gltf("desk_lamp_arm_01", (nx, -2.10, 0.58), rot_z_deg=0 if nx < 0 else 180, target_height=0.45, ground_z=0.58)
        add_modern_pendant(f"BedPend_{nx}", (nx, -2.05, 1.48), h, mats, style="globe")

    add_box("Wardrobe", (-w / 2 + 0.32, -0.2, 1.32), (0.60, 3.2, 2.56), mats["wall"], bevel=0.01)
    for gy in [-1.0, -0.2, 0.6]:
        add_box(f"WardHandle_{gy}", (-w / 2 + 0.63, gy, 1.15), (0.03, 0.02, 0.55), mats["brass"])

    place_gltf("modern_arm_chair_01", (1.95, 1.25, 0.0), rot_z_deg=-135, target_height=0.80, ground_z=0.0)
    place_gltf("side_table_01", (2.35, 0.45, 0.0), rot_z_deg=0, target_height=0.55, ground_z=0.0)
    add_book_stack("BedBooks", (2.35, 0.45, 0.55), mats)
    place_gltf("Ottoman_01", (0.0, 0.38, 0.0), rot_z_deg=0, target_height=0.44, ground_z=0.0)
    place_gltf("modern_ceiling_lamp_01", (0, -0.5, h - 0.55), rot_z_deg=0, target_height=0.55, ground_z=h - 0.55)
    add_framed_art("BedArt", (0, -d / 2 + 0.06, 1.82), 1.35, 0.78, mats, canvas_key="art1")
    place_potted_plant("pachira_aquatica_01", (-2.15, 1.85, 0.0), 15, 1.35, mats, "ceramic")

    add_sun("Sun", (math.radians(65), math.radians(16), math.radians(-28)), energy=6.6, color=(1.0, 0.87, 0.68))
    add_area_light("WinFill", (0, d / 2 - 0.1, h * 0.55), (math.radians(90), 0, 0), energy=380, size_x=w * 0.75, size_y=h * 0.72, color=(0.90, 0.95, 1.0))
    add_area_light("WarmBed", (0, -0.6, h - 0.15), (0, 0, 0), energy=140, size_x=3.0, size_y=2.5, color=(1.0, 0.90, 0.76))


def build_bath_scene(mats, theme="bel_etage", height=2.85):
    w, d, h = 4.8, 4.4, height
    bath_mats = dict(mats)
    bath_mats["floor"] = mats["tile"]
    bath_mats["accent_wall"] = mats["marble"]
    build_room_shell(w, d, h, bath_mats, win_front=True)

    add_box("TubOuter", (-0.65, 1.15, 0.32), (1.76, 0.84, 0.60), mats["ceramic"], bevel=0.16)
    add_cyl("TubFaucet", (-1.58, 1.15, 0.48), 0.022, 0.95, mats["brass"])

    add_box("VanityCab", (0.2, -d / 2 + 0.32, 0.52), (2.2, 0.56, 0.56), mats["wood"], bevel=0.012)
    add_box("VanityTop", (0.2, -d / 2 + 0.32, 0.82), (2.28, 0.60, 0.05), mats["marble"], bevel=0.008)
    for bx in [-0.35, 0.75]:
        add_cyl(f"Basin_{bx}", (bx, -d / 2 + 0.34, 0.91), 0.22, 0.14, mats["ceramic"])
        add_cyl(f"Tap_{bx}", (bx, -d / 2 + 0.12, 0.98), 0.015, 0.24, mats["brass"])
        add_cyl(f"MirrorBack_{bx}", (bx, -d / 2 + 0.03, 1.56), 0.40, 0.02, mats["led_strip"], rot=(math.radians(90), 0, 0))
        add_cyl(f"Mirror_{bx}", (bx, -d / 2 + 0.05, 1.56), 0.37, 0.02, mats["chrome"], rot=(math.radians(90), 0, 0))

    add_box("ShowerGlass", (1.15, 0.35, 1.15), (0.03, 1.55, 2.25), mats["glass"])
    add_box("ShowerFrame", (1.15, 0.35, 2.28), (0.05, 1.58, 0.04), mats["dark_metal"])
    add_box("RainHead", (1.85, 0.35, h - 0.12), (0.35, 0.35, 0.03), mats["brass"])

    place_gltf("wooden_stool_01", (-1.65, -0.35, 0.0), rot_z_deg=20, target_height=0.46, ground_z=0.0)
    place_gltf("potted_plant_04", (-1.85, 1.55, 0.0), rot_z_deg=0, target_height=1.10, ground_z=0.0)
    place_potted_plant("calathea_orbifolia_01", (1.85, -1.65, 0.0), 35, 0.75, mats, "ceramic")
    place_gltf("ceramic_vase_01", (0.20, -d / 2 + 0.30, 0.85), rot_z_deg=0, target_height=0.22, ground_z=0.85)

    add_sun("Sun", (math.radians(65), math.radians(-12), math.radians(-22)), energy=6.4, color=(1.0, 0.88, 0.70))
    add_area_light("WinFill", (0, d / 2 - 0.1, h * 0.55), (math.radians(90), 0, 0), energy=380, size_x=w * 0.72, size_y=h * 0.72, color=(0.90, 0.96, 1.0))
    add_area_light("SpaCeiling", (0, 0, h - 0.15), (0, 0, 0), energy=160, size_x=2.8, size_y=2.4, color=(1.0, 0.92, 0.80))


def build_outdoor_scene(mats, kind="terrace"):
    """Sunlit terrace/balcony/rooftop opening directly onto the real 4K photographic rolling hills HDRI."""
    w = 9.5 if kind == "rooftop" else (7.6 if kind == "terrace" else 6.8)
    d = 5.4 if kind == "rooftop" else (4.4 if kind == "terrace" else 3.2)

    add_box("Deck", (0, 0, -0.05), (w, d, 0.12), mats["deck"])
    add_box("FacadeWall", (0, -d / 2 - 0.35, 1.65), (w + 3.0, 0.5, 3.6), mats["facade"])
    add_wood_slat_wall("ExtSlats", (w * 0.38, -d / 2 - 0.08, 1.45), 1.6, 2.9, "x", mats)
    add_box("DoorGlass", (0, -d / 2 - 0.08, 1.35), (w * 0.62, 0.05, 2.55), mats["glass"])
    add_box("DoorFrame", (0, -d / 2 - 0.06, 2.66), (w * 0.64, 0.12, 0.08), mats["dark_metal"])
    for mx in [-w * 0.15, w * 0.15]:
        add_box(f"DMul_{mx}", (mx, -d / 2 - 0.06, 1.35), (0.06, 0.10, 2.55), mats["dark_metal"])

    if kind in ("rooftop", "terrace"):
        for px in [-w * 0.42, w * 0.42]:
            add_box(f"PergPost_{px}", (px, d / 2 - 0.25, 1.45), (0.14, 0.14, 2.9), mats["dark_metal"])
        add_box("PergBeamF", (0, d / 2 - 0.25, 2.88), (w * 0.88, 0.16, 0.16), mats["dark_metal"])
        for slat in range(11):
            sy = -d / 2 + 0.3 + slat * ((d - 0.6) / 10.0)
            add_box(f"Slat_{slat}", (0, sy, 2.92), (w * 0.85, 0.08, 0.10), mats["wood"])
    else:
        add_box("BalcRoof", (0, 0, 2.95), (w + 0.4, d + 0.3, 0.22), mats["facade"])

    # Sleek ultra-clear glass balustrade
    add_box("GlassF", (0, d / 2 - 0.04, 0.54), (w, 0.025, 1.06), mats["glass"])
    add_box("RailF", (0, d / 2 - 0.04, 1.08), (w, 0.045, 0.04), mats["dark_metal"])
    for sx in [-w / 2 + 0.04, w / 2 - 0.04]:
        add_box(f"GlassS_{sx}", (sx, 0, 0.54), (0.025, d, 1.06), mats["glass"])
        add_box(f"RailS_{sx}", (sx, 0, 1.08), (0.045, d, 0.04), mats["dark_metal"])

    # Outdoor rug + Poly Haven modern outdoor dining & lounge furniture + lanterns + lush planters
    add_box("OutRug", (-1.8, 0.1, 0.012), (2.8, 2.2, 0.016), mats["rug"])
    place_gltf("outdoor_table_chair_set_01", (2.0, 0.15, 0.0), rot_z_deg=-15, target_height=0.88, ground_z=0.0)
    add_modern_sofa("OutdoorSofa", (-1.85, -0.55, 0.0), 15, mats, is_outdoor=True)
    place_gltf("coffee_table_round_01", (-1.65, 0.65, 0.0), rot_z_deg=0, target_height=0.42, ground_z=0.0)
    place_gltf("Lantern_01", (-1.65, 0.65, 0.42), rot_z_deg=0, target_height=0.32, ground_z=0.42)
    place_potted_plant("pachira_aquatica_01", (-w / 2 + 0.65, d / 2 - 0.65, 0.0), 10, 1.65, mats, "concrete")
    place_gltf("potted_plant_02", (w / 2 - 0.65, d / 2 - 0.65, 0.0), rot_z_deg=-20, target_height=1.40, ground_z=0.0)
    place_potted_plant("potted_plant_01", (0.0, d / 2 - 0.55, 0.0), 45, 1.18, mats, "concrete")

    add_sun("Sun", (math.radians(56), math.radians(18), math.radians(-35)), energy=6.2, color=(1.0, 0.89, 0.72))
    add_area_light("OutBounce", (0, 0.8, 2.6), (0, 0, 0), energy=220, size_x=5.0, size_y=3.0, color=(0.98, 0.99, 1.0))


def build_stairwell_scene(mats, level="foyer_eg"):
    """
    Modern architectural shared Entrance Foyer (EG) & Staircase Landings (1. OG, Penthouse):
    - Large-format stone tile floor, architectural concrete & oak-slat feature walls
    - Floating oak-tread staircase with glass & matte-black steel railing
    - Brushed stainless elevator door with floor indicator
    - Tall vertical daylight stairwell window showing real rolling hills HDRI
    - Entrance door + mailbox/intercom panel (EG), Apartment entrance door on every floor
    """
    w, d, h = 5.4, 5.2, 3.05
    stair_mats = dict(mats)
    stair_mats["floor"] = mats["tile"]
    stair_mats["wall"] = mats["concrete"]
    add_box("Floor", (0, 0, -0.05), (w + 0.4, d + 0.4, 0.1), stair_mats["floor"])

    # Ceiling (with architectural daylight skylight on Penthouse level!)
    if level == "stairs_ph":
        add_box("CeilL", (-1.55, 0, h + 0.05), (2.4, d + 0.4, 0.1), mats["ceiling"])
        add_box("CeilR", ( 1.55, 0, h + 0.05), (2.4, d + 0.4, 0.1), mats["ceiling"])
        add_box("SkylightFrame", (0, 0, h + 0.04), (1.5, 2.8, 0.12), mats["dark_metal"])
        add_area_light("Skylight", (0, 0, h + 0.12), (0, 0, 0), energy=360, size_x=1.3, size_y=2.6, color=(0.94, 0.97, 1.0))
    else:
        add_box("Ceiling", (0, 0, h + 0.05), (w + 0.4, d + 0.4, 0.1), mats["ceiling"])

    # Walls with tall daylight window on front wall (y = +d/2)
    add_box("WallBack", (0, -d / 2 - 0.1, h / 2), (w + 0.4, 0.2, h + 0.2), mats["wall"])
    add_box("WallLeft", (-w / 2 - 0.1, 0, h / 2), (0.2, d + 0.4, h + 0.2), stair_mats["wall"])
    add_box("WallRight", (w / 2 + 0.1, 0, h / 2), (0.2, d + 0.4, h + 0.2), mats["wall"])
    # Front wall with tall architectural daylight stairwell glazing (center)
    add_box("FrontL", (-1.95, d / 2 + 0.1, h / 2), (1.6, 0.2, h + 0.2), stair_mats["wall"])
    add_box("FrontR", ( 1.95, d / 2 + 0.1, h / 2), (1.6, 0.2, h + 0.2), stair_mats["wall"])
    add_box("FrontHead", (0, d / 2 + 0.1, h - 0.12), (2.4, 0.2, 0.24), stair_mats["wall"])
    add_box("StairWinFrameL", (-1.12, d / 2 + 0.05, h / 2), (0.06, 0.10, h), mats["dark_metal"])
    add_box("StairWinFrameR", ( 1.12, d / 2 + 0.05, h / 2), (0.06, 0.10, h), mats["dark_metal"])
    add_box("StairWinTransom", (0, d / 2 + 0.05, 1.50), (2.24, 0.09, 0.05), mats["dark_metal"])

    # Oak-slat accent panel on right wall
    add_wood_slat_wall("HallSlats", (w / 2 - 0.04, 0.0, h / 2), 2.2, h - 0.14, "y", mats)

    # Brushed steel Elevator Door on left wall (x = -w/2 + 0.05, y = -0.7)
    add_box("ElevFrame", (-w / 2 + 0.04, -0.75, 1.18), (0.08, 1.24, 2.36), mats["dark_metal"])
    add_box("ElevDoorL", (-w / 2 + 0.06, -1.02, 1.14), (0.05, 0.54, 2.24), mats["steel"])
    add_box("ElevDoorR", (-w / 2 + 0.06, -0.48, 1.14), (0.05, 0.54, 2.24), mats["steel"])
    add_box("ElevCall",  (-w / 2 + 0.06, -0.02, 1.12), (0.03, 0.10, 0.24), mats["brass"])
    add_box("ElevInd",   (-w / 2 + 0.06, -0.75, 2.48), (0.03, 0.28, 0.12), mats["led_strip"])

    # Apartment Entrance Door (solid architectural oak + brass handle) on right wall (x = +w/2 - 0.05, y = -1.15)
    add_box("AptFrame", (w / 2 - 0.04, -1.35, 1.16), (0.08, 1.14, 2.32), mats["dark_metal"])
    add_box("AptDoor",  (w / 2 - 0.06, -1.35, 1.13), (0.06, 1.02, 2.24), mats["wood"], bevel=0.006)
    add_cyl("AptHandle", (w / 2 - 0.11, -0.96, 1.05), 0.014, 0.14, mats["brass"], rot=(0, math.radians(90), 0))
    add_box("AptPlaque", (w / 2 - 0.08, -1.35, 1.58), (0.02, 0.22, 0.09), mats["brass"])

    # Floating Oak-Tread Staircase with Glass & Matte-Black Steel Railing on left-front side
    if level in ("foyer_eg", "stairs_og1"):
        # Ascending flight going UP toward +Y / left
        for step in range(11):
            sy = 0.25 + step * 0.24
            sz = 0.16 + step * 0.19
            add_box(f"StairUp_{step}", (-1.80, sy, sz), (1.15, 0.26, 0.055), mats["wood"], bevel=0.005)
        # Inclined steel stringer + glass balustrade
        add_box("StringerUp", (-1.22, 1.45, 1.12), (0.06, 3.1, 0.20), mats["dark_metal"], rot=(math.radians(38), 0, 0))
        add_box("RailGlassUp", (-1.22, 1.45, 1.72), (0.025, 3.0, 0.95), mats["glass"], rot=(math.radians(38), 0, 0))
        add_box("HandrailUp", (-1.22, 1.45, 2.20), (0.045, 3.05, 0.04), mats["dark_metal"], rot=(math.radians(38), 0, 0))

    if level in ("stairs_og1", "stairs_ph"):
        # Stairwell opening guard glass railing looking down (front-right)
        add_box("WellGlass", (1.25, 1.55, 0.54), (0.025, 1.9, 1.06), mats["glass"])
        add_box("WellRail",  (1.25, 1.55, 1.08), (0.045, 1.95, 0.04), mats["dark_metal"])
        # Steps descending below floor level
        for step in range(6):
            sy = 0.75 + step * 0.26
            sz = -0.18 - step * 0.19
            add_box(f"StairDn_{step}", (1.85, sy, sz), (1.12, 0.26, 0.055), mats["wood"])

    if level == "foyer_eg":
        # Ground-floor Main Glass Entrance Door on back wall (y = -d/2) + Mailboxes & Intercom Panel!
        add_box("MainDoorFrame", (-0.35, -d / 2 + 0.05, 1.24), (1.55, 0.12, 2.48), mats["dark_metal"])
        add_box("MainDoorGlass", (-0.35, -d / 2 + 0.05, 1.22), (1.35, 0.04, 2.34), mats["glass"])
        add_cyl("MainPullBar",   ( 0.15, -d / 2 + 0.12, 1.15), 0.018, 1.35, mats["steel"])
        # Modern brushed-steel & brass 3-unit Mailbox + Video Intercom Wall Panel
        add_box("MailPanel", (1.25, -d / 2 + 0.08, 1.38), (0.92, 0.14, 0.76), mats["steel"], bevel=0.008)
        for mi, my in enumerate([1.60, 1.38, 1.16]):
            add_box(f"MailSlot_{mi}", (1.25, -d / 2 + 0.155, my), (0.76, 0.02, 0.04), mats["dark_metal"])
            add_box(f"MailTag_{mi}",  (1.02, -d / 2 + 0.155, my - 0.05), (0.18, 0.015, 0.03), mats["brass"])
        # Modern lobby bench + lush potted olive/ficus tree
        place_gltf("Ottoman_01", (1.95, 1.35, 0.0), rot_z_deg=-90, target_height=0.45, ground_z=0.0)
        place_potted_plant("pachira_aquatica_01", (1.95, 2.05, 0.0), 25, 1.65, mats, "concrete")
    else:
        add_framed_art("HallArt", (0.0, -d / 2 + 0.04, 1.62), 1.30, 0.95, mats, canvas_key="art1")
        place_potted_plant("potted_plant_01", (2.05, 2.05, 0.0), -20, 1.25, mats, "ceramic")

    # Modern architectural linear pendant & warm wall sconces
    add_modern_pendant("HallPend", (0.0, 0.0, 2.25), h, mats, style="globe")
    add_box("Sconce1", (-0.85, -d / 2 + 0.06, 1.85), (0.08, 0.06, 0.36), mats["lamp_glow"])
    add_box("Sconce2", ( 0.85, -d / 2 + 0.06, 1.85), (0.08, 0.06, 0.36), mats["lamp_glow"])

    add_sun("Sun", (math.radians(60), math.radians(15), math.radians(-20)), energy=5.8, color=(1.0, 0.89, 0.72))
    add_area_light("StairWinLight", (0, d / 2 - 0.1, h * 0.55), (math.radians(90), 0, 0), energy=360, size_x=2.2, size_y=2.6, color=(0.92, 0.96, 1.0))
    add_area_light("HallWarm", (0, -0.3, h - 0.15), (0, 0, 0), energy=150, size_x=2.6, size_y=2.6, color=(1.0, 0.91, 0.78))


SCENES = {
    # Shared Entrance Foyer & Staircase Landings
    "foyer_eg":    ("stairwell", "warm_oak",  3.05, False, (0.05, -0.15, 1.56), 0.0, "autumn_hill_view.hdr"),
    "stairs_og1":  ("stairwell", "bel_etage", 3.05, False, (0.05, -0.25, 1.56), 0.0, "autumn_hill_view.hdr"),
    "stairs_ph":   ("stairwell", "penthouse", 3.05, False, (0.05, -0.25, 1.56), 0.0, "autumn_hill_view.hdr"),

    # WE 01: Erdgeschoss Gartenresidenz
    "we1_living":  ("living",  "warm_oak",  2.85, False, (0.30, -0.30, 1.55), 0.0, "autumn_hill_view.hdr"),
    "we1_kitchen": ("kitchen", "warm_oak",  2.85, False, (-0.05, 1.55, 1.55), math.radians(180), "autumn_hill_view.hdr"),
    "we1_bedroom": ("bedroom", "warm_oak",  2.80, False, (0.15,  0.95, 1.50), math.radians(180), "autumn_hill_view.hdr"),
    "we1_terrace": ("terrace", "warm_oak",  2.90, False, (0.0,   0.25, 1.55), 0.0, "autumn_hill_view.hdr"),

    # WE 02: 1. OG Bel Etage
    "we2_living":  ("living",  "bel_etage", 2.85, False, (0.25, -0.25, 1.55), 0.0, "autumn_hilly_field.hdr"),
    "we2_bath":    ("bath",    "bel_etage", 2.85, False, (-0.15,-0.35, 1.52), 0.0, "autumn_hilly_field.hdr"),
    "we2_bedroom": ("bedroom", "bel_etage", 2.80, False, (-0.15, 0.95, 1.50), math.radians(180), "autumn_hilly_field.hdr"),
    "we2_balcony": ("balcony", "bel_etage", 2.95, False, (0.0,   0.15, 1.55), 0.0, "autumn_hilly_field.hdr"),

    # WE 03: Penthouse Weinberg-Suite
    "we3_living":  ("living",  "penthouse", 3.10, True,  (0.30, -0.25, 1.58), 0.0, "autumn_hill_view.hdr"),
    "we3_kitchen": ("kitchen", "penthouse", 3.10, False, (0.10,  1.55, 1.58), math.radians(180), "autumn_hill_view.hdr"),
    "we3_bath":    ("bath",    "penthouse", 3.10, False, (-0.10,-0.35, 1.55), 0.0, "autumn_hill_view.hdr"),
    "we3_rooftop": ("rooftop", "penthouse", 3.00, False, (0.0,   0.30, 1.58), 0.0, "autumn_hill_view.hdr"),
}

GALLERY_STILLS = [
    ("gallery_living",  "we3_living",  (-2.7, -1.9, 1.45), math.radians(-38), -4.0, 22.0),
    ("gallery_kitchen", "we1_kitchen", (-2.4,  1.8, 1.50), math.radians(-135), -6.0, 24.0),
    ("gallery_bath",    "we2_bath",    ( 1.7, -1.6, 1.45), math.radians(42),  -8.0, 22.0),
    ("gallery_rooftop", "we3_rooftop", (-3.2, -1.5, 1.55), math.radians(-35), -5.0, 24.0),
]


def build_named_scene(key):
    kind, theme, h, corner, cam_loc, cam_rot, hdri = SCENES[key]
    clear_scene()
    setup_world(hdri, strength=1.55, rot_z=0.35)
    mats = create_material_library(theme)
    if kind == "living":
        build_living_scene(mats, theme=theme, height=h, corner_glass=corner)
    elif kind == "kitchen":
        build_kitchen_scene(mats, theme=theme, height=h)
    elif kind == "bedroom":
        build_bedroom_scene(mats, theme=theme, height=h)
    elif kind == "bath":
        build_bath_scene(mats, theme=theme, height=h)
    elif kind == "stairwell":
        build_stairwell_scene(mats, level=key)
    else:
        build_outdoor_scene(mats, kind=kind)
    return cam_loc, cam_rot


def render_one_pano(key, samples=22, res_x=2048, res_y=1024):
    t0 = time.time()
    cam_loc, cam_rot = build_named_scene(key)
    exp = 0.28 if SCENES[key][0] in ("terrace", "balcony", "rooftop") else 0.45
    setup_cycles(samples=samples, res_x=res_x, res_y=res_y, exposure=exp)
    add_camera(cam_loc, rot_z=cam_rot, is_pano=True)
    out_path = os.path.join(PANO_OUT, f"{key}.jpg")
    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t0
    sz = os.path.getsize(out_path) / 1024.0
    print(f"[PANO] {key} -> {out_path} ({sz:.0f} KB, {dt:.1f}s)", flush=True)


def render_gallery_still(name, scene_key, loc, rot_z, pitch, lens, samples=30):
    t0 = time.time()
    build_named_scene(scene_key)
    exp = 0.28 if SCENES[scene_key][0] in ("terrace", "balcony", "rooftop") else 0.45
    setup_cycles(samples=samples, res_x=1280, res_y=800, exposure=exp)
    add_camera(loc, rot_z=rot_z, is_pano=False, lens=lens, pitch=pitch)
    out_path = os.path.join(GALLERY_OUT, f"{name}.jpg")
    bpy.context.scene.render.filepath = out_path
    bpy.ops.render.render(write_still=True)
    dt = time.time() - t0
    sz = os.path.getsize(out_path) / 1024.0
    print(f"[STILL] {name} -> {out_path} ({sz:.0f} KB, {dt:.1f}s)", flush=True)


if __name__ == "__main__":
    argv = sys.argv
    args = argv[argv.index("--") + 1:] if "--" in argv else []
    mode = args[0] if args else "all"
    if mode == "panos":
        keys = args[1:] if len(args) > 1 else list(SCENES.keys())
        for k in keys:
            render_one_pano(k, samples=22, res_x=2048, res_y=1024)
    elif mode == "gallery":
        for name, sk, loc, rz, pitch, lens in GALLERY_STILLS:
            render_gallery_still(name, sk, loc, rz, pitch, lens, samples=30)
    elif mode == "all":
        for k in SCENES.keys():
            render_one_pano(k, samples=22, res_x=2048, res_y=1024)
        for name, sk, loc, rz, pitch, lens in GALLERY_STILLS:
            render_gallery_still(name, sk, loc, rz, pitch, lens, samples=30)
