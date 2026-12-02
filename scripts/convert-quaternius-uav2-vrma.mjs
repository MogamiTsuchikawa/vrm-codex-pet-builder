import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCE_GLB = join(
  ROOT,
  'tmp',
  'quaternius-uav2',
  'standard',
  'Universal Animation Library 2[Standard]',
  'Unreal-Godot',
  'UAL2_Standard.glb',
);
const OUT_DIR = join(ROOT, 'public', 'motions', 'quaternius-uav2');

const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const COMPONENT_TYPE_FLOAT = 5126;
const ARRAY_BUFFER = 34962;

const HUMAN_BONE_TO_NODE_NAME = {
  hips: 'pelvis',
  spine: 'spine_01',
  chest: 'spine_02',
  upperChest: 'spine_03',
  neck: 'neck_01',
  head: 'Head',
  leftShoulder: 'clavicle_l',
  leftUpperArm: 'upperarm_l',
  leftLowerArm: 'lowerarm_l',
  leftHand: 'hand_l',
  leftThumbProximal: 'thumb_01_l',
  leftThumbDistal: 'thumb_02_l',
  leftIndexProximal: 'index_01_l',
  leftIndexIntermediate: 'index_02_l',
  leftIndexDistal: 'index_03_l',
  leftMiddleProximal: 'middle_01_l',
  leftMiddleIntermediate: 'middle_02_l',
  leftMiddleDistal: 'middle_03_l',
  leftRingProximal: 'ring_01_l',
  leftRingIntermediate: 'ring_02_l',
  leftRingDistal: 'ring_03_l',
  leftLittleProximal: 'pinky_01_l',
  leftLittleIntermediate: 'pinky_02_l',
  leftLittleDistal: 'pinky_03_l',
  rightShoulder: 'clavicle_r',
  rightUpperArm: 'upperarm_r',
  rightLowerArm: 'lowerarm_r',
  rightHand: 'hand_r',
  rightThumbProximal: 'thumb_01_r',
  rightThumbDistal: 'thumb_02_r',
  rightIndexProximal: 'index_01_r',
  rightIndexIntermediate: 'index_02_r',
  rightIndexDistal: 'index_03_r',
  rightMiddleProximal: 'middle_01_r',
  rightMiddleIntermediate: 'middle_02_r',
  rightMiddleDistal: 'middle_03_r',
  rightRingProximal: 'ring_01_r',
  rightRingIntermediate: 'ring_02_r',
  rightRingDistal: 'ring_03_r',
  rightLittleProximal: 'pinky_01_r',
  rightLittleIntermediate: 'pinky_02_r',
  rightLittleDistal: 'pinky_03_r',
  leftUpperLeg: 'thigh_l',
  leftLowerLeg: 'calf_l',
  leftFoot: 'foot_l',
  leftToes: 'ball_l',
  rightUpperLeg: 'thigh_r',
  rightLowerLeg: 'calf_r',
  rightFoot: 'foot_r',
  rightToes: 'ball_r',
};

function align(value, multiple) {
  return Math.ceil(value / multiple) * multiple;
}

function toPaddedBuffer(buffer, paddingByte = 0) {
  const paddedLength = align(buffer.length, 4);
  if (paddedLength === buffer.length) return buffer;
  const padded = Buffer.alloc(paddedLength, paddingByte);
  buffer.copy(padded);
  return padded;
}

function readGlb(path) {
  const bytes = readFileSync(path);
  if (bytes.readUInt32LE(0) !== GLB_MAGIC) {
    throw new Error(`${path} is not a GLB file.`);
  }

  let offset = 12;
  let json = null;
  let bin = Buffer.alloc(0);
  while (offset < bytes.length) {
    const length = bytes.readUInt32LE(offset);
    const type = bytes.readUInt32LE(offset + 4);
    offset += 8;
    const chunk = bytes.subarray(offset, offset + length);
    offset += length;

    if (type === JSON_CHUNK) {
      json = JSON.parse(chunk.toString('utf8'));
    } else if (type === BIN_CHUNK) {
      bin = Buffer.from(chunk);
    }
  }

  if (!json) throw new Error('GLB does not contain a JSON chunk.');
  return { json, bin };
}

