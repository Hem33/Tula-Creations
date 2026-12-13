const fs = require('fs');
const path = require('path');

/**
 * Pure-Node glTF 2.0 (.glb) Binary Generator for Tula Shringar 3D Jewelry Models.
 * Produces spec-compliant PBR metallic/gemstone .glb files that render cleanly in
 * Google <model-viewer> and Three.js without external network dependencies.
 */

function createMeshBuilder() {
  const positions = [];
  const normals = [];
  const indices = [];

  function addTriangle(a, b, c, flatNormal = false) {
    const base = positions.length / 3;
    positions.push(...a.pos, ...b.pos, ...c.pos);

    if (flatNormal) {
      const ux = b.pos[0] - a.pos[0];
      const uy = b.pos[1] - a.pos[1];
      const uz = b.pos[2] - a.pos[2];
      const vx = c.pos[0] - a.pos[0];
      const vy = c.pos[1] - a.pos[1];
      const vz = c.pos[2] - a.pos[2];
      let nx = uy * vz - uz * vy;
      let ny = uz * vx - ux * vz;
      let nz = ux * vy - uy * vx;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len; ny /= len; nz /= len;
      normals.push(nx, ny, nz, nx, ny, nz, nx, ny, nz);
    } else {
      normals.push(...a.norm, ...b.norm, ...c.norm);
    }
    indices.push(base, base + 1, base + 2);
  }

  function addTorus({
    majorRadius = 1,
    minorRadius = 0.14,
    majorSeg = 56,
    minorSeg = 24,
    center = [0, 0, 0],
    scale = [1, 1, 1],
    rotateX = 0,
    rotateY = 0,
  }) {
    const cx = Math.cos(rotateX), sx = Math.sin(rotateX);
    const cy = Math.cos(rotateY), sy = Math.sin(rotateY);

    function xform(p, isNormal = false) {
      let [x, y, z] = p;
      if (!isNormal) {
        x *= scale[0]; y *= scale[1]; z *= scale[2];
      }
      // rotate X
      const y1 = y * cx - z * sx;
      const z1 = y * sx + z * cx;
      // rotate Y
      const x2 = x * cy + z1 * sy;
      const z2 = -x * sy + z1 * cy;
      if (isNormal) {
        const len = Math.hypot(x2, y1, z2) || 1;
        return [x2 / len, y1 / len, z2 / len];
      }
      return [x2 + center[0], y1 + center[1], z2 + center[2]];
    }

    const grid = [];
    for (let i = 0; i <= majorSeg; i++) {
      const u = (i / majorSeg) * Math.PI * 2;
      const cosU = Math.cos(u), sinU = Math.sin(u);
      const row = [];
      for (let j = 0; j <= minorSeg; j++) {
        const v = (j / minorSeg) * Math.PI * 2;
        const cosV = Math.cos(v), sinV = Math.sin(v);
        const px = (majorRadius + minorRadius * cosV) * cosU;
        const py = (majorRadius + minorRadius * cosV) * sinU;
        const pz = minorRadius * sinV;
        const nx = cosV * cosU;
        const ny = cosV * sinU;
        const nz = sinV;
        row.push({
          pos: xform([px, py, pz], false),
          norm: xform([nx, ny, nz], true),
        });
      }
      grid.push(row);
    }

    for (let i = 0; i < majorSeg; i++) {
      for (let j = 0; j < minorSeg; j++) {
        const a = grid[i][j];
        const b = grid[i + 1][j];
        const c = grid[i + 1][j + 1];
        const d = grid[i][j + 1];
        addTriangle(a, b, d, false);
        addTriangle(b, c, d, false);
      }
    }
  }

  function addSphere({
    radius = 0.2,
    widthSeg = 18,
    heightSeg = 12,
    center = [0, 0, 0],
    scale = [1, 1, 1],
    flat = false,
  }) {
    const grid = [];
    for (let iy = 0; iy <= heightSeg; iy++) {
      const v = iy / heightSeg;
      const phi = v * Math.PI;
      const row = [];
      for (let ix = 0; ix <= widthSeg; ix++) {
        const u = ix / widthSeg;
        const theta = u * Math.PI * 2;
        const nx = -Math.cos(theta) * Math.sin(phi);
        const ny = Math.cos(phi);
        const nz = Math.sin(theta) * Math.sin(phi);
        row.push({
          pos: [
            center[0] + radius * nx * scale[0],
            center[1] + radius * ny * scale[1],
            center[2] + radius * nz * scale[2],
          ],
          norm: [nx, ny, nz],
        });
      }
      grid.push(row);
    }

    for (let iy = 0; iy < heightSeg; iy++) {
      for (let ix = 0; ix < widthSeg; ix++) {
        const a = grid[iy][ix];
        const b = grid[iy + 1][ix];
        const c = grid[iy + 1][ix + 1];
        const d = grid[iy][ix + 1];
        if (iy !== 0) addTriangle(a, b, d, flat);
        if (iy !== heightSeg - 1) addTriangle(b, c, d, flat);
      }
    }
  }

  function addFacetedGem({
    radius = 0.3,
    height = 0.22,
    facets = 10,
    center = [0, 0, 0],
    rotateX = 0,
  }) {
    const cx = Math.cos(rotateX), sx = Math.sin(rotateX);
    function rot(p) {
      const [x, y, z] = p;
      return [
        center[0] + x,
        center[1] + (y * cx - z * sx),
        center[2] + (y * sx + z * cx),
      ];
    }

    const topCenter = { pos: rot([0, height * 0.65, 0]), norm: [0, 1, 0] };
    const bottomTip = { pos: rot([0, -height * 0.9, 0]), norm: [0, -1, 0] };
    const tableRing = [];
    const girdleRing = [];

    for (let i = 0; i < facets; i++) {
      const a = (i / facets) * Math.PI * 2;
      tableRing.push({
        pos: rot([Math.cos(a) * radius * 0.62, height * 0.65, Math.sin(a) * radius * 0.62]),
        norm: [0, 1, 0],
      });
      girdleRing.push({
        pos: rot([Math.cos(a) * radius, 0, Math.sin(a) * radius]),
        norm: [Math.cos(a), 0, Math.sin(a)],
      });
    }

    for (let i = 0; i < facets; i++) {
      const next = (i + 1) % facets;
      // Top table
      addTriangle(topCenter, tableRing[next], tableRing[i], true);
      // Crown facets
      addTriangle(tableRing[i], tableRing[next], girdleRing[next], true);
      addTriangle(tableRing[i], girdleRing[next], girdleRing[i], true);
      // Pavilion facets
      addTriangle(girdleRing[i], girdleRing[next], bottomTip, true);
    }
  }

  return { positions, normals, indices, addTorus, addSphere, addFacetedGem };
}

