import * as THREE from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import { DRACOLoader } from "three/examples/jsm/loaders/DRACOLoader.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import walkableMetaRaw from "../data/walkableMeta.json";
import type { TourAreaId } from "../data/property";

export interface WalkZone {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  floorY: number;
}

export interface StairRamp {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  zStart: number;
  zEnd: number;
  yStart: number;
  yEnd: number;
}

export interface ObstacleBox {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

export interface RoomPose {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
}

export interface WalkPortal {
  id: string;
  label: string;
  targetArea: TourAreaId;
  targetRoom: string;
  x: number;
  y: number;
  z: number;
}

export interface AreaWalkMeta {
  glb: string;
  lightmapDesktop: string;
  lightmapMobile: string;
  walkZones: WalkZone[];
  stairRamps: StairRamp[];
  obstacles: ObstacleBox[];
  rooms: Record<string, RoomPose>;
  portals: WalkPortal[];
}

const WALK_META = walkableMetaRaw as Record<TourAreaId, AreaWalkMeta>;

export interface InteriorWalkCallbacks {
  onRoomZoneChange: (roomId: string) => void;
  onSelectPortal: (areaId: TourAreaId, roomId: string) => void;
  onLoadStart: () => void;
  onLoadComplete: () => void;
}

const EYE_HEIGHT = 1.65;
const BODY_RADIUS = 0.28;

export class InteriorWalkScene {
  private container: HTMLElement;
  private portalLayer: HTMLElement;
  private callbacks: InteriorWalkCallbacks;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private gltfLoader: GLTFLoader;
  private texLoader = new THREE.TextureLoader();

  private loadedGroups = new Map<TourAreaId, THREE.Group>();
  private loadingPromises = new Map<TourAreaId, Promise<THREE.Group>>();
  private activeAreaId: TourAreaId | null = null;
  private activeGroup: THREE.Group | null = null;

  private active = false;
  private rafId = 0;
  private lastTs = 0;
  private lastIdleRender = 0;
  private resizeObserver: ResizeObserver;

  // Player first-person state
  private pos = new THREE.Vector3(0, 0, 0); // feet position (camera is at pos.y + EYE_HEIGHT)
  private yaw = 0;
  private pitch = 0;
  private targetYaw = 0;
  private targetPitch = 0;
  private velocity = new THREE.Vector3();

  // Smooth glide target (click-on-floor or room teleport)
  private glideTarget: { x: number; y: number; z: number; yaw?: number; pitch?: number } | null = null;

  // Input state
  private keys = new Set<string>();
  private isDragging = false;
  private pointerDownPos: { x: number; y: number } | null = null;
  private lastDragPos = { x: 0, y: 0 };
  private joystickVec = { x: 0, y: 0 }; // x: strafe, y: forward (-1..1)

  // Floor target ring reticle
  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private floorRing: THREE.Mesh;

  // Projected 3D door/stair portal buttons
  private portalButtons: { el: HTMLButtonElement; portal: WalkPortal }[] = [];
  private lastReportedRoomId: string | null = null;

  constructor(container: HTMLElement, portalLayer: HTMLElement, callbacks: InteriorWalkCallbacks) {
    this.container = container;
    this.portalLayer = portalLayer;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xd2dde6);

    const w = container.clientWidth || 1200;
    const h = container.clientHeight || 680;
    this.camera = new THREE.PerspectiveCamera(62, w / h, 0.08, 120);
    this.camera.rotation.order = "YXZ";

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.0;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "walk-canvas";
    this.renderer.domElement.dataset.testid = "walk-canvas";
    this.renderer.domElement.style.display = "none";
    container.appendChild(this.renderer.domElement);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();

    // Local Draco-enabled GLTF loader
    const draco = new DRACOLoader();
    draco.setDecoderPath("./draco/");
    this.gltfLoader = new GLTFLoader();
    this.gltfLoader.setDRACOLoader(draco);

    // Subtle real-time fill + warm directional light complementing Cycles baked lightmaps
    const hemi = new THREE.HemisphereLight(0xf4f1ea, 0x8d7f6e, 0.12);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xffe6c4, 0.18);
    sun.position.set(8, 14, -10);
    this.scene.add(sun);

