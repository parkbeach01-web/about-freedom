# 생각의 숲 3D 모델 만들기 (Blender 5.x)
# - 블렌더 Scripting 탭에서 그대로 실행하거나, 터미널에서: blender -b -P assets/room/make_assets.py
# - 만든 모델은 이 파일 옆에 .glb로 저장됨: tree_pine, tree_round, log_seat, pebble, boat
# - 색은 정점 색(Col)으로 칠해서 사이트(room3d.js)에서 재질 하나로 가볍게 그림
import bpy, bmesh, math, random, os
from mathutils import Vector, Matrix, noise

OUT = os.path.dirname(os.path.abspath(__file__)) if "__file__" in dir() else bpy.path.abspath("//")

if bpy.app.background:  # 터미널 실행: 기본 장면을 비우고 사용
    scn = bpy.context.scene
else:  # 블렌더 화면에서 실행: 지금 장면은 그대로 두고 새 장면에서 작업
    scn = bpy.data.scenes.get("about_freedom_assets") or bpy.data.scenes.new("about_freedom_assets")
    bpy.context.window.scene = scn
for o in list(scn.collection.all_objects):
    bpy.data.objects.remove(o, do_unlink=True)

mat = bpy.data.materials.get("af_vcol") or bpy.data.materials.new("af_vcol")
mat.use_nodes = True
nt = mat.node_tree
bsdf = nt.nodes.get("Principled BSDF")
ca = nt.nodes.get("af_ca") or nt.nodes.new("ShaderNodeVertexColor")
ca.name = "af_ca"; ca.layer_name = "Col"
nt.links.new(ca.outputs["Color"], bsdf.inputs["Base Color"])


def lerp(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))
def hexc(h): return ((h >> 16 & 255) / 255, (h >> 8 & 255) / 255, (h & 255) / 255)


def finish(bm, name, colfn, smooth=False):
    bmesh.ops.triangulate(bm, faces=bm.faces[:])
    bm.normal_update()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me); bm.free()
    attr = me.color_attributes.new("Col", 'BYTE_COLOR', 'CORNER')
    for poly in me.polygons:
        c = colfn(poly)
        for li in poly.loop_indices:
            attr.data[li].color = (c[0], c[1], c[2], 1)
        poly.use_smooth = smooth
    me.materials.append(mat)
    ob = bpy.data.objects.new(name, me)
    scn.collection.objects.link(ob)
    return ob


def wobble(bm, amt, seed, above=None, scale=1.7):
    for v in bm.verts:
        if above is not None and v.co.z <= above:
            continue
        v.co += noise.noise_vector(v.co * scale + Vector((seed, seed * 2, seed * 3))) * amt


def pine(name, seed):
    """층층이 처진 가지를 가진 소나무 (높이 약 5.3)"""
    random.seed(seed)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.2, radius2=0.11, depth=1.7, matrix=Matrix.Translation((0, 0, 0.85)))
    tiers = [(1.2, 1.6, 1.8), (2.2, 1.28, 1.6), (3.1, 0.95, 1.4), (3.9, 0.62, 1.15), (4.55, 0.32, 0.8)]
    for i, (z, r, h) in enumerate(tiers):
        res = bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=r, radius2=0.0, depth=h,
                                    matrix=Matrix.Translation((0, 0, z + h / 2)) @ Matrix.Rotation(i * 0.5, 4, 'Z'))
        for v in res['verts']:
            if v.co.z < z + 0.05:  # 가지 끝: 아래로 처지고 들쭉날쭉
                a = math.atan2(v.co.y, v.co.x)
                k = 1 + 0.13 * math.sin(a * 6 + seed + i)
                v.co.x *= k; v.co.y *= k
                v.co.z -= 0.22 + 0.1 * math.sin(a * 3 + i)
    wobble(bm, 0.04, seed, above=0.1)
    trunk, d1, d2, tip = hexc(0x4a3424), hexc(0x1d3a2b), hexc(0x2f5a3b), hexc(0x6a9455)

    def col(p):
        c = p.center
        if c.z < 1.25 and math.hypot(c.x, c.y) < 0.26:
            return trunk
        base = lerp(d1, d2, min(1, c.z / 5))
        return lerp(base, tip, max(0, p.normal.z) * 0.5 + 0.08 * random.random())
    return finish(bm, name, col)


def roundtree(name, seed):
    """뭉게뭉게 둥근 활엽수 (높이 약 4.7)"""
    random.seed(seed)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.24, radius2=0.12, depth=2.6, matrix=Matrix.Translation((0, 0, 1.3)))
    for ang, z, ln in ((0.6, 1.9, 0.9), (2.8, 2.1, 0.8), (4.6, 1.8, 0.7)):  # 작은 가지
        m = Matrix.Translation((math.cos(ang) * 0.25, math.sin(ang) * 0.25, z)) @ Matrix.Rotation(ang, 4, 'Z') @ Matrix.Rotation(0.9, 4, 'Y')
        bmesh.ops.create_cone(bm, cap_ends=True, segments=5, radius1=0.07, radius2=0.03, depth=ln, matrix=m @ Matrix.Translation((0, 0, ln / 2)))
    blobs = [((0, 0, 3.05), 1.3), ((0.8, 0.25, 2.65), 0.95), ((-0.7, -0.3, 2.75), 1.0), ((0.15, 0.6, 3.75), 0.9), ((-0.25, -0.35, 3.95), 0.78), ((0.3, -0.75, 2.9), 0.8)]
    for (x, y, z), r in blobs:
        bmesh.ops.create_icosphere(bm, subdivisions=2, radius=r, matrix=Matrix.Translation((x, y, z)))
    wobble(bm, 0.11, seed, above=2.0, scale=1.3)
    trunk, d1, d2, hi = hexc(0x4e3726), hexc(0x29472d), hexc(0x4b7239), hexc(0xa3b95e)

    def col(p):
        c = p.center
        if c.z < 2.05 and math.hypot(c.x, c.y) < 0.95 and (c.z < 1.7 or math.hypot(c.x, c.y) < 0.35):
            return trunk
        return lerp(lerp(d1, d2, min(1, (c.z - 1.8) / 2.6)), hi, max(0, p.normal.z) ** 2 * 0.5)
    return finish(bm, name, col, smooth=True)