function packGlb(primitives) {
  const materials = [];
  const gltfPrimitives = [];
  const bufferViews = [];
  const accessors = [];
  const binChunks = [];
  let byteOffset = 0;

  for (const prim of primitives) {
    const matIndex = materials.length;
    materials.push({
      name: prim.materialName || `Mat_${matIndex}`,
      pbrMetallicRoughness: {
        baseColorFactor: prim.color,
        metallicFactor: prim.metallic,
        roughnessFactor: prim.roughness,
      },
      doubleSided: false,
    });

    const { positions, normals, indices } = prim.builder;
    const posArr = new Float32Array(positions);
    const normArr = new Float32Array(normals);
    const idxArr = new Uint32Array(indices);

    let min = [Infinity, Infinity, Infinity];
    let max = [-Infinity, -Infinity, -Infinity];
    for (let i = 0; i < posArr.length; i += 3) {
      for (let k = 0; k < 3; k++) {
        if (posArr[i + k] < min[k]) min[k] = posArr[i + k];
        if (posArr[i + k] > max[k]) max[k] = posArr[i + k];
      }
    }

    const posBuf = Buffer.from(posArr.buffer, posArr.byteOffset, posArr.byteLength);
    const normBuf = Buffer.from(normArr.buffer, normArr.byteOffset, normArr.byteLength);
    const idxBuf = Buffer.from(idxArr.buffer, idxArr.byteOffset, idxArr.byteLength);

    // Positions bufferView & accessor
    const posBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: posBuf.length, target: 34962 });
    const posAccIdx = accessors.length;
    accessors.push({
      bufferView: posBvIdx,
      componentType: 5126,
      count: posArr.length / 3,
      type: 'VEC3',
      min,
      max,
    });
    binChunks.push(posBuf);
    byteOffset += posBuf.length;

    // Normals bufferView & accessor
    const normBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: normBuf.length, target: 34962 });
    const normAccIdx = accessors.length;
    accessors.push({
      bufferView: normBvIdx,
      componentType: 5126,
      count: normArr.length / 3,
      type: 'VEC3',
    });
    binChunks.push(normBuf);
    byteOffset += normBuf.length;

    // Indices bufferView & accessor
    const idxBvIdx = bufferViews.length;
    bufferViews.push({ buffer: 0, byteOffset, byteLength: idxBuf.length, target: 34963 });
    const idxAccIdx = accessors.length;
    accessors.push({
      bufferView: idxBvIdx,
      componentType: 5125,
      count: idxArr.length,
      type: 'SCALAR',
    });
    binChunks.push(idxBuf);
    byteOffset += idxBuf.length;

    gltfPrimitives.push({
      attributes: { POSITION: posAccIdx, NORMAL: normAccIdx },
      indices: idxAccIdx,
      material: matIndex,
    });
  }

  const binRaw = Buffer.concat(binChunks);
  const binPad = (4 - (binRaw.length % 4)) % 4;
  const binBuffer = binPad ? Buffer.concat([binRaw, Buffer.alloc(binPad, 0x00)]) : binRaw;

  const gltf = {
    asset: { version: '2.0', generator: 'Tula Shringar 3D Studio' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0, name: 'TulaShringarPiece' }],
    meshes: [{ name: 'JewelryMesh', primitives: gltfPrimitives }],
    materials,
    buffers: [{ byteLength: binBuffer.length }],
    bufferViews,
    accessors,
  };

  const jsonRaw = Buffer.from(JSON.stringify(gltf), 'utf8');
  const jsonPad = (4 - (jsonRaw.length % 4)) % 4;
  const jsonBuffer = jsonPad ? Buffer.concat([jsonRaw, Buffer.from(' '.repeat(jsonPad), 'utf8')]) : jsonRaw;

  const totalLength = 12 + 8 + jsonBuffer.length + 8 + binBuffer.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(0x46546C67, 0); // 'glTF'
  header.writeUInt32LE(2, 4);          // version 2
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(jsonBuffer.length, 0);
  jsonHeader.writeUInt32LE(0x4E4F534A, 4); // 'JSON'

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(binBuffer.length, 0);
  binHeader.writeUInt32LE(0x004E4942, 4); // 'BIN\0'

  return Buffer.concat([header, jsonHeader, jsonBuffer, binHeader, binBuffer]);
}

