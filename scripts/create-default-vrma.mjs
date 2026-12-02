import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = join(ROOT, 'public', 'motions', 'cc0-procedural');

const COMPONENT_TYPE_FLOAT = 5126;
const ARRAY_BUFFER = 34962;
const GLB_MAGIC = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;

const BONES = [
  { name: 'hips', parent: null, translation: [0, 1, 0] },
  { name: 'spine', parent: 'hips', translation: [0, 0.28, 0] },
  { name: 'chest', parent: 'spine', translation: [0, 0.24, 0] },
  { name: 'upperChest', parent: 'chest', translation: [0, 0.18, 0] },
  { name: 'neck', parent: 'upperChest', translation: [0, 0.12, 0] },
  { name: 'head', parent: 'neck', translation: [0, 0.18, 0.02] },
  { name: 'leftShoulder', parent: 'upperChest', translation: [0.12, 0.1, 0] },
  { name: 'leftUpperArm', parent: 'leftShoulder', translation: [0.22, 0, 0] },
  { name: 'leftLowerArm', parent: 'leftUpperArm', translation: [0.27, 0, 0] },
  { name: 'leftHand', parent: 'leftLowerArm', translation: [0.2, 0, 0] },
  { name: 'rightShoulder', parent: 'upperChest', translation: [-0.12, 0.1, 0] },
  { name: 'rightUpperArm', parent: 'rightShoulder', translation: [-0.22, 0, 0] },
  { name: 'rightLowerArm', parent: 'rightUpperArm', translation: [-0.27, 0, 0] },
  { name: 'rightHand', parent: 'rightLowerArm', translation: [-0.2, 0, 0] },
  { name: 'leftUpperLeg', parent: 'hips', translation: [0.09, -0.1, 0] },
  { name: 'leftLowerLeg', parent: 'leftUpperLeg', translation: [0, -0.43, 0] },
  { name: 'leftFoot', parent: 'leftLowerLeg', translation: [0, -0.39, 0.04] },
  { name: 'leftToes', parent: 'leftFoot', translation: [0, -0.04, 0.12] },
  { name: 'rightUpperLeg', parent: 'hips', translation: [-0.09, -0.1, 0] },
  { name: 'rightLowerLeg', parent: 'rightUpperLeg', translation: [0, -0.43, 0] },
  { name: 'rightFoot', parent: 'rightLowerLeg', translation: [0, -0.39, 0.04] },
  { name: 'rightToes', parent: 'rightFoot', translation: [0, -0.04, 0.12] },
];

const PRESETS = [
  {
    fileName: 'Run.vrma',
    name: 'Procedural CC0 Run',
    duration: 0.72,
    stride: 0.55,
    knee: 0.72,
    armSwing: 0.48,
    bounce: 0.055,
    lean: -0.06,
  },
  {
    fileName: 'SlowRun.vrma',
    name: 'Procedural CC0 Slow Run',
    duration: 0.98,
    stride: 0.42,
    knee: 0.58,
    armSwing: 0.34,
    bounce: 0.04,
    lean: -0.035,
  },
  {
    fileName: 'Walk.vrma',
    name: 'Procedural CC0 Walk',
    duration: 1.2,
    stride: 0.32,
    knee: 0.36,
    armSwing: 0.23,
    bounce: 0.018,
    lean: 0,
  },
];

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

function quatFromEuler(x, y, z) {
  const c1 = Math.cos(x / 2);
  const c2 = Math.cos(y / 2);
  const c3 = Math.cos(z / 2);
  const s1 = Math.sin(x / 2);
  const s2 = Math.sin(y / 2);
  const s3 = Math.sin(z / 2);
  return [
    s1 * c2 * c3 + c1 * s2 * s3,
    c1 * s2 * c3 - s1 * c2 * s3,
    c1 * c2 * s3 + s1 * s2 * c3,
    c1 * c2 * c3 - s1 * s2 * s3,
  ];
}