    // Load Poly Haven 1K HDRI for panoramic window views & glass/brass/mirror reflections
    new RGBELoader().load(
      "./exterior/autumn_hill_view_1k.hdr",
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.background = hdrTex;
        this.scene.backgroundIntensity = 1.0;
        const envRT = this.pmremGenerator.fromEquirectangular(hdrTex);
        this.envRenderTarget = envRT;
        this.scene.environment = envRT.texture;
        this.scene.environmentIntensity = 0.72;
      },
      undefined,
      () => {
        this.scene.background = new THREE.Color(0xcad9e6);
      }
    );

    // Sleek champagne-gold floor click reticle
    const ringGeo = new THREE.RingGeometry(0.16, 0.24, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xd4ae72,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
      side: THREE.DoubleSide
    });
    this.floorRing = new THREE.Mesh(ringGeo, ringMat);
    this.floorRing.visible = false;
    this.scene.add(this.floorRing);

    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.lastTs = performance.now();
    this.animate(this.lastTs);
  }

  private async loadAreaGroup(areaId: TourAreaId): Promise<THREE.Group> {
    const cached = this.loadedGroups.get(areaId);
    if (cached) return cached;
    const inflight = this.loadingPromises.get(areaId);
    if (inflight) return inflight;

    const meta = WALK_META[areaId];
    const isMobile = window.innerWidth < 768;
    const lmUrl = isMobile ? meta.lightmapMobile : meta.lightmapDesktop;

    const promise = new Promise<THREE.Group>((resolve, reject) => {
      this.gltfLoader.load(
        meta.glb,
        (gltf) => {
          const root = gltf.scene;
          const lmTex = this.texLoader.load(lmUrl);
          lmTex.flipY = false;
          lmTex.channel = 1;
          lmTex.colorSpace = THREE.SRGBColorSpace;

          root.traverse((obj) => {
            if (!(obj as THREE.Mesh).isMesh) return;
            const mesh = obj as THREE.Mesh;
            const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];

            const isArchShell = Boolean(mesh.geometry.attributes.uv1);

            const upgraded = mats.map((m) => {
              const std = m as THREE.MeshStandardMaterial;
              if (!std) return m;

              // Upgrade glass & mirrors to photoreal physical reflections
              if (std.name === "Mat_Glass") {
                return new THREE.MeshPhysicalMaterial({
                  color: new THREE.Color(0xc8dce6),
                  roughness: 0.04,
                  metalness: 0.08,
                  clearcoat: 1.0,
                  clearcoatRoughness: 0.04,
                  ior: 1.52,
                  reflectivity: 0.95,
                  envMapIntensity: 2.1,
                  transparent: true,
                  opacity: 0.24,
                  depthWrite: false
                });
              }
              if (std.name === "Mat_Mirror") {
                return new THREE.MeshStandardMaterial({
                  color: new THREE.Color(0xf2f5f7),
                  roughness: 0.03,
                  metalness: 0.96,
                  envMapIntensity: 1.85
                });
              }
              if (std.name === "Mat_LedWarm" || std.name === "Mat_Hearth" || std.name === "Mat_WineGlow") {
                std.emissiveIntensity = Math.max(std.emissiveIntensity || 1.2, 1.4);
                return std;
              }
              if (std.name.startsWith("dining_table")) {
                std.map = null;
                std.color.set(0xd9cfbf);
                std.roughness = 0.85;
                std.needsUpdate = true;
              }
              if (std.name === "Mat_SofaCream") {
                std.map = null;
                std.color.set(0xede7dd);
                std.roughness = 0.9;
                std.needsUpdate = true;
              } else if (std.name === "Mat_SofaTaupe") {
                std.map = null;
                std.color.set(0xb5aba0);
                std.roughness = 0.9;
                std.needsUpdate = true;
              } else if (std.name === "Mat_RugWool") {
                std.map = null;
                std.color.set(0xdfd8cc);
                std.roughness = 0.96;
                std.needsUpdate = true;
              }

              // Apply Cycles baked GI+AO lightmap to architectural shell UV2!
              if (isArchShell && std.isMeshStandardMaterial) {
                std.lightMap = lmTex;
                std.aoMap = lmTex;
                std.aoMapIntensity = 0.6;
                std.lightMapIntensity = 1.15;
                std.onBeforeCompile = (shader) => {
                  shader.fragmentShader = shader.fragmentShader.replace(
                    "#include <lights_fragment_maps>",
                    "#include <lights_fragment_maps>\n#if defined( USE_LIGHTMAP )\n  reflectedLight.indirectDiffuse = pow(max(reflectedLight.indirectDiffuse, vec3(0.0)), vec3(1.55));\n#endif"
                  );
                };
                std.customProgramCacheKey = () => "lm-contrast";
                std.color.multiplyScalar(1.0);
                std.envMapIntensity = 0.55;
                std.needsUpdate = true;
              } else if (std.isMeshStandardMaterial) {
                std.envMapIntensity = 0.85;
              }
              return std;
            });

            mesh.material = Array.isArray(mesh.material) ? upgraded : upgraded[0];
          });

          this.loadedGroups.set(areaId, root);
          this.loadingPromises.delete(areaId);
          resolve(root);
        },
        undefined,
        (err) => {
          this.loadingPromises.delete(areaId);
          reject(err);
        }
      );
    });

    this.loadingPromises.set(areaId, promise);
    return promise;
  }

  public async showAreaRoom(areaId: TourAreaId, roomId: string, withFlyIn = false) {
    this.callbacks.onLoadStart();
    try {
      const group = await this.loadAreaGroup(areaId);
      if (this.activeGroup && this.activeGroup !== group) {
        this.scene.remove(this.activeGroup);
      }
      if (this.activeGroup !== group) {
        this.scene.add(group);
        this.activeGroup = group;
      }
      this.activeAreaId = areaId;
      this.rebuildPortals(areaId);

      const meta = WALK_META[areaId];
      const spawn = meta.rooms[roomId] ?? Object.values(meta.rooms)[0];
      if (spawn) {
        this.lastReportedRoomId = roomId;
        if (withFlyIn) {
          // Start slightly pulled back along look vector and glide smoothly into the room!
          const backX = Math.sin(spawn.yaw) * 1.4;
          const backZ = Math.cos(spawn.yaw) * 1.4;
          this.pos.set(spawn.x + backX, spawn.y, spawn.z + backZ);
          this.yaw = spawn.yaw;
          this.targetYaw = spawn.yaw;
          this.pitch = spawn.pitch;
          this.targetPitch = spawn.pitch;
          this.glideTarget = { x: spawn.x, y: spawn.y, z: spawn.z, yaw: spawn.yaw, pitch: spawn.pitch };
        } else {
          this.pos.set(spawn.x, spawn.y, spawn.z);
          this.yaw = spawn.yaw;
          this.targetYaw = spawn.yaw;
          this.pitch = spawn.pitch;
          this.targetPitch = spawn.pitch;
          this.glideTarget = null;
        }
        this.syncCamera();
      }
    } finally {
      this.callbacks.onLoadComplete();
    }
  }

  public glideToRoom(roomId: string) {
    if (!this.activeAreaId) return;
    const spawn = WALK_META[this.activeAreaId]?.rooms[roomId];
    if (!spawn) return;
    this.lastReportedRoomId = roomId;
    this.glideTarget = {
      x: spawn.x,
      y: spawn.y,
      z: spawn.z,
      yaw: spawn.yaw,
      pitch: spawn.pitch
    };
  }

  public setActive(active: boolean) {
    this.active = active;
    this.renderer.domElement.style.display = active ? "block" : "none";
    this.portalLayer.style.display = active ? "block" : "none";
    if (!active) {
      this.keys.clear();
      this.joystickVec = { x: 0, y: 0 };
      this.floorRing.visible = false;
      if (document.pointerLockElement === this.renderer.domElement) {
        document.exitPointerLock();
      }
    } else {
      this.handleResize();
    }
  }

  public setJoystick(x: number, y: number) {
    this.joystickVec.x = THREE.MathUtils.clamp(x, -1, 1);
    this.joystickVec.y = THREE.MathUtils.clamp(y, -1, 1);
    if (Math.hypot(x, y) > 0.1) this.glideTarget = null;
  }

  public requestPointerLock() {
    if (!this.active) return;
    this.renderer.domElement.requestPointerLock?.();
  }

  public adjustFov(delta: number) {
    this.camera.fov = THREE.MathUtils.clamp(this.camera.fov + delta, 42, 78);
    this.camera.updateProjectionMatrix();
  }

  public getPlayerPose() {
    return {
      areaId: this.activeAreaId,
      x: Number(this.pos.x.toFixed(3)),
      y: Number(this.pos.y.toFixed(3)),
      z: Number(this.pos.z.toFixed(3)),
      eyeY: Number((this.pos.y + EYE_HEIGHT).toFixed(3)),
      yaw: Number(this.yaw.toFixed(3)),
      pitch: Number(this.pitch.toFixed(3))
    };
  }

  // Deterministic movement helper for automated Playwright walk & collision verification
  public stepMove(forwardMeters: number, strafeMeters = 0) {
    const fwdX = -Math.sin(this.yaw);
    const fwdZ = -Math.cos(this.yaw);
    const rightX = Math.cos(this.yaw);
    const rightZ = -Math.sin(this.yaw);
    const dx = fwdX * forwardMeters + rightX * strafeMeters;
    const dz = fwdZ * forwardMeters + rightZ * strafeMeters;
    const steps = Math.max(1, Math.ceil(Math.hypot(dx, dz) / 0.12));
    for (let i = 0; i < steps; i++) {
      this.tryMoveTo(this.pos.x + dx / steps, this.pos.z + dz / steps);
    }
    this.syncCamera();
    return this.getPlayerPose();
  }

  private rebuildPortals(areaId: TourAreaId) {
    this.portalLayer.innerHTML = "";
    this.portalButtons = [];
    const meta = WALK_META[areaId];
    if (!meta) return;

    for (const p of meta.portals) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pano-hotspot walk-portal";
      btn.dataset.testid = `portal-${p.id}`;
      btn.innerHTML = `<span class="pano-hotspot-ring"><span class="pano-hotspot-dot"></span></span><span class="pano-hotspot-label">${p.label}</span>`;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectPortal(p.targetArea, p.targetRoom);
      });
      this.portalLayer.appendChild(btn);
      this.portalButtons.push({ el: btn, portal: p });
    }
  }

  private evaluateFloorY(x: number, z: number, currentY: number): number | null {
    if (!this.activeAreaId) return null;
    const meta = WALK_META[this.activeAreaId];

    // Check stair ramps first (choose ramp closest to current floor elevation!)
    let bestY: number | null = null;
    let bestDiff = Infinity;

    for (const r of meta.stairRamps) {
      if (x >= r.minX && x <= r.maxX && z >= r.minZ && z <= r.maxZ) {
        const t = THREE.MathUtils.clamp((z - r.zStart) / (r.zEnd - r.zStart), 0, 1);
        const ry = THREE.MathUtils.lerp(r.yStart, r.yEnd, t);
        const diff = Math.abs(ry - currentY);
        if (diff <= 0.85 && diff < bestDiff) {
          bestDiff = diff;
          bestY = ry;
        }
      }
    }

    // Check flat walkable floor zones
    for (const zbox of meta.walkZones) {
      if (x >= zbox.minX && x <= zbox.maxX && z >= zbox.minZ && z <= zbox.maxZ) {
        const diff = Math.abs(zbox.floorY - currentY);
        if (diff <= 0.85 && diff < bestDiff) {
          bestDiff = diff;
          bestY = zbox.floorY;
        }
      }
    }

    if (bestY === null) return null;

    // Check furniture/island obstacles at this elevation
    for (const ob of meta.obstacles) {
      if (
        bestY + 0.5 >= ob.minY &&
        bestY <= ob.maxY &&
        x >= ob.minX - BODY_RADIUS &&
        x <= ob.maxX + BODY_RADIUS &&
        z >= ob.minZ - BODY_RADIUS &&
        z <= ob.maxZ + BODY_RADIUS
      ) {
        return null;
      }
    }

    return bestY;
  }

  private tryMoveTo(nextX: number, nextZ: number) {
    const bothY = this.evaluateFloorY(nextX, nextZ, this.pos.y);
    if (bothY !== null) {
      this.pos.set(nextX, bothY, nextZ);
      return true;
    }
    // Smooth wall sliding: try X alone, then Z alone
    const xOnlyY = this.evaluateFloorY(nextX, this.pos.z, this.pos.y);
    if (xOnlyY !== null) {
      this.pos.set(nextX, xOnlyY, this.pos.z);
      return true;
    }
    const zOnlyY = this.evaluateFloorY(this.pos.x, nextZ, this.pos.y);
    if (zOnlyY !== null) {
      this.pos.set(this.pos.x, zOnlyY, nextZ);
      return true;
    }
    return false;
  }

  private detectNearestRoom() {
    if (!this.activeAreaId) return;
    const rooms = WALK_META[this.activeAreaId]?.rooms;
    if (!rooms) return;
    let bestId: string | null = null;
    let bestDist = Infinity;
    for (const [rid, rp] of Object.entries(rooms)) {
      const d = Math.hypot(this.pos.x - rp.x, (this.pos.y - rp.y) * 2.5, this.pos.z - rp.z);
      if (d < bestDist) {
        bestDist = d;
        bestId = rid;
      }
    }
    if (bestId && bestId !== this.lastReportedRoomId && bestDist < 2.6) {
      this.lastReportedRoomId = bestId;
      this.callbacks.onRoomZoneChange(bestId);
    }
  }

  private getFloorHit(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    // Intersect horizontal plane at current floor level
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -this.pos.y);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(plane, hit)) return null;
    if (hit.distanceTo(this.pos) > 16) return null;

    const validY = this.evaluateFloorY(hit.x, hit.z, this.pos.y);
    if (validY === null) return null;
    hit.y = validY;
    return hit;
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    window.addEventListener("keydown", (e) => {
      if (!this.active) return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      const k = e.key.toLowerCase();
      if (["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
        this.keys.add(k);
        this.glideTarget = null;
        if (k.startsWith("arrow")) e.preventDefault();
      }
    });

    window.addEventListener("keyup", (e) => {
      this.keys.delete(e.key.toLowerCase());
    });

    dom.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      this.isDragging = true;
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
      this.lastDragPos = { x: e.clientX, y: e.clientY };
      dom.setPointerCapture(e.pointerId);
    });

    dom.addEventListener("pointermove", (e) => {
      if (!this.active) return;
      if (document.pointerLockElement === dom) {
        this.targetYaw -= e.movementX * 0.0024;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch - e.movementY * 0.0022, -1.15, 1.15);
        return;
      }
      if (this.isDragging) {
        const dx = e.clientX - this.lastDragPos.x;
        const dy = e.clientY - this.lastDragPos.y;
        this.lastDragPos = { x: e.clientX, y: e.clientY };
        this.targetYaw += dx * 0.0038;
        this.targetPitch = THREE.MathUtils.clamp(this.targetPitch + dy * 0.0032, -1.15, 1.15);
        this.floorRing.visible = false;
      } else {
        const hit = this.getFloorHit(e.clientX, e.clientY);
        if (hit) {
          this.floorRing.position.set(hit.x, hit.y + 0.03, hit.z);
          this.floorRing.visible = true;
          dom.style.cursor = "pointer";
        } else {
          this.floorRing.visible = false;
          dom.style.cursor = "grab";
        }
      }
    });

    dom.addEventListener("pointerup", (e) => {
      if (!this.active) return;
      this.isDragging = false;
      if (this.pointerDownPos) {
        const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
        this.pointerDownPos = null;
        if (dist < 7 && document.pointerLockElement !== dom) {
          const hit = this.getFloorHit(e.clientX, e.clientY);
          if (hit) {
            this.glideTarget = { x: hit.x, y: hit.y, z: hit.z };
          }
        }
      }
    });

    dom.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.adjustFov(e.deltaY > 0 ? 3 : -3);
      },
      { passive: false }
    );
  }

  private syncCamera() {
    this.camera.position.set(this.pos.x, this.pos.y + EYE_HEIGHT, this.pos.z);
    this.camera.rotation.y = this.yaw;
    this.camera.rotation.x = this.pitch;
  }

  private updatePortalPositions() {
    const w = this.container.clientWidth || 1200;
    const h = this.container.clientHeight || 680;
    const v = new THREE.Vector3();

    for (const { el, portal } of this.portalButtons) {
      // Only show portals near the player's current floor level
      const elevDiff = Math.abs(portal.y - (this.pos.y + 1.35));
      if (elevDiff > 2.2) {
        el.style.display = "none";
        continue;
      }
      v.set(portal.x, portal.y, portal.z);
      v.project(this.camera);
      if (v.z > 1) {
        el.style.display = "none";
        continue;
      }
      const sx = (v.x * 0.5 + 0.5) * w;
      const sy = (-v.y * 0.5 + 0.5) * h;
      if (sx < -60 || sx > w + 60 || sy < -40 || sy > h + 40) {
        el.style.display = "none";
      } else {
        el.style.display = "flex";
        el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%)`;
      }
    }
  }

  private handleResize() {
    const w = this.container.clientWidth || 1200;
    const h = this.container.clientHeight || 680;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = (ts: number) => {
    this.rafId = requestAnimationFrame(this.animate);
    const dt = Math.min((ts - this.lastTs) / 1000, 0.05);
    this.lastTs = ts;
    if (!this.active) return;

    // Smooth look interpolation
    this.yaw += (this.targetYaw - this.yaw) * Math.min(1, dt * 14);
    this.pitch += (this.targetPitch - this.pitch) * Math.min(1, dt * 14);

    // Keyboard + Mobile Joystick velocity
    let moveFwd = this.joystickVec.y;
    let moveStrafe = this.joystickVec.x;
    if (this.keys.has("w") || this.keys.has("arrowup")) moveFwd += 1;
    if (this.keys.has("s") || this.keys.has("arrowdown")) moveFwd -= 1;
    if (this.keys.has("d") || this.keys.has("arrowright")) moveStrafe += 1;
    if (this.keys.has("a") || this.keys.has("arrowleft")) moveStrafe -= 1;

    const len = Math.hypot(moveFwd, moveStrafe);
    if (len > 0.02) {
      const nFwd = moveFwd / Math.max(1, len);
      const nStrafe = moveStrafe / Math.max(1, len);
      const speed = 3.2;
      const fwdX = -Math.sin(this.yaw);
      const fwdZ = -Math.cos(this.yaw);
      const rightX = Math.cos(this.yaw);
      const rightZ = -Math.sin(this.yaw);

      const targetVx = (fwdX * nFwd + rightX * nStrafe) * speed;
      const targetVz = (fwdZ * nFwd + rightZ * nStrafe) * speed;
      this.velocity.x += (targetVx - this.velocity.x) * Math.min(1, dt * 12);
      this.velocity.z += (targetVz - this.velocity.z) * Math.min(1, dt * 12);
    } else {
      this.velocity.multiplyScalar(Math.max(0, 1 - dt * 12));
    }

    if (this.velocity.lengthSq() > 0.0004) {
      this.tryMoveTo(this.pos.x + this.velocity.x * dt, this.pos.z + this.velocity.z * dt);
      this.detectNearestRoom();
    } else if (this.glideTarget) {
      // Smooth click-on-floor or room glide
      const dx = this.glideTarget.x - this.pos.x;
      const dz = this.glideTarget.z - this.pos.z;
      const dy = this.glideTarget.y - this.pos.y;
      const dist = Math.hypot(dx, dz, dy);
      if (dist < 0.05) {
        this.pos.set(this.glideTarget.x, this.glideTarget.y, this.glideTarget.z);
        this.glideTarget = null;
        this.detectNearestRoom();
      } else {
        const step = Math.min(dist, Math.max(4.5, dist * 6.0) * dt);
        const nx = this.pos.x + (dx / dist) * step;
        const nz = this.pos.z + (dz / dist) * step;
        if (Math.abs(dy) > 0.4) {
          // Cross-floor stair room glide
          this.pos.set(nx, this.pos.y + (dy / dist) * step, nz);
        } else {
          const moved = this.tryMoveTo(nx, nz);
          if (!moved) this.glideTarget = null;
        }
        if (this.glideTarget && this.glideTarget.yaw !== undefined) {
          this.targetYaw = this.glideTarget.yaw;
        }
        if (this.glideTarget && this.glideTarget.pitch !== undefined) {
          this.targetPitch = this.glideTarget.pitch;
        }
      }
    }

    const isMoving =
      Math.abs(this.targetYaw - this.yaw) > 0.0005 ||
      Math.abs(this.targetPitch - this.pitch) > 0.0005 ||
      this.velocity.lengthSq() > 0.0004 ||
      this.glideTarget !== null ||
      this.isDragging ||
      len > 0.02;

    if (isMoving || ts - this.lastIdleRender > 120) {
      this.lastIdleRender = ts;
      this.syncCamera();
      this.renderer.render(this.scene, this.camera);
      this.updatePortalPositions();
    }
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.envRenderTarget?.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