function componentCount(type) {
  if (type === 'SCALAR') return 1;
  if (type === 'VEC2') return 2;
  if (type === 'VEC3') return 3;
  if (type === 'VEC4') return 4;
  if (type === 'MAT4') return 16;
  throw new Error(`Unsupported accessor type: ${type}`);
}

function readFloatAccessor(source, accessorIndex) {
  const accessor = source.json.accessors[accessorIndex];
  if (accessor.componentType !== COMPONENT_TYPE_FLOAT) {
    throw new Error(`Accessor ${accessorIndex} is not FLOAT.`);
  }

  const view = source.json.bufferViews[accessor.bufferView];
  const stride = componentCount(accessor.type);
  const packedByteStride = stride * 4;
  const byteStride = view.byteStride ?? packedByteStride;
  const start = (view.byteOffset ?? 0) + (accessor.byteOffset ?? 0);
  const values = [];

  for (let item = 0; item < accessor.count; item += 1) {
    const itemStart = start + item * byteStride;
    for (let component = 0; component < stride; component += 1) {
      values.push(source.bin.readFloatLE(itemStart + component * 4));
    }
  }

  return {
    values,
    type: accessor.type,
    count: accessor.count,
  };
}

function minMax(values, stride) {
  const min = Array.from({ length: stride }, () => Number.POSITIVE_INFINITY);
  const max = Array.from({ length: stride }, () => Number.NEGATIVE_INFINITY);
  for (let i = 0; i < values.length; i += stride) {
    for (let j = 0; j < stride; j += 1) {
      min[j] = Math.min(min[j], values[i + j]);
      max[j] = Math.max(max[j], values[i + j]);
    }
  }
  return { min, max };
}

function addFloatAccessor(gltf, binParts, accessorData) {
  const stride = componentCount(accessorData.type);
  const currentLength = binParts.reduce((sum, part) => sum + part.length, 0);
  const byteOffset = align(currentLength, 4);
  if (byteOffset > currentLength) {
    binParts.push(Buffer.alloc(byteOffset - currentLength));
  }

  const array = new Float32Array(accessorData.values);
  const data = Buffer.from(array.buffer);
  binParts.push(data);

  const bufferView = gltf.bufferViews.length;
  gltf.bufferViews.push({
    buffer: 0,
    byteOffset,
    byteLength: data.length,
    target: ARRAY_BUFFER,
  });

  const range = minMax(accessorData.values, stride);
  const accessor = gltf.accessors.length;
  gltf.accessors.push({
    bufferView,
    componentType: COMPONENT_TYPE_FLOAT,
    count: accessorData.count,
    type: accessorData.type,
    min: range.min,
    max: range.max,
  });

  return accessor;
}

function humanBoneMap(source) {
  const nodeByName = new Map(source.json.nodes.map((node, index) => [node.name, index]));
  const humanBones = {};
  const nodeToHumanBone = new Map();

  for (const [humanBone, nodeName] of Object.entries(HUMAN_BONE_TO_NODE_NAME)) {
    const node = nodeByName.get(nodeName);
    if (node == null) {
      throw new Error(`Could not find Quaternius node ${nodeName} for ${humanBone}.`);
    }
    humanBones[humanBone] = { node };
    nodeToHumanBone.set(node, humanBone);
  }

  return { humanBones, nodeToHumanBone };
}

function labelFromAnimationName(name) {
  return `Quaternius UAL2 ${name.replaceAll('_', ' ')}`;
}

function fileNameFromAnimationName(name) {
  return `${name.replaceAll(/[^A-Za-z0-9_-]/g, '_')}.vrma`;
}

