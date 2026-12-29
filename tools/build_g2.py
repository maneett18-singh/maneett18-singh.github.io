"""Convert AgiBot's published G2 description into the web model used by the hero.

usage: python build_g2.py <expanded.urdf> <mesh_root> <out_dir>

Writes g2_raw.glb (one node per mesh file and material) and g2.json (links and joints).
Source: github.com/AgibotTech/genie_sim_robot_model, commit fb6de335, Apache-2.0.
Then: gltfpack -i g2_raw.glb -o g2.glb -cc -kn -km
"""
import json, os, sys
import xml.etree.ElementTree as ET
import numpy as np, trimesh, fast_simplification
from trimesh.visual.material import PBRMaterial
from trimesh.visual import TextureVisuals

urdf, mesh_root, out = sys.argv[1:4]
root = ET.parse(urdf).getroot()
nums = lambda s: [float(x) for x in s.split()]

MAT = {(195, 195, 195): 'shell', (0, 0, 0): 'dark', (250, 110, 0): 'accent', (71, 70, 67): 'metal',
       (112, 112, 112): 'steel', (23, 23, 23): 'dark', (10, 10, 10): 'dark'}

def keep(key, n):
    if 'inner_link3' in key or 'outer_link3' in key: r = 0.06
    elif 'omnipicker' in key: r = 0.22
    elif key.startswith('arm'): r = 0.42
    else: r = 1.0
    return max(int(n * r), min(n, 200))

scene, done, links = trimesh.Scene(), {}, {}

def add_mesh(path):
    key = os.path.relpath(path, mesh_root).rsplit('.', 1)[0].replace('/', '_')
    if key in done: return key
    loaded = trimesh.load(path)
    groups = {}
    for node in loaded.graph.nodes_geometry:
        tf, geom = loaded.graph[node]
        g = loaded.geometry[geom].copy(); g.apply_transform(tf)
        c = tuple(int(v) for v in np.asarray(g.visual.material.main_color)[:3])
        groups.setdefault(MAT.get(c, 'dark'), []).append((g.vertices, g.faces))
    parts = []
    for mat, gs in groups.items():
        v, f, o = [], [], 0
        for a, b in gs: v.append(a); f.append(b + o); o += len(a)
        m = trimesh.Trimesh(np.vstack(v), np.vstack(f), process=False)
        m.merge_vertices(merge_tex=True, merge_norm=True, digits_vertex=5)
        m.update_faces(m.nondegenerate_faces()); m.remove_unreferenced_vertices()
        t = keep(key, len(m.faces))
        if t < len(m.faces):
            nv, nf = fast_simplification.simplify(m.vertices.astype('f4'), m.faces, target_count=t, agg=4)
            m = trimesh.Trimesh(nv, nf, process=False)
        m = trimesh.graph.smooth_shade(m, angle=np.radians(32))
        m.visual = TextureVisuals(material=PBRMaterial(name=mat))
        m.vertex_normals
        name = f'{key}__{mat}'
        scene.add_geometry(m, node_name=name, geom_name=name)
        parts.append(name)
    done[key] = parts
    return key

for l in root.findall('link'):
    vis = []
    for v in l.findall('visual'):
        mesh = v.find('geometry/mesh')
        if mesh is None: continue
        path = os.path.join(mesh_root, mesh.get('filename').split('/meshes/')[1])
        o = v.find('origin')
        vis.append(dict(mesh=add_mesh(path), xyz=nums(o.get('xyz')) if o is not None else [0, 0, 0],
                        rpy=nums(o.get('rpy')) if o is not None else [0, 0, 0],
                        scale=nums(mesh.get('scale')) if mesh.get('scale') else [1, 1, 1]))
    links[l.get('name')] = vis

joints = []
for j in root.findall('joint'):
    o, a, lim, mim = (j.find(k) for k in ('origin', 'axis', 'limit', 'mimic'))
    d = dict(name=j.get('name'), type=j.get('type'), parent=j.find('parent').get('link'), child=j.find('child').get('link'),
             xyz=nums(o.get('xyz')), rpy=nums(o.get('rpy')))
    if d['type'] != 'fixed':
        d['axis'] = nums(a.get('xyz'))
        if d['type'] == 'revolute': d['limit'] = [float(lim.get('lower')), float(lim.get('upper'))]
    if mim is not None: d['mimic'] = [mim.get('joint'), float(mim.get('multiplier'))]
    joints.append(d)

os.makedirs(out, exist_ok=True)
json.dump(dict(links=links, meshes=done, joints=joints), open(os.path.join(out, 'g2.json'), 'w'), separators=(',', ':'))
scene.export(os.path.join(out, 'g2_raw.glb'), include_normals=True)
print(len(links), 'links', len(joints), 'joints', sum(len(g.faces) for g in scene.geometry.values()), 'unique faces')