function buildRoyalKundanRingGlb() {
  const gold = createMeshBuilder();
  // Main 22K gold band
  gold.addTorus({ majorRadius: 0.92, minorRadius: 0.115, majorSeg: 64, minorSeg: 24, center: [0, -0.1, 0], scale: [1, 1.04, 1.3] });
  // Filigree inner comfort rim
  gold.addTorus({ majorRadius: 0.92, minorRadius: 0.045, majorSeg: 48, minorSeg: 16, center: [0, -0.1, 0.14] });
  gold.addTorus({ majorRadius: 0.92, minorRadius: 0.045, majorSeg: 48, minorSeg: 16, center: [0, -0.1, -0.14] });
  // Crown gallery bezel
  gold.addTorus({ majorRadius: 0.38, minorRadius: 0.075, majorSeg: 44, minorSeg: 18, center: [0, 0.96, 0], rotateX: Math.PI / 2 });
  // 4 Prongs & bead shoulder accents
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    gold.addSphere({ radius: 0.055, center: [Math.cos(a) * 0.43, 0.98, Math.sin(a) * 0.43] });
  }

  const ruby = createMeshBuilder();
  ruby.addFacetedGem({ radius: 0.34, height: 0.25, facets: 12, center: [0, 1.06, 0] });

  const diamond = createMeshBuilder();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    diamond.addFacetedGem({
      radius: 0.095,
      height: 0.09,
      facets: 8,
      center: [Math.cos(a) * 0.43, 1.03, Math.sin(a) * 0.43],
    });
  }
  // Shoulder pave diamonds
  for (const side of [-1, 1]) {
    for (let s = 1; s <= 4; s++) {
      const ang = Math.PI / 2 + side * (0.28 + s * 0.16);
      diamond.addFacetedGem({
        radius: 0.055,
        height: 0.05,
        facets: 6,
        center: [Math.cos(ang) * 0.97, -0.1 + Math.sin(ang) * 1.02, 0],
      });
    }
  }

  return packGlb([
    { builder: gold, materialName: 'Gold22K', color: [0.85, 0.68, 0.22, 1.0], metallic: 1.0, roughness: 0.16 },
    { builder: ruby, materialName: 'RoyalMaroonRuby', color: [0.52, 0.07, 0.11, 1.0], metallic: 0.15, roughness: 0.06 },
    { builder: diamond, materialName: 'PolkiDiamond', color: [0.97, 0.96, 0.93, 1.0], metallic: 0.25, roughness: 0.04 },
  ]);
}