function componentCount(type) {
  if (type === 'SCALAR') return 1;
  if (type === 'VEC3') return 3;
  if (type === 'VEC4') return 4;
  throw new Error(`Unsupported accessor type: ${type}`);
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

function addFloatAccessor(gltf, binParts, values, type) {
  const stride = componentCount(type);
  const byteOffset = align(binParts.reduce((sum, part) => sum + part.length, 0), 4);
  const currentLength = binParts.reduce((sum, part) => sum + part.length, 0);
  if (byteOffset > currentLength) {
    binParts.push(Buffer.alloc(byteOffset - currentLength));
  }

  const array = new Float32Array(values);
  const data = Buffer.from(array.buffer);
  binParts.push(data);

  const bufferViewIndex = gltf.bufferViews.length;
  gltf.bufferViews.push({
    buffer: 0,
    byteOffset,
    byteLength: data.length,
    target: ARRAY_BUFFER,
  });

  const range = minMax(values, stride);
  const accessorIndex = gltf.accessors.length;
  gltf.accessors.push({
    bufferView: bufferViewIndex,
    componentType: COMPONENT_TYPE_FLOAT,
    count: values.length / stride,
    type,
    min: range.min,
    max: range.max,
  });
  return accessorIndex;
}

function makeFrames(preset) {
  const frameCount = 9;
  return Array.from({ length: frameCount }, (_, index) => {
    const loop = index / (frameCount - 1);
    const phase = loop * Math.PI * 2;
    const wave = Math.sin(phase);
    const alt = Math.cos(phase);
    const doubleWave = Math.sin(phase * 2);
    return {
      time: loop * preset.duration,
      wave,
      alt,
      doubleWave,
      bounce: Math.max(0, doubleWave) * preset.bounce,
    };
  });
}

function makeTracks(preset) {
  const frames = makeFrames(preset);
  const times = frames.map((frame) => frame.time);
  const rotationTracks = new Map();
  const translationTracks = new Map();

  const addRotation = (boneName, mapper) => {
    rotationTracks.set(
      boneName,
      frames.flatMap((frame) => quatFromEuler(...mapper(frame))),
    );
  };

  const addTranslation = (boneName, mapper) => {
    translationTracks.set(
      boneName,
      frames.flatMap((frame) => mapper(frame)),
    );
  };

  addTranslation('hips', (frame) => [0, 1 + frame.bounce, 0]);
  addRotation('hips', (frame) => [preset.lean + 0.015 * frame.alt, 0, 0.025 * frame.wave]);
  addRotation('spine', (frame) => [0.035 * frame.alt, 0, 0.04 * frame.wave]);
  addRotation('chest', (frame) => [0.02 * frame.alt, 0, -0.025 * frame.wave]);
  addRotation('head', (frame) => [-0.035 * frame.alt, 0.025 * frame.wave, -0.018 * frame.wave]);

  addRotation('leftUpperLeg', (frame) => [preset.stride * frame.wave, 0, 0.06 * frame.wave]);
  addRotation('rightUpperLeg', (frame) => [-preset.stride * frame.wave, 0, -0.06 * frame.wave]);
  addRotation('leftLowerLeg', (frame) => [Math.max(0, -frame.wave) * preset.knee, 0, 0]);
  addRotation('rightLowerLeg', (frame) => [Math.max(0, frame.wave) * preset.knee, 0, 0]);
  addRotation('leftFoot', (frame) => [-0.12 * frame.wave, 0, 0]);
  addRotation('rightFoot', (frame) => [0.12 * frame.wave, 0, 0]);

  addRotation('leftUpperArm', (frame) => [
    0.08 - preset.armSwing * frame.wave,
    0.02 * frame.wave,
    -1.02 + 0.04 * frame.alt,
  ]);
  addRotation('rightUpperArm', (frame) => [
    0.08 + preset.armSwing * frame.wave,
    -0.02 * frame.wave,
    1.02 - 0.04 * frame.alt,
  ]);
  addRotation('leftLowerArm', (frame) => [-0.42 - 0.08 * Math.max(0, frame.wave), 0, 0]);
  addRotation('rightLowerArm', (frame) => [-0.42 - 0.08 * Math.max(0, -frame.wave), 0, 0]);

  return { times, rotationTracks, translationTracks };
}

function makeNodes() {
  const indexByName = new Map(BONES.map((bone, index) => [bone.name, index]));
  return BONES.map((bone) => {
    const children = BONES.filter((candidate) => candidate.parent === bone.name).map((child) =>
      indexByName.get(child.name),
    );
    return {
      name: bone.name,
      translation: bone.translation,
      ...(children.length > 0 ? { children } : {}),
    };
  });
}

function makeGltf(preset) {
  const nodes = makeNodes();
  const indexByName = new Map(BONES.map((bone, index) => [bone.name, index]));
  const humanBones = Object.fromEntries(BONES.map((bone, index) => [bone.name, { node: index }]));
  const gltf = {
    asset: {
      version: '2.0',
      generator: 'vrm-codex-pet-builder/scripts/create-default-vrma.mjs',
    },
    scene: 0,
    scenes: [{ nodes: [indexByName.get('hips')] }],
    nodes,
    animations: [],
    buffers: [{ byteLength: 0 }],
    bufferViews: [],
    accessors: [],
    extensionsUsed: ['VRMC_vrm_animation'],
    extensions: {
      VRMC_vrm_animation: {
        specVersion: '1.0',
        humanoid: {
          humanBones,
        },
      },
    },
  };
  const binParts = [];
  const tracks = makeTracks(preset);
  const timeAccessor = addFloatAccessor(gltf, binParts, tracks.times, 'SCALAR');
  const samplers = [];
  const channels = [];

  const addSampler = (boneName, path, values, type) => {
    const outputAccessor = addFloatAccessor(gltf, binParts, values, type);
    const sampler = samplers.length;
    samplers.push({
      input: timeAccessor,
      output: outputAccessor,
      interpolation: 'LINEAR',
    });
    channels.push({
      sampler,
      target: {
        node: indexByName.get(boneName),
        path,
      },
    });
  };

  for (const [boneName, values] of tracks.translationTracks.entries()) {
    addSampler(boneName, 'translation', values, 'VEC3');
  }
  for (const [boneName, values] of tracks.rotationTracks.entries()) {
    addSampler(boneName, 'rotation', values, 'VEC4');
  }

  gltf.animations.push({
    name: preset.name,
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

mkdirSync(OUT_DIR, { recursive: true });

for (const preset of PRESETS) {
  const glb = makeGlb(makeGltf(preset));
  writeFileSync(join(OUT_DIR, preset.fileName), glb);
  console.log(`Wrote ${preset.fileName} (${glb.length} bytes)`);
}
