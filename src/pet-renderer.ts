import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { VRM, VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import {
  createVRMAnimationClip,
  VRMAnimationLoaderPlugin,
  VRMLookAtQuaternionProxy,
  type VRMAnimation,
} from '@pixiv/three-vrm-animation';
import { buildPoseFrame } from './animation-states';
import {
  ATLAS_COLUMNS,
  ATLAS_HEIGHT,
  ATLAS_WIDTH,
  CELL_HEIGHT,
  CELL_WIDTH,
  STATE_SPECS,
  type PetState,
} from './pet-contract';

const CAMERA_HEIGHT = 2.72;
const CAMERA_WIDTH = CAMERA_HEIGHT * (CELL_WIDTH / CELL_HEIGHT);

export type LoadInfo = {
  title: string;
  author: string;
  version: string;
  license: string;
};

export type RenderAdjustments = {
  scale: number;
  offsetX: number;
  offsetY: number;
  yaw: number;
};

export const DEFAULT_ADJUSTMENTS: RenderAdjustments = {
  scale: 1,
  offsetX: 0,
  offsetY: 0,
  yaw: 0,
};

export type MotionSource = 'manual' | 'builtin' | 'custom';

export type MotionAssignment = {
  source: MotionSource;
  label: string;
  motionId?: string;
  fileName?: string;
  error?: string;
};

type BuiltinMotionSpec = {
  id: string;
  label: string;
  url: string;
};

export type BuiltinMotionOption = Pick<BuiltinMotionSpec, 'id' | 'label'>;

type LoadedMotion = BuiltinMotionSpec & {
  source: Exclude<MotionSource, 'manual'>;
  animation: VRMAnimation;
  clip: THREE.AnimationClip | null;
  mixer: THREE.AnimationMixer | null;
};

const MANUAL_ASSIGNMENT: MotionAssignment = {
  source: 'manual',
  label: 'Manual fallback',
};

const BUILTIN_MOTIONS: BuiltinMotionSpec[] = [
  {
    id: 'procedural-run',
    label: 'Procedural CC0 Run',
    url: '/motions/cc0-procedural/Run.vrma',
  },
  {
    id: 'procedural-slow-run',
    label: 'Procedural CC0 Slow Run',
    url: '/motions/cc0-procedural/SlowRun.vrma',
  },
  {
    id: 'procedural-walk',
    label: 'Procedural CC0 Walk',
    url: '/motions/cc0-procedural/Walk.vrma',
  },
  { id: 'quaternius-uav2-a-tpose', label: 'Quaternius UAL2 A TPose', url: '/motions/quaternius-uav2/A_TPose.vrma' },
  { id: 'quaternius-uav2-chest-open', label: 'Quaternius UAL2 Chest Open', url: '/motions/quaternius-uav2/Chest_Open.vrma' },
  { id: 'quaternius-uav2-climbup-1m-rm', label: 'Quaternius UAL2 ClimbUp 1m RM', url: '/motions/quaternius-uav2/ClimbUp_1m_RM.vrma' },
  { id: 'quaternius-uav2-consume', label: 'Quaternius UAL2 Consume', url: '/motions/quaternius-uav2/Consume.vrma' },
  { id: 'quaternius-uav2-farm-harvest', label: 'Quaternius UAL2 Farm Harvest', url: '/motions/quaternius-uav2/Farm_Harvest.vrma' },
  { id: 'quaternius-uav2-farm-plantseed', label: 'Quaternius UAL2 Farm PlantSeed', url: '/motions/quaternius-uav2/Farm_PlantSeed.vrma' },
  { id: 'quaternius-uav2-farm-watering', label: 'Quaternius UAL2 Farm Watering', url: '/motions/quaternius-uav2/Farm_Watering.vrma' },
  { id: 'quaternius-uav2-hit-knockback', label: 'Quaternius UAL2 Hit Knockback', url: '/motions/quaternius-uav2/Hit_Knockback.vrma' },
  { id: 'quaternius-uav2-hit-knockback-rm', label: 'Quaternius UAL2 Hit Knockback RM', url: '/motions/quaternius-uav2/Hit_Knockback_RM.vrma' },
  { id: 'quaternius-uav2-idle-foldarms-loop', label: 'Quaternius UAL2 Idle FoldArms Loop', url: '/motions/quaternius-uav2/Idle_FoldArms_Loop.vrma' },
  { id: 'quaternius-uav2-idle-lantern-loop', label: 'Quaternius UAL2 Idle Lantern Loop', url: '/motions/quaternius-uav2/Idle_Lantern_Loop.vrma' },
  { id: 'quaternius-uav2-idle-no-loop', label: 'Quaternius UAL2 Idle No Loop', url: '/motions/quaternius-uav2/Idle_No_Loop.vrma' },
  { id: 'quaternius-uav2-idle-rail-call', label: 'Quaternius UAL2 Idle Rail Call', url: '/motions/quaternius-uav2/Idle_Rail_Call.vrma' },
  { id: 'quaternius-uav2-idle-rail-loop', label: 'Quaternius UAL2 Idle Rail Loop', url: '/motions/quaternius-uav2/Idle_Rail_Loop.vrma' },
  { id: 'quaternius-uav2-idle-shield-break', label: 'Quaternius UAL2 Idle Shield Break', url: '/motions/quaternius-uav2/Idle_Shield_Break.vrma' },
  { id: 'quaternius-uav2-idle-shield-loop', label: 'Quaternius UAL2 Idle Shield Loop', url: '/motions/quaternius-uav2/Idle_Shield_Loop.vrma' },
  { id: 'quaternius-uav2-idle-talkingphone-loop', label: 'Quaternius UAL2 Idle TalkingPhone Loop', url: '/motions/quaternius-uav2/Idle_TalkingPhone_Loop.vrma' },
  { id: 'quaternius-uav2-laytoidle', label: 'Quaternius UAL2 LayToIdle', url: '/motions/quaternius-uav2/LayToIdle.vrma' },
  { id: 'quaternius-uav2-melee-hook', label: 'Quaternius UAL2 Melee Hook', url: '/motions/quaternius-uav2/Melee_Hook.vrma' },
  { id: 'quaternius-uav2-melee-hook-rec', label: 'Quaternius UAL2 Melee Hook Rec', url: '/motions/quaternius-uav2/Melee_Hook_Rec.vrma' },
  { id: 'quaternius-uav2-ninjajump-idle-loop', label: 'Quaternius UAL2 NinjaJump Idle Loop', url: '/motions/quaternius-uav2/NinjaJump_Idle_Loop.vrma' },
  { id: 'quaternius-uav2-ninjajump-land', label: 'Quaternius UAL2 NinjaJump Land', url: '/motions/quaternius-uav2/NinjaJump_Land.vrma' },
  { id: 'quaternius-uav2-ninjajump-start', label: 'Quaternius UAL2 NinjaJump Start', url: '/motions/quaternius-uav2/NinjaJump_Start.vrma' },
  { id: 'quaternius-uav2-overhandthrow', label: 'Quaternius UAL2 OverhandThrow', url: '/motions/quaternius-uav2/OverhandThrow.vrma' },
  { id: 'quaternius-uav2-shield-dash-rm', label: 'Quaternius UAL2 Shield Dash RM', url: '/motions/quaternius-uav2/Shield_Dash_RM.vrma' },
  { id: 'quaternius-uav2-shield-oneshot', label: 'Quaternius UAL2 Shield OneShot', url: '/motions/quaternius-uav2/Shield_OneShot.vrma' },
  { id: 'quaternius-uav2-slide-exit', label: 'Quaternius UAL2 Slide Exit', url: '/motions/quaternius-uav2/Slide_Exit.vrma' },
  { id: 'quaternius-uav2-slide-loop', label: 'Quaternius UAL2 Slide Loop', url: '/motions/quaternius-uav2/Slide_Loop.vrma' },
  { id: 'quaternius-uav2-slide-start', label: 'Quaternius UAL2 Slide Start', url: '/motions/quaternius-uav2/Slide_Start.vrma' },
  { id: 'quaternius-uav2-sword-block', label: 'Quaternius UAL2 Sword Block', url: '/motions/quaternius-uav2/Sword_Block.vrma' },
  { id: 'quaternius-uav2-sword-dash-rm', label: 'Quaternius UAL2 Sword Dash RM', url: '/motions/quaternius-uav2/Sword_Dash_RM.vrma' },
  { id: 'quaternius-uav2-sword-regular-a', label: 'Quaternius UAL2 Sword Regular A', url: '/motions/quaternius-uav2/Sword_Regular_A.vrma' },
  { id: 'quaternius-uav2-sword-regular-a-rec', label: 'Quaternius UAL2 Sword Regular A Rec', url: '/motions/quaternius-uav2/Sword_Regular_A_Rec.vrma' },
  { id: 'quaternius-uav2-sword-regular-b', label: 'Quaternius UAL2 Sword Regular B', url: '/motions/quaternius-uav2/Sword_Regular_B.vrma' },
  { id: 'quaternius-uav2-sword-regular-b-rec', label: 'Quaternius UAL2 Sword Regular B Rec', url: '/motions/quaternius-uav2/Sword_Regular_B_Rec.vrma' },
  { id: 'quaternius-uav2-sword-regular-c', label: 'Quaternius UAL2 Sword Regular C', url: '/motions/quaternius-uav2/Sword_Regular_C.vrma' },
  { id: 'quaternius-uav2-sword-regular-combo', label: 'Quaternius UAL2 Sword Regular Combo', url: '/motions/quaternius-uav2/Sword_Regular_Combo.vrma' },
  { id: 'quaternius-uav2-treechopping-loop', label: 'Quaternius UAL2 TreeChopping Loop', url: '/motions/quaternius-uav2/TreeChopping_Loop.vrma' },
  { id: 'quaternius-uav2-walk-carry-loop', label: 'Quaternius UAL2 Walk Carry Loop', url: '/motions/quaternius-uav2/Walk_Carry_Loop.vrma' },
  { id: 'quaternius-uav2-yes', label: 'Quaternius UAL2 Yes', url: '/motions/quaternius-uav2/Yes.vrma' },
  { id: 'quaternius-uav2-zombie-idle-loop', label: 'Quaternius UAL2 Zombie Idle Loop', url: '/motions/quaternius-uav2/Zombie_Idle_Loop.vrma' },
  { id: 'quaternius-uav2-zombie-scratch', label: 'Quaternius UAL2 Zombie Scratch', url: '/motions/quaternius-uav2/Zombie_Scratch.vrma' },
  { id: 'quaternius-uav2-zombie-walk-fwd-loop', label: 'Quaternius UAL2 Zombie Walk Fwd Loop', url: '/motions/quaternius-uav2/Zombie_Walk_Fwd_Loop.vrma' },
];

const BUILTIN_MOTION_BY_ID = new Map(BUILTIN_MOTIONS.map((motion) => [motion.id, motion]));

const DEFAULT_STATE_MOTION_IDS: Partial<Record<PetState, string>> = {};

export function getBuiltinMotionOptions(): BuiltinMotionOption[] {
  return BUILTIN_MOTIONS.map(({ id, label }) => ({ id, label }));
}

export function makeDefaultMotionAssignments(): Record<PetState, MotionAssignment> {
  return Object.fromEntries(
    STATE_SPECS.map((spec) => {
      const motionId = DEFAULT_STATE_MOTION_IDS[spec.state];
      const motion = motionId ? BUILTIN_MOTION_BY_ID.get(motionId) : null;
      return [
        spec.state,
        motion ? { source: 'builtin', label: motion.label, motionId: motion.id } : { ...MANUAL_ASSIGNMENT },
      ];
    }),
  ) as Record<PetState, MotionAssignment>;
}

export class PetRenderer {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera: THREE.OrthographicCamera;

  private readonly modelRoot = new THREE.Group();
  private readonly lightRig = new THREE.Group();
  private vrm: VRM | null = null;
  private basePosition = new THREE.Vector3();
  private modelCenter = new THREE.Vector3();
  private baseScale = 1;
  private adjustments: RenderAdjustments = { ...DEFAULT_ADJUSTMENTS };
  private lastTick = performance.now();
  private currentState: PetState = 'idle';
  private currentFrame = 0;
  private frameElapsed = 0;
  private loadInfo: LoadInfo | null = null;
  private readonly motionLibrary = new Map<string, LoadedMotion>();
  private readonly stateMotionIds = new Map<PetState, string>();
  private motionAssignments: Record<PetState, MotionAssignment> = makeDefaultMotionAssignments();
  private readonly builtinMotionPromises = new Map<string, Promise<void>>();

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      preserveDrawingBuffer: true,
      premultipliedAlpha: false,
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x000000, 0);

    this.camera = new THREE.OrthographicCamera(
      -CAMERA_WIDTH / 2,
      CAMERA_WIDTH / 2,
      CAMERA_HEIGHT / 2,
      -CAMERA_HEIGHT / 2,
      0.01,
      100,
    );
    this.camera.position.set(0, 0, 5);
    this.camera.lookAt(0, 0, 0);

    this.scene.add(this.modelRoot);
    this.setupLights();
    this.resize(CELL_WIDTH, CELL_HEIGHT);

    Object.entries(DEFAULT_STATE_MOTION_IDS).forEach(([state, motionId]) => {
      this.stateMotionIds.set(state as PetState, motionId);
    });
  }

  get info(): LoadInfo | null {
    return this.loadInfo;
  }

  getMotionAssignments(): Record<PetState, MotionAssignment> {
    return Object.fromEntries(
      STATE_SPECS.map((spec) => [spec.state, { ...this.motionAssignments[spec.state] }]),
    ) as Record<PetState, MotionAssignment>;
  }

  async load(url: string): Promise<LoadInfo> {
    const loader = new GLTFLoader();
    loader.register((parser) => new VRMLoaderPlugin(parser));

    const gltf = await loader.loadAsync(url);
    const vrm = gltf.userData.vrm as VRM;
    VRMUtils.rotateVRM0(vrm);

    vrm.scene.traverse((object) => {
      object.frustumCulled = false;
    });
    this.ensureLookAtProxy(vrm);

    this.modelRoot.clear();
    this.adjustments = { ...DEFAULT_ADJUSTMENTS };
    this.modelRoot.add(vrm.scene);
    this.vrm = vrm;
    this.prepareAllMotionClips();
    this.normalizeModel();
    this.applyStateFrame('idle', 0);
    this.render();

    const meta = vrm.meta as unknown as Record<string, unknown>;
    this.loadInfo = {
      title: String(meta.title ?? meta.name ?? 'shibajii'),
      author: String(meta.author ?? (Array.isArray(meta.authors) ? meta.authors.join(', ') : '') ?? ''),
      version: String(meta.version ?? ''),
      license: String(meta.licenseName ?? meta.licenseUrl ?? ''),
    };
    return this.loadInfo;
  }

  async loadBuiltinMotions(): Promise<void> {
    const assignedMotionIds = new Set(this.stateMotionIds.values());
    await Promise.allSettled(Array.from(assignedMotionIds, (motionId) => this.loadBuiltinMotion(motionId)));
    this.applyStateFrame(this.currentState, this.currentFrame);
    this.render();
  }

  async loadCustomMotion(state: PetState, file: File): Promise<MotionAssignment> {
    const url = URL.createObjectURL(file);
    const id = `custom:${state}`;

    try {
      const animation = await this.loadVRMAnimation(url);
      this.motionLibrary.set(id, {
        id,
        label: file.name,
        url,
        source: 'custom',
        animation,
        clip: null,
        mixer: null,
      });
      this.stateMotionIds.set(state, id);
      this.motionAssignments[state] = {
        source: 'custom',
        label: file.name,
        motionId: id,
        fileName: file.name,
      };
      this.prepareMotionClip(id);
      this.applyStateFrame(state, 0);
      this.render();
      return { ...this.motionAssignments[state] };
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Could not load this VRMA.';
      this.motionLibrary.delete(id);
      this.stateMotionIds.delete(state);
      this.motionAssignments[state] = {
        source: 'manual',
        label: MANUAL_ASSIGNMENT.label,
        error: message,
      };
      this.applyStateFrame(state, 0);
      this.render();
      throw error;
    } finally {
      URL.revokeObjectURL(url);
    }
  }

  async assignBuiltinMotion(state: PetState, motionId: string): Promise<MotionAssignment> {
    const motion = BUILTIN_MOTION_BY_ID.get(motionId);
    if (!motion) {
      throw new Error('Unknown built-in motion.');
    }

    this.stateMotionIds.set(state, motion.id);
    this.motionAssignments[state] = {
      source: 'builtin',
      label: motion.label,
      motionId: motion.id,
    };
    await this.loadBuiltinMotion(motion.id);
    this.prepareMotionClip(motion.id);
    this.applyStateFrame(state, 0);
    this.render();
    return { ...this.motionAssignments[state] };
  }

  clearMotion(state: PetState): MotionAssignment {
    this.stateMotionIds.delete(state);
    this.motionAssignments[state] = { ...MANUAL_ASSIGNMENT };
    this.applyStateFrame(state, 0);
    this.render();
    return { ...this.motionAssignments[state] };
  }

  resize(width: number, height: number): void {
    this.renderer.setSize(width, height, false);
  }

  setState(state: PetState): void {
    this.currentState = state;
    this.currentFrame = 0;
    this.frameElapsed = 0;
    this.applyStateFrame(state, 0);
    this.render();
  }

  setAdjustments(adjustments: RenderAdjustments): void {
    this.adjustments = { ...adjustments };
    this.applyStateFrame(this.currentState, this.currentFrame);
    this.render();
  }

  tick(): void {
    if (!this.vrm) return;

    const now = performance.now();
    const delta = Math.min((now - this.lastTick) / 1000, 0.1);
    this.lastTick = now;
    const spec = STATE_SPECS.find((item) => item.state === this.currentState) ?? STATE_SPECS[0];
    this.frameElapsed += delta * 1000;
    const duration = spec.durations[this.currentFrame] ?? 140;
    if (this.frameElapsed >= duration) {
      this.frameElapsed = 0;
      this.currentFrame = (this.currentFrame + 1) % spec.frames;
      this.applyStateFrame(this.currentState, this.currentFrame);
    }
    this.vrm.update(delta);
    this.render();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  captureCurrentPng(): string {
    this.render();
    return this.renderer.domElement.toDataURL('image/png');
  }

  async captureAtlasCanvas(onProgress?: (state: PetState, frames: number) => void): Promise<HTMLCanvasElement> {
    if (!this.vrm) {
      throw new Error('VRM is not loaded yet.');
    }
    await this.loadBuiltinMotions();

    const previousState = this.currentState;
    const previousFrame = this.currentFrame;
    const previousPixelRatio = this.renderer.getPixelRatio();
    const atlas = document.createElement('canvas');
    atlas.width = ATLAS_WIDTH;
    atlas.height = ATLAS_HEIGHT;
    const context = atlas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('Could not create atlas canvas context.');

    this.renderer.setPixelRatio(1);
    this.resize(CELL_WIDTH, CELL_HEIGHT);
    context.clearRect(0, 0, atlas.width, atlas.height);

    for (let row = 0; row < STATE_SPECS.length; row += 1) {
      const spec = STATE_SPECS[row];
      onProgress?.(spec.state, spec.frames);
      for (let col = 0; col < spec.frames; col += 1) {
        this.applyStateFrame(spec.state, col);
        this.vrm.update(1 / 30);
        this.render();
        context.drawImage(this.renderer.domElement, col * CELL_WIDTH, row * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT);
      }
      for (let col = spec.frames; col < ATLAS_COLUMNS; col += 1) {
        context.clearRect(col * CELL_WIDTH, row * CELL_HEIGHT, CELL_WIDTH, CELL_HEIGHT);
      }
    }

    this.renderer.setPixelRatio(previousPixelRatio);
    this.resize(CELL_WIDTH, CELL_HEIGHT);
    this.applyStateFrame(previousState, previousFrame);
    this.currentState = previousState;
    this.currentFrame = previousFrame;
    this.render();

    return atlas;
  }

  async captureAtlas(onProgress?: (state: PetState, frames: number) => void): Promise<string> {
    const atlas = await this.captureAtlasCanvas(onProgress);
    return atlas.toDataURL('image/png');
  }

  private setupLights(): void {
    const ambient = new THREE.AmbientLight(0xffffff, 2.5);
    const key = new THREE.DirectionalLight(0xffffff, 2.2);
    key.position.set(2.2, 3.2, 4.5);
    const fill = new THREE.DirectionalLight(0xdcecff, 0.9);
    fill.position.set(-3, 2, 2);
    this.lightRig.add(ambient, key, fill);
    this.scene.add(this.lightRig);
  }

  private ensureLookAtProxy(vrm: VRM): void {
    if (!vrm.lookAt) return;
    const existingProxy = vrm.scene.children.find((object) => object instanceof VRMLookAtQuaternionProxy);
    if (existingProxy) {
      if (!existingProxy.name) existingProxy.name = 'VRMLookAtQuaternionProxy';
      return;
    }

    const proxy = new VRMLookAtQuaternionProxy(vrm.lookAt);
    proxy.name = 'VRMLookAtQuaternionProxy';
    vrm.scene.add(proxy);
  }

  private async loadVRMAnimation(url: string): Promise<VRMAnimation> {
    const loader = new GLTFLoader();
    loader.crossOrigin = 'anonymous';
    loader.register((parser) => new VRMAnimationLoaderPlugin(parser));

    const gltf = await loader.loadAsync(url);
    const animations = gltf.userData.vrmAnimations as VRMAnimation[] | undefined;
    const animation = animations?.[0];
    if (!animation) {
      throw new Error('This file does not contain a VRM Animation.');
    }
    return animation;
  }

  private markBuiltinMotionFailed(motionId: string, message: string): void {
    for (const [state, assignedMotionId] of this.stateMotionIds.entries()) {
      if (assignedMotionId === motionId) {
        this.stateMotionIds.delete(state);
        this.motionAssignments[state] = {
          source: 'manual',
          label: MANUAL_ASSIGNMENT.label,
          error: message,
        };
      }
    }
  }

  private async loadBuiltinMotion(motionId: string): Promise<void> {
    const existing = this.motionLibrary.get(motionId);
    if (existing) {
      this.prepareMotionClip(motionId);
      return;
    }

    const motion = BUILTIN_MOTION_BY_ID.get(motionId);
    if (!motion) {
      this.markBuiltinMotionFailed(motionId, 'Unknown built-in motion.');
      throw new Error('Unknown built-in motion.');
    }

    const existingPromise = this.builtinMotionPromises.get(motionId);
    if (existingPromise) return existingPromise;

    const promise = this.loadVRMAnimation(motion.url)
      .then((animation) => {
        this.motionLibrary.set(motion.id, {
          ...motion,
          source: 'builtin',
          animation,
          clip: null,
          mixer: null,
        });
        this.prepareMotionClip(motion.id);
      })
      .catch((error) => {
        const message = error instanceof Error ? error.message : 'Could not load builtin VRMA.';
        this.markBuiltinMotionFailed(motionId, message);
        this.builtinMotionPromises.delete(motionId);
        throw error;
      });

    this.builtinMotionPromises.set(motionId, promise);
    return promise;
  }

  private prepareAllMotionClips(): void {
    for (const motion of this.motionLibrary.values()) {
      motion.clip = null;
      motion.mixer = null;
    }
    for (const motionId of this.motionLibrary.keys()) {
      this.prepareMotionClip(motionId);
    }
  }

  private prepareMotionClip(motionId: string): void {
    if (!this.vrm) return;

    const motion = this.motionLibrary.get(motionId);
    if (!motion) return;

    const clip = this.constrainClipForAtlas(createVRMAnimationClip(motion.animation, this.vrm));
    const mixer = new THREE.AnimationMixer(this.vrm.scene);
    const action = mixer.clipAction(clip);
    action.setLoop(THREE.LoopRepeat, Infinity);
    action.play();
    motion.clip = clip;
    motion.mixer = mixer;
  }

  private constrainClipForAtlas(clip: THREE.AnimationClip): THREE.AnimationClip {
    const tracks = clip.tracks.map((track) => {
      const clonedTrack = track.clone();
      if (clonedTrack.name.endsWith('.position')) {
        for (let i = 0; i < clonedTrack.values.length; i += 3) {
          clonedTrack.values[i] = 0;
          clonedTrack.values[i + 2] = 0;
        }
      }
      return clonedTrack;
    });
    return new THREE.AnimationClip(clip.name, clip.duration, tracks);
  }

  private normalizeModel(): void {
    if (!this.vrm) return;

    this.modelRoot.position.set(0, 0, 0);
    this.modelRoot.rotation.set(0, 0, 0);
    this.modelRoot.scale.setScalar(1);
    this.vrm.humanoid.resetNormalizedPose();
    this.vrm.update(0);
    this.scene.updateMatrixWorld(true);

    const box = new THREE.Box3().setFromObject(this.modelRoot);
    const size = box.getSize(new THREE.Vector3());
    const center = box.getCenter(new THREE.Vector3());
    this.modelCenter.copy(center);
    const widestHorizontalAxis = Math.max(size.x, size.z);
    const scale = Math.min(
      (CAMERA_WIDTH * 0.66) / Math.max(widestHorizontalAxis, 0.001),
      (CAMERA_HEIGHT * 0.66) / Math.max(size.y, 0.001),
    );

    this.baseScale = scale;
    const activeScale = this.baseScale * this.adjustments.scale;
    this.modelRoot.scale.setScalar(activeScale);
    this.modelRoot.position.set(-center.x * activeScale, -center.y * activeScale - 0.03, -center.z * activeScale);
    this.basePosition.copy(this.modelRoot.position);
    this.scene.updateMatrixWorld(true);
  }

  private resetVrmPose(): void {
    if (!this.vrm) return;
    this.vrm.humanoid.resetNormalizedPose();
    this.vrm.expressionManager?.resetValues();
    this.vrm.lookAt?.reset();
  }

  private applyModelTransform(yaw: number, offsetY = 0): void {
    this.modelRoot.rotation.set(0, yaw + this.adjustments.yaw, 0);
    const activeScale = this.baseScale * this.adjustments.scale;
    this.modelRoot.scale.setScalar(activeScale);
    this.modelRoot.position.set(
      -this.modelCenter.x * activeScale,
      -this.modelCenter.y * activeScale - 0.03,
      -this.modelCenter.z * activeScale,
    );
    this.modelRoot.position.x += this.adjustments.offsetX;
    this.modelRoot.position.y += offsetY;
    this.modelRoot.position.y += this.adjustments.offsetY;
  }

  private getStateYaw(state: PetState): number {
    if (state === 'running-right') return -Math.PI / 2;
    if (state === 'running-left') return Math.PI / 2;
    return 0;
  }

  private applyMotionFrame(state: PetState, frameIndex: number): boolean {
    if (!this.vrm) return false;

    const motionId = this.stateMotionIds.get(state);
    const motion = motionId ? this.motionLibrary.get(motionId) : null;
    if (!motion?.clip || !motion.mixer || motion.clip.duration <= 0) {
      return false;
    }

    const spec = STATE_SPECS.find((item) => item.state === state) ?? STATE_SPECS[0];
    // Sample the middle of each atlas cell so retargeted VRMA clips with a bind-pose key at 0s
    // do not flash a T-pose in the first frame.
    const time = ((frameIndex + 0.5) / spec.frames) * motion.clip.duration;
    this.resetVrmPose();
    if (this.vrm.lookAt) {
      this.vrm.lookAt.autoUpdate = motion.animation.lookAtTrack != null;
    }
    motion.mixer.setTime(time);
    motion.mixer.update(0);
    this.applyModelTransform(this.getStateYaw(state));
    this.vrm.update(1 / 30);
    this.scene.updateMatrixWorld(true);
    return true;
  }

  private applyStateFrame(state: PetState, frameIndex: number): void {
    if (!this.vrm) return;
    this.currentState = state;
    this.currentFrame = frameIndex;

    if (this.applyMotionFrame(state, frameIndex)) {
      return;
    }

    const poseFrame = buildPoseFrame(this.vrm, state, frameIndex);
    this.resetVrmPose();
    this.vrm.humanoid.setNormalizedPose(poseFrame.pose);
    for (const [name, weight] of Object.entries(poseFrame.expressionWeights)) {
      this.vrm.expressionManager?.setValue(name, weight);
    }
    this.applyModelTransform(poseFrame.yaw, poseFrame.offsetY);
    this.vrm.update(1 / 30);
    this.scene.updateMatrixWorld(true);
  }
}