def log_seat(name):
    """앉을 수 있는 통나무 (길이 2, 위가 평평하게 깎임)"""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=0.3, radius2=0.27, depth=2.0, matrix=Matrix.Rotation(math.pi / 2, 4, 'Y'))
    for v in bm.verts:  # 앉는 면을 살짝 평평하게
        if v.co.z > 0.25:
            v.co.z = 0.25 + (v.co.z - 0.25) * 0.3
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.08, radius2=0.035, depth=0.35, matrix=Matrix.Translation((0.45, 0.2, 0.2)) @ Matrix.Rotation(-0.8, 4, 'X'))
    wobble(bm, 0.02, 3)
    for v in bm.verts:
        v.co.z += 0.29
    bark, bark2, wood, ring = hexc(0x4a3222), hexc(0x614330), hexc(0xd2b083), hexc(0xa3815a)

    def col(p):
        if abs(p.normal.x) > 0.8 and abs(p.center.x) > 0.9:
            r = math.hypot(p.center.y, p.center.z - 0.29)
            return wood if r < 0.13 else ring
        if p.normal.z > 0.97 and p.center.z > 0.5:
            return lerp(wood, ring, 0.4)
        return lerp(bark, bark2, 0.5 + 0.5 * math.sin(p.center.x * 9 + p.center.y * 20))
    return finish(bm, name, col)


def pebble(name):
    """돌탑에 쓰는 매끈한 조약돌 (지름 2, 높이 1 정도 — 사이트에서 크기 조절)"""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=3, radius=1.0)
    for v in bm.verts:
        v.co.y *= 0.86; v.co.z *= 0.5
        v.co += noise.noise_vector(v.co * 1.1) * 0.05
    a, b = hexc(0xcdc6b8), hexc(0xa29b8e)
    return finish(bm, name, lambda p: lerp(a, b, 0.5 + 0.5 * noise.noise(p.center * 2.5)), smooth=True)


def boat(name):
    """작은 나룻배: 판자 줄무늬 선체 + 테두리 + 의자 2개 + 노 (길이 3.4)"""
    bm = bmesh.new()
    ST, SEG, L = 15, 12, 3.4
    rings = []
    for i in range(ST):
        t = i / (ST - 1)
        y = (t - 0.5) * L
        w = 0.8 * math.sin(math.pi * (0.07 + 0.86 * t)) ** 0.65
        d = 0.42 * (0.5 + 0.5 * math.sin(math.pi * t))
        rise = 0.24 * ((2 * t - 1) ** 4)
        rings.append([bm.verts.new((-math.cos(math.pi * j / SEG) * w, y, -math.sin(math.pi * j / SEG) * d + rise + 0.42)) for j in range(SEG + 1)])
    for i in range(ST - 1):
        for j in range(SEG):
            bm.faces.new((rings[i][j], rings[i + 1][j], rings[i + 1][j + 1], rings[i][j + 1]))
    for ring in (rings[0], rings[-1]):
        bm.faces.new(ring)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bmesh.ops.solidify(bm, geom=bm.faces[:], thickness=0.05)
    for yy in (-0.55, 0.5):
        bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0, yy, 0.36)) @ Matrix.Diagonal((1.3, 0.28, 0.05, 1)))
    bmesh.ops.create_cone(bm, cap_ends=True, segments=6, radius1=0.03, radius2=0.03, depth=2.4, matrix=Matrix.Translation((0.35, -0.1, 0.5)) @ Matrix.Rotation(1.45, 4, 'X') @ Matrix.Rotation(0.15, 4, 'Y'))
    bmesh.ops.create_cube(bm, size=1, matrix=Matrix.Translation((0.38, 1.05, 0.55)) @ Matrix.Rotation(1.45, 4, 'X') @ Matrix.Diagonal((0.16, 0.5, 0.025, 1)))
    wood, wood2, inside, rim = hexc(0x6b4a30), hexc(0x80593a), hexc(0x9c7852), hexc(0x3e2a1c)

    def col(p):
        c = p.center
        if c.z > 0.62:
            return rim
        if p.normal.z > 0.6 and c.z > 0.3:
            return inside
        return lerp(wood, wood2, int((c.z + 0.1) / 0.09) % 2)
    return finish(bm, name, col)


objs = [pine("tree_pine", 1), roundtree("tree_round", 2), log_seat("log_seat"), pebble("pebble"), boat("boat")]
for o in objs:
    for x in scn.objects:
        x.select_set(False)
    o.select_set(True)
    try:
        bpy.context.view_layer.objects.active = o
    except Exception:
        pass
    bpy.ops.export_scene.gltf(filepath=os.path.join(OUT, o.name + ".glb"), export_format='GLB', use_selection=True,
                              export_normals=False, export_vertex_color='ACTIVE', export_materials='NONE', export_yup=True)
    print(o.name, len(o.data.polygons), "faces")
