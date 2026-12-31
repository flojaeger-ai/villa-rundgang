import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { RGBELoader } from "three/examples/jsm/loaders/RGBELoader.js";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { TourAreaId, UnitId } from "../data/property";

interface UnitGroupRef {
  unitId: UnitId;
  hitMeshes: THREE.Object3D[];
  highlightMesh: THREE.Mesh;
  outlineMesh: THREE.LineSegments;
}

export interface ExteriorCallbacks {
  onHoverUnit: (unitId: UnitId | null, clientX: number, clientY: number) => void;
  onSelectUnit: (unitId: UnitId) => void;
}

function seededRandom(seed: number): () => number {
  let s = seed % 2147483647;
  if (s <= 0) s += 2147483646;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

function createContactShadowTexture(): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 128;
  c.height = 128;
  const ctx = c.getContext("2d")!;
  const g = ctx.createRadialGradient(64, 64, 8, 64, 64, 62);
  g.addColorStop(0, "rgba(18, 20, 16, 0.42)");
  g.addColorStop(0.55, "rgba(18, 20, 16, 0.16)");
  g.addColorStop(1, "rgba(18, 20, 16, 0.0)");
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function createFoliageSprigTexture(variant: "deciduous" | "cypress" | "vine"): THREE.CanvasTexture {
  const c = document.createElement("canvas");
  c.width = 256;
  c.height = 256;
  const ctx = c.getContext("2d")!;
  ctx.clearRect(0, 0, 256, 256);

  const rand = seededRandom(variant === "deciduous" ? 101 : variant === "cypress" ? 202 : 303);

  // Subtle twig stems
  ctx.strokeStyle = "#4a3b2a";
  ctx.lineWidth = variant === "cypress" ? 2.5 : 3.5;
  ctx.beginPath();
  ctx.moveTo(128, 242);
  ctx.quadraticCurveTo(124, 150, 128, 36);
  ctx.stroke();

  const count = variant === "cypress" ? 85 : variant === "vine" ? 48 : 58;
  for (let i = 0; i < count; i++) {
    const t = rand();
    const angle = (rand() - 0.5) * Math.PI * 1.4;
    const radius = variant === "cypress" ? (26 + rand() * 52) * (0.45 + 0.55 * t) : 22 + rand() * 88;
    const cx = 128 + Math.cos(angle) * radius * (variant === "cypress" ? 0.65 : 1.0);
    const cy = 128 + Math.sin(angle) * radius * 0.85;

    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate(rand() * Math.PI * 2);

    const lw = variant === "cypress" ? 9 + rand() * 9 : variant === "vine" ? 18 + rand() * 14 : 14 + rand() * 14;
    const lh = variant === "cypress" ? 22 + rand() * 16 : lw * (1.25 + rand() * 0.45);

    const palette =
      variant === "cypress"
        ? ["#2d4426", "#37522e", "#24391f", "#456138"]
        : variant === "vine"
          ? ["#48652c", "#5c7a36", "#6d883c", "#838e3a", "#3d5625"]
          : ["#3e592d", "#4f6d38", "#5f7d42", "#758947", "#324924"];

    ctx.fillStyle = palette[Math.floor(rand() * palette.length)];
    ctx.beginPath();
    ctx.ellipse(0, 0, lw * 0.5, lh * 0.5, 0, 0, Math.PI * 2);
    ctx.fill();

    // Soft leaf highlight
    ctx.fillStyle = "rgba(255, 248, 215, 0.14)";
    ctx.beginPath();
    ctx.ellipse(-lw * 0.12, -lh * 0.12, lw * 0.24, lh * 0.26, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  return tex;
}

export class ExteriorScene {
  private container: HTMLElement;
  private callbacks: ExteriorCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private unitGroups: UnitGroupRef[] = [];
  private hoveredUnit: UnitId | null = null;
  private lastRayTs = 0;
  private needsRender = true;
  private lastFrameTs = 0;
  private flyAnim: { startPos: THREE.Vector3; endPos: THREE.Vector3; startTarget: THREE.Vector3; endTarget: THREE.Vector3; startTs: number; dur: number; done: () => void } | null = null;
  private pointerDownPos: { x: number; y: number } | null = null;
  private rafId = 0;
  private active = true;
  private introActive = true;
  private introAngle = 0.62;
  private resizeObserver: ResizeObserver;
  private texLoader = new THREE.TextureLoader();
  private pmremGenerator: THREE.PMREMGenerator;
  private envRenderTarget: THREE.WebGLRenderTarget | null = null;
  private contactShadowTex: THREE.CanvasTexture;

  private readonly defaultCamPos = new THREE.Vector3(17.5, 9.8, 19.2);
  private readonly defaultTarget = new THREE.Vector3(0, 4.6, 0.4);

  constructor(container: HTMLElement, callbacks: ExteriorCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0xc8d7e4);
    this.scene.fog = new THREE.FogExp2(0xd9dfd7, 0.0044);

    const w = container.clientWidth || 1200;
    const h = container.clientHeight || 680;
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.25, 320);
    this.camera.position.copy(this.defaultCamPos);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: "high-performance",
      preserveDrawingBuffer: true
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
    this.renderer.setSize(w, h);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.AgXToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "exterior-canvas";
    this.renderer.domElement.dataset.testid = "exterior-canvas";
    container.appendChild(this.renderer.domElement);

    this.pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.pmremGenerator.compileEquirectangularShader();
    this.contactShadowTex = createContactShadowTexture();

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.copy(this.defaultTarget);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.enablePan = false;
    this.controls.minDistance = 12.5;
    this.controls.maxDistance = 42;
    this.controls.maxPolarAngle = Math.PI / 2 - 0.04;
    this.controls.minPolarAngle = 0.22;
    this.controls.update();
    this.controls.addEventListener("change", () => { this.needsRender = true; });

    this.buildSkyAndLighting();
    this.buildLandscapeAndVineyard();
    this.buildVillaArchitecture();
    this.loadPolyHavenShrubs();
    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private loadTiledTex(path: string, repeatX: number, repeatY: number, isColor: boolean): THREE.Texture {
    const tex = this.texLoader.load(path);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
    tex.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    if (isColor) tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
  }

  private buildSkyAndLighting() {
    // Load Poly Haven 1K HDRI for photographic sky background + realistic image-based lighting
    const rgbeLoader = new RGBELoader();
    rgbeLoader.load(
      "./exterior/autumn_hill_view_1k.hdr",
      (hdrTex) => {
        hdrTex.mapping = THREE.EquirectangularReflectionMapping;
        this.scene.background = hdrTex;
                this.scene.backgroundIntensity = 1.02;

        const envRT = this.pmremGenerator.fromEquirectangular(hdrTex);
        this.envRenderTarget = envRT;
        this.scene.environment = envRT.texture;
        this.scene.environmentIntensity = 0.88;
        this.needsRender = true;
      },
      undefined,
      () => {
        // Fallback soft warm sky if HDR fails
        this.scene.background = new THREE.Color(0xcbdbe8);
      }
    );

    // Subtle sky-ground fill complementing the HDRI IBL
    const hemi = new THREE.HemisphereLight(0xd9e8f8, 0x625a48, 0.52);
    this.scene.add(hemi);

    // Warm late-afternoon sun aligned with HDRI golden light
    const sun = new THREE.DirectionalLight(0xfff1d6, 2.75);
    sun.position.set(26, 28, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(1024, 1024);
    sun.shadow.camera.near = 6;
    sun.shadow.camera.far = 88;
    const d = 24;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.028;
    sun.shadow.radius = 3.2;
    this.scene.add(sun);

    // Soft cool atmospheric bounce light from opposite side
    const bounce = new THREE.DirectionalLight(0xbcd4ec, 0.42);
    bounce.position.set(-22, 12, -18);
    this.scene.add(bounce);
  }

  private getTerrainHeight(x: number, z: number): number {
    const dist = Math.hypot(x, z);
    // Flat architectural building pad within 16m radius, smoothly blending into rolling Pfalz hills
    const flatBlend = THREE.MathUtils.smoothstep(dist, 14.5, 29.0);
    const backSlope = THREE.MathUtils.smoothstep(-z, 10, 88) * 14.5;
    const gentleRoll =
      Math.sin(x * 0.045 + 0.5) * Math.cos(z * 0.04) * 3.8 +
      Math.sin(x * 0.09 - z * 0.06) * 1.45 +
      Math.cos(x * 0.025 + z * 0.03) * 2.6;
    return flatBlend * (backSlope + gentleRoll - 1.2);
  }

  private buildLandscapeAndVineyard() {
    // 1. Sculpted textured Pfalz rolling hills terrain
    const terrainGeo = new THREE.PlaneGeometry(240, 240, 64, 64);
    terrainGeo.rotateX(-Math.PI / 2);
    const pos = terrainGeo.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      pos.setY(i, this.getTerrainHeight(x, z) - 0.06);
    }
    terrainGeo.computeVertexNormals();

    const hillMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/hill_diff.jpg", 26, 26, true),
      normalMap: this.loadTiledTex("./exterior/tex/hill_nor.jpg", 26, 26, false),
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughness: 0.94,
      metalness: 0.0,
      color: new THREE.Color(0x9fb086)
    });
    const terrain = new THREE.Mesh(terrainGeo, hillMat);
    terrain.receiveShadow = true;
    this.scene.add(terrain);

    // 2. Manicured residential lawn plot around the villa with real grass PBR
    const lawnMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/grass_diff.jpg", 12, 12, true),
      normalMap: this.loadTiledTex("./exterior/tex/grass_nor.jpg", 12, 12, false),
      roughnessMap: this.loadTiledTex("./exterior/tex/grass_rough.jpg", 12, 12, false),
      normalScale: new THREE.Vector2(0.65, 0.65),
      roughness: 0.92,
      color: new THREE.Color(0xa6b98b)
    });
    const lawn = new THREE.Mesh(new THREE.CircleGeometry(18.5, 64), lawnMat);
    lawn.rotation.x = -Math.PI / 2;
    lawn.position.y = 0.0;
    lawn.receiveShadow = true;
    this.scene.add(lawn);

    // 3. Natural stone paving patio, stepped walkway & architectural sandstone garden wall
    const stoneDiff = this.loadTiledTex("./exterior/tex/stone_diff.jpg", 5, 4, true);
    const stoneNor = this.loadTiledTex("./exterior/tex/stone_nor.jpg", 5, 4, false);
    const stoneRough = this.loadTiledTex("./exterior/tex/stone_rough.jpg", 5, 4, false);

    const stoneMat = new THREE.MeshStandardMaterial({
      map: stoneDiff,
      normalMap: stoneNor,
      roughnessMap: stoneRough,
      normalScale: new THREE.Vector2(0.55, 0.55),
      roughness: 0.82,
      color: new THREE.Color(0xe6e0d6)
    });

    const patio = new THREE.Mesh(new THREE.BoxGeometry(15.2, 0.16, 12.8), stoneMat);
    patio.position.set(0, 0.08, 1.3);
    patio.receiveShadow = true;
    this.scene.add(patio);

    // Entrance sandstone pathway + stepping pavers
    const pathMat = stoneMat.clone();
    pathMat.map = this.loadTiledTex("./exterior/tex/stone_diff.jpg", 1.5, 5, true);
    const path = new THREE.Mesh(new THREE.BoxGeometry(2.7, 0.12, 10.6), pathMat);
    path.position.set(4.5, 0.06, 11.8);
    path.receiveShadow = true;
    this.scene.add(path);

    // Subtle warm contact shadow around villa base
    const baseAO = new THREE.Mesh(
      new THREE.PlaneGeometry(18.5, 16.0),
      new THREE.MeshBasicMaterial({ map: this.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.65 })
    );
    baseAO.rotation.x = -Math.PI / 2;
    baseAO.position.set(0, 0.168, 0.8);
    this.scene.add(baseAO);

    // Architectural travertine garden border wall + warm evening accent strip
    const wallMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/stucco_diff.jpg", 4, 1, true),
      normalMap: this.loadTiledTex("./exterior/tex/stucco_nor.jpg", 4, 1, false),
      roughness: 0.88,
      color: new THREE.Color(0xece6dc)
    });
    const lowWallFront = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.58, 0.36), wallMat);
    lowWallFront.position.set(-2.2, 0.32, 9.5);
    lowWallFront.castShadow = true;
    lowWallFront.receiveShadow = true;
    this.scene.add(lowWallFront);

    const lowWallCap = new THREE.Mesh(new THREE.BoxGeometry(10.96, 0.07, 0.44), stoneMat);
    lowWallCap.position.set(-2.2, 0.64, 9.5);
    lowWallCap.castShadow = true;
    this.scene.add(lowWallCap);

    // 4. Instanced Pfalz Vineyard Rows climbing the hills behind & beside the villa
    this.buildVineyardRows();

    // 5. Real Botanical Multi-Branch Ornamental Trees (zero cone/lollipop primitives!)
    this.buildBotanicalTrees();
  }

  private buildVineyardRows() {
    const rand = seededRandom(777);
    const postGeo = new THREE.CylinderGeometry(0.038, 0.045, 1.35, 5);
    const postMat = new THREE.MeshStandardMaterial({ color: 0x624e3a, roughness: 0.92 });

    const leafTex = createFoliageSprigTexture("vine");
    const cardGeo = new THREE.PlaneGeometry(0.95, 0.82);
    const vineMat = new THREE.MeshStandardMaterial({
      map: leafTex,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.84,
      metalness: 0.0
    });

    const postMatrices: THREE.Matrix4[] = [];
    const leafMatrices: THREE.Matrix4[] = [];
    const leafColors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();

    // 14 long sunlit vineyard rows sweeping across the rear & eastern Pfalz slopes
    const rowConfigs: { startX: number; endX: number; z: number }[] = [];
    for (let r = 0; r < 11; r++) {
      rowConfigs.push({ startX: -36, endX: 34, z: -15.5 - r * 3.1 });
    }
    for (let r = 0; r < 5; r++) {
      rowConfigs.push({ startX: 16.5, endX: 44, z: -8.0 + r * 3.3 });
    }

    for (const rc of rowConfigs) {
      for (let x = rc.startX; x <= rc.endX; x += 2.8) {
        const y = this.getTerrainHeight(x, rc.z);
        dummy.position.set(x, y + 0.62, rc.z);
        dummy.rotation.set((rand() - 0.5) * 0.06, rand() * Math.PI, (rand() - 0.5) * 0.06);
        dummy.scale.set(1, 0.92 + rand() * 0.16, 1);
        dummy.updateMatrix();
        postMatrices.push(dummy.matrix.clone());
      }
      for (let x = rc.startX + 0.4; x <= rc.endX - 0.4; x += 1.45) {
        const y = this.getTerrainHeight(x, rc.z);
        for (let k = 0; k < 2; k++) {
          dummy.position.set(
            x + (rand() - 0.5) * 0.35,
            y + 0.66 + rand() * 0.38,
            rc.z + (rand() - 0.5) * 0.28
          );
          dummy.rotation.set(
            (rand() - 0.5) * 0.45,
            (k === 0 ? 0.15 : Math.PI * 0.48) + (rand() - 0.5) * 0.55,
            (rand() - 0.5) * 0.3
          );
          const sc = 0.85 + rand() * 0.42;
          dummy.scale.set(sc, sc * 0.92, sc);
          dummy.updateMatrix();
          leafMatrices.push(dummy.matrix.clone());

          const tint = new THREE.Color().setHSL(0.22 + (rand() - 0.5) * 0.07, 0.38 + rand() * 0.14, 0.42 + rand() * 0.14);
          leafColors.push(tint);
        }
      }
    }

    const postsMesh = new THREE.InstancedMesh(postGeo, postMat, postMatrices.length);
    postMatrices.forEach((m, i) => postsMesh.setMatrixAt(i, m));
    postsMesh.castShadow = true;
    postsMesh.receiveShadow = true;
    this.scene.add(postsMesh);

    const vinesMesh = new THREE.InstancedMesh(cardGeo, vineMat, leafMatrices.length);
    leafMatrices.forEach((m, i) => {
      vinesMesh.setMatrixAt(i, m);
      vinesMesh.setColorAt(i, leafColors[i]);
    });
    vinesMesh.castShadow = false;
    vinesMesh.receiveShadow = true;
    this.scene.add(vinesMesh);
  }

  private buildBotanicalTrees() {
    const rand = seededRandom(420);
    const barkMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/wood_diff.jpg", 1, 3, true),
      normalMap: this.loadTiledTex("./exterior/tex/wood_nor.jpg", 1, 3, false),
      roughness: 0.94,
      color: new THREE.Color(0x5a4a3c)
    });

    const decTex = createFoliageSprigTexture("deciduous");
    const cypTex = createFoliageSprigTexture("cypress");

    const decMat = new THREE.MeshStandardMaterial({
      map: decTex,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.82
    });
    const cypMat = new THREE.MeshStandardMaterial({
      map: cypTex,
      alphaTest: 0.38,
      side: THREE.DoubleSide,
      roughness: 0.86
    });

    const decCards: THREE.Matrix4[] = [];
    const decColors: THREE.Color[] = [];
    const cypCards: THREE.Matrix4[] = [];
    const cypColors: THREE.Color[] = [];
    const dummy = new THREE.Object3D();

    const treeSpecs: { x: number; z: number; scale: number; kind: "deciduous" | "cypress" }[] = [
      { x: -11.4, z: 6.4, scale: 1.15, kind: "cypress" },
      { x: -12.8, z: 2.2, scale: 1.05, kind: "deciduous" },
      { x: -10.5, z: -7.2, scale: 1.25, kind: "cypress" },
      { x: 11.2, z: 5.4, scale: 1.15, kind: "deciduous" },
      { x: 12.6, z: -4.8, scale: 1.22, kind: "cypress" },
      { x: 9.8, z: -9.6, scale: 1.12, kind: "deciduous" },
      { x: -15.5, z: -3.2, scale: 1.3, kind: "deciduous" },
      { x: 15.2, z: 1.8, scale: 1.08, kind: "cypress" }
    ];

    for (const t of treeSpecs) {
      const groundY = this.getTerrainHeight(t.x, t.z);
      const grp = new THREE.Group();
      grp.position.set(t.x, groundY, t.z);

      // Soft contact shadow disc under tree
      const sh = new THREE.Mesh(
        new THREE.PlaneGeometry(3.8 * t.scale, 3.8 * t.scale),
        new THREE.MeshBasicMaterial({ map: this.contactShadowTex, transparent: true, depthWrite: false, opacity: 0.5 })
      );
      sh.rotation.x = -Math.PI / 2;
      sh.position.y = 0.03;
      grp.add(sh);

      if (t.kind === "cypress") {
        const trunkH = 3.8 * t.scale;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.05 * t.scale, 0.14 * t.scale, trunkH, 7), barkMat);
        trunk.position.y = trunkH * 0.5;
        trunk.castShadow = true;
        grp.add(trunk);

        // Dense feathery layered foliage cards forming an organic Mediterranean cypress silhouette
        const tiers = 46;
        for (let i = 0; i < tiers; i++) {
          const frac = i / tiers;
          const h = (0.95 + frac * 4.45) * t.scale;
          const profileR = Math.sin(Math.pow(frac, 0.72) * Math.PI) * 0.78 * t.scale;
          const ang = i * 2.39996 + rand() * 0.4;
          const r = profileR * (0.35 + rand() * 0.65);

          dummy.position.set(t.x + Math.cos(ang) * r, groundY + h, t.z + Math.sin(ang) * r);
          dummy.rotation.set((rand() - 0.5) * 0.45, ang + Math.PI * 0.5 + (rand() - 0.5) * 0.6, (rand() - 0.5) * 0.35);
          const sc = (0.85 + (1 - frac * 0.45) * 0.6) * t.scale;
          dummy.scale.set(sc * 0.85, sc * 1.15, sc);
          dummy.updateMatrix();
          cypCards.push(dummy.matrix.clone());
          cypColors.push(new THREE.Color().setHSL(0.28 + (rand() - 0.5) * 0.04, 0.32, 0.36 + frac * 0.12 + rand() * 0.06));
        }
      } else {
        // Multi-branch ornamental deciduous tree (olive / hornbeam style)
        const trunkH = 2.0 * t.scale;
        const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.09 * t.scale, 0.18 * t.scale, trunkH, 8), barkMat);
        trunk.position.y = trunkH * 0.5;
        trunk.rotation.z = (rand() - 0.5) * 0.08;
        trunk.castShadow = true;
        grp.add(trunk);

        const branchTips: THREE.Vector3[] = [];
        for (let b = 0; b < 5; b++) {
          const bAng = (b / 5) * Math.PI * 2 + rand() * 0.45;
          const bLen = (1.3 + rand() * 0.65) * t.scale;
          const tilt = 0.45 + rand() * 0.35;
          const branch = new THREE.Mesh(new THREE.CylinderGeometry(0.03 * t.scale, 0.075 * t.scale, bLen, 6), barkMat);
          const startY = trunkH * (0.78 + rand() * 0.18);
          branch.position.set(
            Math.cos(bAng) * Math.sin(tilt) * bLen * 0.45,
            startY + Math.cos(tilt) * bLen * 0.45,
            Math.sin(bAng) * Math.sin(tilt) * bLen * 0.45
          );
          branch.rotation.set(Math.sin(bAng) * tilt, 0, -Math.cos(bAng) * tilt);
          branch.castShadow = true;
          grp.add(branch);

          branchTips.push(
            new THREE.Vector3(
              t.x + Math.cos(bAng) * Math.sin(tilt) * bLen * 0.92,
              groundY + startY + Math.cos(tilt) * bLen * 0.92,
              t.z + Math.sin(bAng) * Math.sin(tilt) * bLen * 0.92
            )
          );
        }
        // Central crown apex tip
        branchTips.push(new THREE.Vector3(t.x, groundY + (3.65 + rand() * 0.35) * t.scale, t.z));

        for (const tip of branchTips) {
          for (let c = 0; c < 11; c++) {
            const theta = rand() * Math.PI * 2;
            const phi = Math.acos(2 * rand() - 1);
            const rad = (0.35 + rand() * 0.95) * t.scale;
            dummy.position.set(
              tip.x + Math.sin(phi) * Math.cos(theta) * rad,
              tip.y + Math.cos(phi) * rad * 0.65,
              tip.z + Math.sin(phi) * Math.sin(theta) * rad
            );
            dummy.rotation.set((rand() - 0.5) * 1.1, rand() * Math.PI * 2, (rand() - 0.5) * 0.8);
            const sc = (0.95 + rand() * 0.65) * t.scale;
            dummy.scale.set(sc, sc, sc);
            dummy.updateMatrix();
            decCards.push(dummy.matrix.clone());
            decColors.push(new THREE.Color().setHSL(0.24 + (rand() - 0.5) * 0.06, 0.34 + rand() * 0.12, 0.42 + rand() * 0.14));
          }
        }
      }

      this.scene.add(grp);
    }

    const cardGeo = new THREE.PlaneGeometry(1.15, 1.15);
    const decMesh = new THREE.InstancedMesh(cardGeo, decMat, decCards.length);
    decCards.forEach((m, i) => {
      decMesh.setMatrixAt(i, m);
      decMesh.setColorAt(i, decColors[i]);
    });
    decMesh.castShadow = false;
    decMesh.receiveShadow = true;
    this.scene.add(decMesh);

    const cypMesh = new THREE.InstancedMesh(cardGeo, cypMat, cypCards.length);
    cypCards.forEach((m, i) => {
      cypMesh.setMatrixAt(i, m);
      cypMesh.setColorAt(i, cypColors[i]);
    });
    cypMesh.castShadow = false;
    cypMesh.receiveShadow = true;
    this.scene.add(cypMesh);
  }

  private loadPolyHavenShrubs() {
    const loader = new GLTFLoader();
    const shrubPlacements: { model: "shrub_03" | "shrub_04"; x: number; y: number; z: number; scale: number; rotY: number }[] = [
      { model: "shrub_03", x: -6.8, y: 0.0, z: 8.6, scale: 1.15, rotY: 0.4 },
      { model: "shrub_03", x: -3.4, y: 0.0, z: 8.8, scale: 0.98, rotY: 2.9 },
      { model: "shrub_03", x: 6.9, y: 0.0, z: 7.4, scale: 1.15, rotY: 1.2 },
      { model: "shrub_03", x: -8.2, y: 0.0, z: 1.2, scale: 1.2, rotY: 3.4 },
      // Penthouse rooftop terrace planter shrubs
      { model: "shrub_03", x: -3.9, y: 7.18, z: 5.5, scale: 0.64, rotY: 0.6 },
      { model: "shrub_03", x: 3.9, y: 7.18, z: 5.5, scale: 0.62, rotY: 2.2 }
    ];

    const byModel: Record<string, typeof shrubPlacements> = { shrub_03: [], shrub_04: [] };
    for (const p of shrubPlacements) byModel[p.model].push(p);

    for (const modelName of ["shrub_03"] as const) {
      loader.load(
        `./exterior/models/${modelName}/${modelName}.gltf`,
        (gltf) => {
          const root = gltf.scene;
          const box = new THREE.Box3().setFromObject(root);
          const size = new THREE.Vector3();
          box.getSize(size);
          const normScale = 1.25 / Math.max(size.y, 0.01);

          for (const p of byModel[modelName]) {
            const clone = root.clone(true);
            clone.scale.setScalar(normScale * p.scale);
            clone.position.set(p.x, p.y - box.min.y * normScale * p.scale, p.z);
            clone.rotation.y = p.rotY;
            clone.traverse((obj) => {
              if ((obj as THREE.Mesh).isMesh) {
                const mesh = obj as THREE.Mesh;
                mesh.castShadow = false;
                mesh.receiveShadow = true;
              }
            });
            this.scene.add(clone);
          }
          this.needsRender = true;
        },
        undefined,
        () => {
          // Silently skip if model fails to load
        }
      );
    }
  }

  private buildVillaArchitecture() {
    // Architectural PBR materials
    const stuccoMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/stucco_diff.jpg", 3.5, 1.5, true),
      normalMap: this.loadTiledTex("./exterior/tex/stucco_nor.jpg", 3.5, 1.5, false),
      roughnessMap: this.loadTiledTex("./exterior/tex/stucco_rough.jpg", 3.5, 1.5, false),
      normalScale: new THREE.Vector2(0.45, 0.45),
      color: new THREE.Color(0xf6f1e9),
      roughness: 0.9,
      metalness: 0.0
    });

    const slabMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/stone_diff.jpg", 4, 3, true),
      normalMap: this.loadTiledTex("./exterior/tex/stone_nor.jpg", 4, 3, false),
      roughnessMap: this.loadTiledTex("./exterior/tex/stone_rough.jpg", 4, 3, false),
      normalScale: new THREE.Vector2(0.35, 0.35),
      color: new THREE.Color(0xece6dc),
      roughness: 0.82
    });

    const darkMetal = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x282624),
      roughness: 0.3,
      metalness: 0.78
    });

    const bronzeTrim = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0x7c6449),
      roughness: 0.34,
      metalness: 0.72
    });

    const woodCladdingMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/wood_diff.jpg", 2.5, 2.5, true),
      normalMap: this.loadTiledTex("./exterior/tex/wood_nor.jpg", 2.5, 2.5, false),
      roughnessMap: this.loadTiledTex("./exterior/tex/wood_rough.jpg", 2.5, 2.5, false),
      normalScale: new THREE.Vector2(0.5, 0.5),
      color: new THREE.Color(0xc89564),
      roughness: 0.76
    });

    const deckWoodMat = new THREE.MeshStandardMaterial({
      map: this.loadTiledTex("./exterior/tex/wood_diff.jpg", 5, 2.2, true),
      normalMap: this.loadTiledTex("./exterior/tex/wood_nor.jpg", 5, 2.2, false),
      roughnessMap: this.loadTiledTex("./exterior/tex/wood_rough.jpg", 5, 2.2, false),
      normalScale: new THREE.Vector2(0.55, 0.55),
      color: new THREE.Color(0xb88658),
      roughness: 0.78
    });

    // Photoreal reflective architectural glazing (MeshPhysicalMaterial with HDRI env reflections!)
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0x23343f),
      metalness: 0.16,
      roughness: 0.04,
      ior: 1.52,
      reflectivity: 1.0,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 2.4,
      transparent: true,
      opacity: 0.66
    });

    const railGlassMat = new THREE.MeshPhysicalMaterial({
      color: new THREE.Color(0xd8e6ee),
      metalness: 0.08,
      roughness: 0.06,
      ior: 1.5,
      reflectivity: 0.92,
      clearcoat: 1.0,
      clearcoatRoughness: 0.04,
      envMapIntensity: 2.0,
      transparent: true,
      opacity: 0.38
    });

    // Warm recessed interior backing behind panoramic windows so glass shows depth, not flat color
    const interiorRoomMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xd9ccb8),
      emissive: new THREE.Color(0xffdfa8),
      emissiveIntensity: 0.24,
      roughness: 0.92
    });

    const curtainMat = new THREE.MeshStandardMaterial({
      color: new THREE.Color(0xf4efe6),
      roughness: 0.95,
      transparent: true,
      opacity: 0.82
    });

    const warmLedMat = new THREE.MeshBasicMaterial({ color: 0xffe6ba });

    const buildFloorUnit = (
      unitId: UnitId,
      yBase: number,
      floorH: number,
      width: number,
      depth: number,
      balconyDepth: number,
      hasPergola: boolean
    ) => {
      const group = new THREE.Group();
      group.name = `unit-${unitId}`;

      // Floor slab extending into cantilevered balcony / terrace
      const slab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.55, 0.34, depth + balconyDepth + 0.45), slabMat);
      slab.position.set(0, yBase + 0.17, balconyDepth * 0.5);
      slab.castShadow = true;
      slab.receiveShadow = true;
      group.add(slab);

      // Crisp dark bronze fascia edge trim along slab perimeter
      const fascia = new THREE.Mesh(new THREE.BoxGeometry(width + 0.59, 0.07, depth + balconyDepth + 0.49), bronzeTrim);
      fascia.position.set(0, yBase + 0.33, balconyDepth * 0.5);
      group.add(fascia);

      // Warm timber balcony / terrace deck
      const deck = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 0.05, balconyDepth - 0.12), deckWoodMat);
      deck.position.set(0, yBase + 0.365, depth / 2 + balconyDepth / 2);
      deck.receiveShadow = true;
      group.add(deck);

      // Main stucco architectural shell
      const core = new THREE.Mesh(new THREE.BoxGeometry(width, floorH, depth), stuccoMat);
      core.position.set(0, yBase + 0.34 + floorH / 2, 0);
      core.castShadow = true;
      core.receiveShadow = true;
      group.add(core);

      // Recessed warm interior room cavity behind front glazing
      const glassW = width * 0.72;
      const glassH = floorH - 0.36;
      const frontInterior = new THREE.Mesh(new THREE.BoxGeometry(glassW - 0.08, glassH - 0.06, 0.35), interiorRoomMat);
      frontInterior.position.set(-width * 0.06, yBase + 0.34 + floorH / 2, depth / 2 - 0.12);
      group.add(frontInterior);

      // Subtle sheer curtains framing the left & right edges inside the glazing
      for (const side of [-1, 1]) {
        const curtain = new THREE.Mesh(new THREE.BoxGeometry(0.65, glassH - 0.08, 0.08), curtainMat);
        curtain.position.set(-width * 0.06 + side * (glassW / 2 - 0.38), yBase + 0.34 + floorH / 2, depth / 2 + 0.02);
        group.add(curtain);
      }

      // Front panoramic reflective glazing
      const frontGlass = new THREE.Mesh(new THREE.BoxGeometry(glassW, glassH, 0.06), glassMat);
      frontGlass.position.set(-width * 0.06, yBase + 0.34 + floorH / 2, depth / 2 + 0.055);
      group.add(frontGlass);

      // Slim dark anodized window frame + mullions
      const topFrame = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.16, 0.08, 0.16), darkMetal);
      topFrame.position.set(-width * 0.06, yBase + 0.34 + floorH - 0.15, depth / 2 + 0.04);
      group.add(topFrame);
      const botFrame = new THREE.Mesh(new THREE.BoxGeometry(glassW + 0.16, 0.08, 0.16), darkMetal);
      botFrame.position.set(-width * 0.06, yBase + 0.42, depth / 2 + 0.04);
      group.add(botFrame);

      for (let i = 0; i <= 4; i++) {
        const mx = -width * 0.06 - glassW / 2 + (glassW * i) / 4;
        const mullion = new THREE.Mesh(new THREE.BoxGeometry(0.065, glassH + 0.04, 0.15), darkMetal);
        mullion.position.set(mx, yBase + 0.34 + floorH / 2, depth / 2 + 0.05);
        mullion.castShadow = true;
        group.add(mullion);
      }

      // Side panoramic reflective windows with interior depth & mullions
      for (const side of [-1, 1]) {
        const sideW = depth * 0.56;
        const sideInt = new THREE.Mesh(new THREE.BoxGeometry(0.28, glassH - 0.16, sideW - 0.08), interiorRoomMat);
        sideInt.position.set(side * (width / 2 - 0.08), yBase + 0.34 + floorH / 2, 0.3);
        group.add(sideInt);

        const sGlass = new THREE.Mesh(new THREE.BoxGeometry(0.06, glassH - 0.12, sideW), glassMat);
        sGlass.position.set(side * (width / 2 + 0.055), yBase + 0.34 + floorH / 2, 0.3);
        group.add(sGlass);

        for (let j = 0; j <= 2; j++) {
          const mz = 0.3 - sideW / 2 + (sideW * j) / 2;
          const sm = new THREE.Mesh(new THREE.BoxGeometry(0.14, glassH - 0.06, 0.06), darkMetal);
          sm.position.set(side * (width / 2 + 0.04), yBase + 0.34 + floorH / 2, mz);
          group.add(sm);
        }
      }

      // Architectural vertical cedar wood cladding louvre feature panel on right facade
      const slatCount = 7;
      for (let s = 0; s < slatCount; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.13, floorH - 0.06, 0.16), woodCladdingMat);
        slat.position.set(width * 0.34 + s * 0.21, yBase + 0.34 + floorH / 2, depth / 2 + 0.07);
        slat.castShadow = true;
        slat.receiveShadow = true;
        group.add(slat);
      }

      // Warm architectural soffit downlight dots above terrace
      for (let l = -2; l <= 2; l++) {
        const led = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, 0.02, 10), warmLedMat);
        led.position.set(l * (width * 0.18), yBase + 0.34 + floorH - 0.02, depth / 2 + 0.65);
        group.add(led);
      }

      // Glass balustrade & brushed anthracite handrail on upper balconies
      if (yBase > 1.0) {
        const railZ = depth / 2 + balconyDepth - 0.1;
        const bGlass = new THREE.Mesh(new THREE.BoxGeometry(width - 0.12, 1.04, 0.04), railGlassMat);
        bGlass.position.set(0, yBase + 0.38 + 0.52, railZ);
        group.add(bGlass);

        const bRail = new THREE.Mesh(new THREE.BoxGeometry(width - 0.08, 0.05, 0.065), darkMetal);
        bRail.position.set(0, yBase + 0.38 + 1.06, railZ);
        group.add(bRail);

        // Side return balustrades
        for (const side of [-1, 1]) {
          const sRailG = new THREE.Mesh(new THREE.BoxGeometry(0.04, 1.04, balconyDepth - 0.14), railGlassMat);
          sRailG.position.set(side * (width / 2 - 0.08), yBase + 0.38 + 0.52, depth / 2 + balconyDepth / 2);
          group.add(sRailG);
        }
      }

      // Architectural steel & cedar pergola (EG garden terrace & Penthouse rooftop)
      if (hasPergola) {
        const pz = depth / 2 + balconyDepth - 0.18;
        for (const px of [-width * 0.45, width * 0.45]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.15, floorH, 0.15), darkMetal);
          post.position.set(px, yBase + 0.34 + floorH / 2, pz);
          post.castShadow = true;
          group.add(post);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(width * 0.94, 0.15, 0.18), darkMetal);
        beam.position.set(0, yBase + 0.34 + floorH - 0.08, pz);
        beam.castShadow = true;
        group.add(beam);

        for (let i = 0; i < 9; i++) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(width * 0.9, 0.075, 0.095), woodCladdingMat);
          slat.position.set(0, yBase + 0.34 + floorH, depth / 2 + 0.28 + i * ((balconyDepth - 0.48) / 8));
          slat.castShadow = true;
          group.add(slat);
        }
      }

      // Interactive hover highlight volume + crisp champagne-gold wireframe outline
      const hlGeo = new THREE.BoxGeometry(width + 0.65, floorH + 0.36, depth + balconyDepth + 0.65);
      const hlMat = new THREE.MeshBasicMaterial({
        color: 0xc8a165,
        transparent: true,
        opacity: 0.0,
        depthWrite: false
      });
      const highlightMesh = new THREE.Mesh(hlGeo, hlMat);
      highlightMesh.position.set(0, yBase + 0.2 + (floorH + 0.3) / 2, balconyDepth * 0.45);
      highlightMesh.userData.unitId = unitId;
      group.add(highlightMesh);

      const edges = new THREE.EdgesGeometry(hlGeo);
      const outlineMat = new THREE.LineBasicMaterial({
        color: 0xe0bd82,
        transparent: true,
        opacity: 0.0
      });
      const outlineMesh = new THREE.LineSegments(edges, outlineMat);
      outlineMesh.position.copy(highlightMesh.position);
      group.add(outlineMesh);

      const hitMeshes: THREE.Object3D[] = [];
      group.traverse((obj) => {
        if ((obj as THREE.Mesh).isMesh && obj !== outlineMesh) {
          obj.userData.unitId = unitId;
          hitMeshes.push(obj);
        }
      });

      this.unitGroups.push({ unitId, hitMeshes, highlightMesh, outlineMesh });
      this.scene.add(group);
    };

    // WE 01 — Erdgeschoss Gartenresidenz
    buildFloorUnit("we1", 0.14, 3.05, 11.6, 8.4, 2.6, true);

    // WE 02 — 1. OG Bel Étage
    buildFloorUnit("we2", 3.52, 3.05, 11.6, 8.4, 2.25, false);

    // WE 03 — Penthouse Weinberg-Suite (recessed Staffelgeschoss with wrap-around rooftop deck)
    buildFloorUnit("we3", 6.9, 3.3, 9.2, 6.8, 3.25, true);

    // Penthouse rooftop planters (modern concrete boxes holding Poly Haven shrubs)
    const planterMat = new THREE.MeshStandardMaterial({ color: 0x5c5a56, roughness: 0.85 });
    for (const px of [-3.9, 3.9]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(0.95, 0.55, 0.95), planterMat);
      box.position.set(px, 7.52, 5.5);
      box.castShadow = true;
      box.receiveShadow = true;
      this.scene.add(box);
    }

    // Cantilevered flat roof cap with bronze coping trim
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(10.1, 0.36, 7.9), slabMat);
    roofCap.position.set(0, 10.72, 0.12);
    roofCap.castShadow = true;
    roofCap.receiveShadow = true;
    this.scene.add(roofCap);

    const roofTrim = new THREE.Mesh(new THREE.BoxGeometry(10.16, 0.08, 7.96), bronzeTrim);
    roofTrim.position.set(0, 10.9, 0.12);
    this.scene.add(roofTrim);
  }

  private bindEvents() {
    const dom = this.renderer.domElement;
    const interruptIntro = () => {
      this.introActive = false;
    };

    dom.addEventListener("pointerdown", (e) => {
      interruptIntro();
      this.pointerDownPos = { x: e.clientX, y: e.clientY };
    });
    dom.addEventListener("wheel", interruptIntro, { passive: true });
    dom.addEventListener("touchstart", interruptIntro, { passive: true });

    dom.addEventListener("pointermove", (e) => {
      if (!this.active) return;
      const now = performance.now();
      if (now - this.lastRayTs < 32) return;
      this.lastRayTs = now;
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      this.raycaster.setFromCamera(this.pointer, this.camera);
      const allHits = this.unitGroups.flatMap((u) => u.hitMeshes);
      const intersects = this.raycaster.intersectObjects(allHits, false);
      const found = intersects.length > 0 ? (intersects[0].object.userData.unitId as UnitId) : null;

      if (found !== this.hoveredUnit) {
        this.hoveredUnit = found;
        this.updateHighlights();
        dom.style.cursor = found ? "pointer" : "grab";
      }
      this.callbacks.onHoverUnit(found, e.clientX, e.clientY);
    });

    dom.addEventListener("pointerleave", () => {
      this.hoveredUnit = null;
      this.updateHighlights();
      this.callbacks.onHoverUnit(null, 0, 0);
    });

    dom.addEventListener("pointerup", (e) => {
      if (!this.active || !this.pointerDownPos) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      this.pointerDownPos = null;
      if (dist < 6 && this.hoveredUnit) {
        this.callbacks.onSelectUnit(this.hoveredUnit);
      }
    });
  }

  private updateHighlights() {
    for (const u of this.unitGroups) {
      const isHover = u.unitId === this.hoveredUnit;
      (u.highlightMesh.material as THREE.MeshBasicMaterial).opacity = isHover ? 0.14 : 0.0;
      (u.outlineMesh.material as THREE.LineBasicMaterial).opacity = isHover ? 0.92 : 0.0;
    }
    this.needsRender = true;
  }

  public highlightUnit(unitId: UnitId | null) {
    this.hoveredUnit = unitId;
    this.updateHighlights();
  }

  public getUnitScreenCenter(unitId: UnitId): { x: number; y: number } | null {
    const grp = this.unitGroups.find((u) => u.unitId === unitId);
    if (!grp) return null;
    const worldPos = new THREE.Vector3();
    grp.highlightMesh.getWorldPosition(worldPos);
    worldPos.project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + (worldPos.x * 0.5 + 0.5) * rect.width,
      y: rect.top + (-worldPos.y * 0.5 + 0.5) * rect.height
    };
  }

  public flyIntoUnit(areaId: TourAreaId, onComplete: () => void) {
    this.introActive = false;
    const targetY = areaId === "we3" ? 8.5 : areaId === "we2" ? 5.1 : 1.75;
    const endTarget = new THREE.Vector3(areaId === "common" ? 3.5 : 0, targetY, 1.0);
    const endPos = new THREE.Vector3(areaId === "common" ? 6.5 : 0.8, targetY + 0.35, 8.8);
    this.flyAnim = {
      startPos: this.camera.position.clone(),
      endPos,
      startTarget: this.controls.target.clone(),
      endTarget,
      startTs: performance.now(),
      dur: 340,
      done: onComplete
    };
    this.needsRender = true;
  }

  public resetCamera() {
    this.introActive = false;
    this.camera.position.copy(this.defaultCamPos);
    this.controls.target.copy(this.defaultTarget);
    this.controls.update();
    this.needsRender = true;
  }

  public setActive(active: boolean) {
    this.active = active;
    this.renderer.domElement.style.display = active ? "block" : "none";
    if (!active) {
      this.hoveredUnit = null;
      this.updateHighlights();
      this.callbacks.onHoverUnit(null, 0, 0);
    } else {
      this.handleResize();
    }
  }

  private handleResize() {
    const w = this.container.clientWidth || 1200;
    const h = this.container.clientHeight || 680;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.needsRender = true;
  }

  private animate = (ts = 0) => {
    this.rafId = requestAnimationFrame(this.animate);
    if (!this.active) return;

    if (this.flyAnim) {
      const t = Math.min(1, (ts - this.flyAnim.startTs) / this.flyAnim.dur);
      const ease = 1 - Math.pow(1 - t, 3);
      this.camera.position.lerpVectors(this.flyAnim.startPos, this.flyAnim.endPos, ease);
      this.controls.target.lerpVectors(this.flyAnim.startTarget, this.flyAnim.endTarget, ease);
      this.camera.lookAt(this.controls.target);
      this.renderer.render(this.scene, this.camera);
      if (t >= 1) {
        const cb = this.flyAnim.done;
        this.flyAnim = null;
        cb();
      }
      return;
    }

    if (this.introActive) {
      // Gentle intro orbit capped at ~30fps so laptops & software WebGL stay silky & responsive
      if (ts - this.lastFrameTs < 32) return;
      this.lastFrameTs = ts;
      this.introAngle += 0.0032;
      const r = 24.8;
      this.camera.position.set(Math.sin(this.introAngle) * r, 9.6, Math.cos(this.introAngle) * r);
      this.camera.lookAt(this.defaultTarget);
      this.needsRender = true;
    } else {
      this.controls.update();
    }

    if (this.needsRender) {
      this.needsRender = false;
      this.renderer.render(this.scene, this.camera);
    }
  };

  public dispose() {
    cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.envRenderTarget?.dispose();
    this.pmremGenerator.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