function convertAnimation(source, animation, maps) {
  const binParts = [];
  const gltf = {
    asset: {
      version: '2.0',
      generator: 'vrm-codex-pet-builder/scripts/convert-quaternius-uav2-vrma.mjs',
      copyright: 'Quaternius Universal Animation Library 2, CC0 1.0',
    },
    scene: source.json.scene ?? 0,
    scenes: source.json.scenes,
    nodes: source.json.nodes.map((node) => {
      const { mesh: _mesh, skin: _skin, weights: _weights, ...cleanNode } = node;
      return cleanNode;
    }),
    animations: [],
    buffers: [{ byteLength: 0 }],
    bufferViews: [],
    accessors: [],
    extensionsUsed: ['VRMC_vrm_animation'],
    extensions: {
      VRMC_vrm_animation: {
        specVersion: '1.0',
        humanoid: {
          humanBones: maps.humanBones,
        },
      },
    },
  };

  const samplerMap = new Map();
  const samplers = [];
  const channels = [];

  for (const channel of animation.channels) {
    const humanBone = maps.nodeToHumanBone.get(channel.target.node);
    if (!humanBone) continue;
    if (channel.target.path !== 'rotation' && !(humanBone === 'hips' && channel.target.path === 'translation')) {
      continue;
    }

    const sourceSampler = animation.samplers[channel.sampler];
    let sampler = samplerMap.get(channel.sampler);
    if (sampler == null) {
      const input = addFloatAccessor(gltf, binParts, readFloatAccessor(source, sourceSampler.input));
      const output = addFloatAccessor(gltf, binParts, readFloatAccessor(source, sourceSampler.output));
      sampler = samplers.length;
      samplerMap.set(channel.sampler, sampler);
      samplers.push({
        input,
        output,
        interpolation: sourceSampler.interpolation ?? 'LINEAR',
      });
    }

    channels.push({
      sampler,
      target: {
        node: channel.target.node,
        path: channel.target.path,
      },
    });
  }

  gltf.animations.push({
    name: animation.name,
    samplers,
    channels,
  });

  const bin = Buffer.concat(binParts);
  gltf.buffers[0].byteLength = bin.length;
  return { gltf, bin };
}

function makeGlb({ gltf, bin }) {
  const json = toPaddedBuffer(Buffer.from(JSON.stringify(gltf), 'utf8'), 0x20);
  const paddedBin = toPaddedBuffer(bin);
  const totalLength = 12 + 8 + json.length + 8 + paddedBin.length;
  const header = Buffer.alloc(12);
  header.writeUInt32LE(GLB_MAGIC, 0);
  header.writeUInt32LE(2, 4);
  header.writeUInt32LE(totalLength, 8);

  const jsonHeader = Buffer.alloc(8);
  jsonHeader.writeUInt32LE(json.length, 0);
  jsonHeader.writeUInt32LE(JSON_CHUNK, 4);

  const binHeader = Buffer.alloc(8);
  binHeader.writeUInt32LE(paddedBin.length, 0);
  binHeader.writeUInt32LE(BIN_CHUNK, 4);

  return Buffer.concat([header, jsonHeader, json, binHeader, paddedBin]);
}

const source = readGlb(SOURCE_GLB);
const maps = humanBoneMap(source);
mkdirSync(OUT_DIR, { recursive: true });

const manifest = source.json.animations.map((animation) => {
  const fileName = fileNameFromAnimationName(animation.name);
  const converted = convertAnimation(source, animation, maps);
  const bytes = makeGlb(converted);
  writeFileSync(join(OUT_DIR, fileName), bytes);
  console.log(`Wrote ${fileName} (${bytes.length} bytes)`);

  return {
    id: `quaternius-uav2-${animation.name.toLowerCase().replaceAll(/[^a-z0-9]+/g, '-')}`,
    label: labelFromAnimationName(animation.name),
    fileName,
  };
});

writeFileSync(join(OUT_DIR, 'manifest.json'), `${JSON.stringify(manifest, null, 2)}\n`);
writeFileSync(
  join(OUT_DIR, 'README.md'),
  [
    '# Quaternius Universal Animation Library 2 VRMA conversions',
    '',
    'These `.vrma` files were converted from the free Standard GLB in Quaternius Universal Animation Library 2.',
    '',
    'Source: https://quaternius.com/packs/universalanimationlibrary2.html',
    'License: CC0 1.0 Universal Public Domain Dedication',
    '',
    'The source package includes `License.txt` with the CC0 1.0 URL and Quaternius attribution note. Attribution is not required by CC0, but keeping the source name helps future audits.',
    '',
    'Regenerate with:',
    '',
    '```bash',
    'node scripts/convert-quaternius-uav2-vrma.mjs',
    '```',
    '',
  ].join('\n'),
);