function buildKundanBangleGlb() {
  const gold = createMeshBuilder();
  gold.addTorus({ majorRadius: 1.05, minorRadius: 0.17, majorSeg: 72, minorSeg: 28, scale: [1, 1, 1.5], rotateX: Math.PI / 2 });
  gold.addTorus({ majorRadius: 1.05, minorRadius: 0.05, majorSeg: 64, minorSeg: 16, center: [0, 0.21, 0], rotateX: Math.PI / 2 });
  gold.addTorus({ majorRadius: 1.05, minorRadius: 0.05, majorSeg: 64, minorSeg: 16, center: [0, -0.21, 0], rotateX: Math.PI / 2 });

  const ruby = createMeshBuilder();
  const pearl = createMeshBuilder();
  const count = 14;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    const x = Math.cos(a) * 1.22;
    const z = Math.sin(a) * 1.22;
    if (i % 2 === 0) {
      ruby.addSphere({ radius: 0.085, center: [x, 0, z], scale: [1, 1.35, 1], flat: true });
    } else {
      pearl.addSphere({ radius: 0.075, center: [x, 0, z], flat: true });
    }
    gold.addSphere({ radius: 0.045, center: [Math.cos(a) * 1.18, 0.14, Math.sin(a) * 1.18] });
    gold.addSphere({ radius: 0.045, center: [Math.cos(a) * 1.18, -0.14, Math.sin(a) * 1.18] });
  }

  return packGlb([
    { builder: gold, materialName: 'AntiqueGold', color: [0.83, 0.66, 0.21, 1.0], metallic: 1.0, roughness: 0.18 },
    { builder: ruby, materialName: 'MeenakariRuby', color: [0.55, 0.08, 0.12, 1.0], metallic: 0.12, roughness: 0.08 },
    { builder: pearl, materialName: 'KundanPolki', color: [0.96, 0.94, 0.88, 1.0], metallic: 0.18, roughness: 0.07 },
  ]);
}

function buildBridalChokerGlb() {
  const gold = createMeshBuilder();
  // Collar arch
  gold.addTorus({ majorRadius: 1.1, minorRadius: 0.09, majorSeg: 64, minorSeg: 20, scale: [1.05, 0.95, 1.4], rotateX: Math.PI / 2.4 });
  gold.addTorus({ majorRadius: 0.94, minorRadius: 0.065, majorSeg: 56, minorSeg: 18, center: [0, -0.18, 0.18], rotateX: Math.PI / 2.4 });

  const ruby = createMeshBuilder();
  const pearl = createMeshBuilder();

  // Central Royal Pendant + Teardrop
  gold.addTorus({ majorRadius: 0.28, minorRadius: 0.055, center: [0, -0.32, 0.95], rotateX: 0.2 });
  ruby.addFacetedGem({ radius: 0.22, height: 0.16, facets: 10, center: [0, -0.32, 1.02], rotateX: Math.PI / 2 });

  // Cascading Kundan & Pearl Drops along front arc
  for (let i = -5; i <= 5; i++) {
    const a = Math.PI / 2 + i * 0.22;
    const x = Math.cos(a) * 1.16;
    const z = Math.sin(a) * 1.12;
    const y = -0.12 - Math.cos(i * 0.22) * 0.12;
    pearl.addSphere({ radius: 0.068, center: [x, y - 0.15, z + 0.06] });
    if (i !== 0 && Math.abs(i) % 2 === 1) {
      ruby.addFacetedGem({ radius: 0.085, height: 0.07, facets: 8, center: [x, y + 0.02, z + 0.04], rotateX: Math.PI / 2 });
    } else if (i !== 0) {
      pearl.addFacetedGem({ radius: 0.085, height: 0.07, facets: 8, center: [x, y + 0.02, z + 0.04], rotateX: Math.PI / 2 });
    }
  }

  return packGlb([
    { builder: gold, materialName: 'HeritageGold', color: [0.84, 0.67, 0.21, 1.0], metallic: 1.0, roughness: 0.17 },
    { builder: ruby, materialName: 'ChokerRuby', color: [0.50, 0.07, 0.10, 1.0], metallic: 0.15, roughness: 0.06 },
    { builder: pearl, materialName: 'SouthSeaPearl', color: [0.98, 0.95, 0.90, 1.0], metallic: 0.08, roughness: 0.14 },
  ]);
}

function ensureGeneratedModels(modelsDir) {
  fs.mkdirSync(modelsDir, { recursive: true });
  const files = {
    'royal-kundan-ring.glb': buildRoyalKundanRingGlb,
    'kundan-bangle.glb': buildKundanBangleGlb,
    'bridal-choker.glb': buildBridalChokerGlb,
  };
  for (const [filename, builder] of Object.entries(files)) {
    const target = path.join(modelsDir, filename);
    if (!fs.existsSync(target)) {
      fs.writeFileSync(target, builder());
    }
  }
}

module.exports = { ensureGeneratedModels };
