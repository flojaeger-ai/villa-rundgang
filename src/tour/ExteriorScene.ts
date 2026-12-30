import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { UnitId, UNITS } from "../data/property";

export interface ExteriorCallbacks {
  onHoverUnit: (unitId: UnitId | null, screenX: number, screenY: number) => void;
  onSelectUnit: (unitId: UnitId) => void;
}

interface UnitGroupRef {
  unitId: UnitId;
  hitMeshes: THREE.Object3D[];
  highlightMesh: THREE.Mesh;
  outlineMesh: THREE.LineSegments;
}

/**
 * Interactive real-time 3D daylight architectural model of Villa Weinberg (Three.js).
 * - Mouse drag to orbit, scroll to zoom, touch supported
 * - Interruptible live intro camera glide
 * - Hover highlights each of the 3 Eigentumswohnungen (WE 01, WE 02, WE 03)
 * - Click enters the selected unit's 360° panorama tour
 */
export class ExteriorScene {
  private container: HTMLElement;
  private callbacks: ExteriorCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2(-99, -99);
  private unitGroups: UnitGroupRef[] = [];
  private hoveredUnit: UnitId | null = null;
  private rafId: number | null = null;
  private active = true;
  private introActive = true;
  private introAngle = 0.58;
  private pointerDownPos = { x: 0, y: 0 };
  private resizeObserver: ResizeObserver;
  private clock = new THREE.Clock();

  constructor(container: HTMLElement, callbacks: ExteriorCallbacks) {
    this.container = container;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    this.scene.fog = new THREE.FogExp2(0xdde8f2, 0.0085);

    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 260);
    this.camera = new THREE.PerspectiveCamera(40, w / h, 0.2, 260);
    this.camera.position.set(17.5, 9.2, 18.5);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "exterior-canvas";
    this.renderer.domElement.setAttribute("data-testid", "exterior-canvas");
    container.appendChild(this.renderer.domElement);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.06;
    this.controls.target.set(0, 4.2, 0);
    this.controls.minDistance = 11.5;
    this.controls.maxDistance = 42;
    this.controls.maxPolarAngle = Math.PI * 0.475;
    this.controls.minPolarAngle = 0.18;
    this.controls.enablePan = false;

    this.buildSkyAndLighting();
    this.buildLandscape();
    this.buildVillaArchitecture();
    this.bindEvents();

    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private buildSkyAndLighting() {
    // Gradient daylight sky dome
    const skyGeo = new THREE.SphereGeometry(140, 32, 20);
    const skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        topColor: { value: new THREE.Color(0x5b95d6) },
        horizonColor: { value: new THREE.Color(0xe6eff7) },
        bottomColor: { value: new THREE.Color(0xc8d8c2) }
      },
      vertexShader: `
        varying vec3 vWorldPosition;
        void main() {
          vec4 wp = modelMatrix * vec4(position, 1.0);
          vWorldPosition = wp.xyz;
          gl_Position = projectionMatrix * viewMatrix * wp;
        }
      `,
      fragmentShader: `
        uniform vec3 topColor;
        uniform vec3 horizonColor;
        uniform vec3 bottomColor;
        varying vec3 vWorldPosition;
        void main() {
          float h = normalize(vWorldPosition).y;
          vec3 col = h >= 0.0
            ? mix(horizonColor, topColor, pow(max(h, 0.0), 0.55))
            : mix(horizonColor, bottomColor, min(-h * 3.0, 1.0));
          gl_FragColor = vec4(col, 1.0);
        }
      `
    });
    this.scene.add(new THREE.Mesh(skyGeo, skyMat));

    // Warm afternoon sun + sky hemisphere fill
    const hemi = new THREE.HemisphereLight(0xd8ecff, 0x6f7b5e, 0.95);
    this.scene.add(hemi);

    const sun = new THREE.DirectionalLight(0xfff4de, 2.35);
    sun.position.set(22, 32, 19);
    sun.castShadow = true;
    sun.shadow.mapSize.set(2048, 2048);
    sun.shadow.camera.near = 4;
    sun.shadow.camera.far = 90;
    const d = 24;
    sun.shadow.camera.left = -d;
    sun.shadow.camera.right = d;
    sun.shadow.camera.top = d;
    sun.shadow.camera.bottom = -d;
    sun.shadow.bias = -0.0005;
    this.scene.add(sun);

    const rim = new THREE.DirectionalLight(0xc2dcff, 0.55);
    rim.position.set(-20, 14, -18);
    this.scene.add(rim);
  }

  private buildLandscape() {
    // Lush plot lawn
    const groundMat = new THREE.MeshStandardMaterial({ color: 0x6b8452, roughness: 0.92 });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(110, 64), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    this.scene.add(ground);

    // Gently rolling Pfalz vineyard hills around the plot
    const hillMat = new THREE.MeshStandardMaterial({ color: 0x5c7744, roughness: 0.95 });
    const hillConfigs: [number, number, number, number, number, number][] = [
      [-34, -2.5, -36, 36, 9, 24],
      [28, -2.0, -44, 42, 11, 26],
      [-4, -2.2, -58, 56, 14, 30],
      [-48, -2.0, 12, 28, 7, 26],
      [48, -2.0, 16, 30, 8, 26]
    ];
    for (const [x, y, z, sx, sy, sz] of hillConfigs) {
      const hill = new THREE.Mesh(new THREE.SphereGeometry(1, 24, 16), hillMat);
      hill.scale.set(sx, sy, sz);
      hill.position.set(x, y, z);
      hill.receiveShadow = true;
      this.scene.add(hill);
    }

    // Subtle vineyard rows behind & beside the villa
    const vineMat = new THREE.MeshStandardMaterial({ color: 0x456332, roughness: 0.9 });
    for (let i = 0; i < 7; i++) {
      const row = new THREE.Mesh(new THREE.BoxGeometry(28, 0.75, 0.45), vineMat);
      row.position.set(-4 + i * 0.4, 0.35, -14.5 - i * 2.1);
      row.castShadow = true;
      row.receiveShadow = true;
      this.scene.add(row);
    }

    // Architectural sandstone driveway & garden pathway
    const stoneMat = new THREE.MeshStandardMaterial({ color: 0xd5cfc4, roughness: 0.85 });
    const patio = new THREE.Mesh(new THREE.BoxGeometry(14.8, 0.14, 12.4), stoneMat);
    patio.position.set(0, 0.07, 1.2);
    patio.receiveShadow = true;
    this.scene.add(patio);

    const path = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.1, 10.5), stoneMat);
    path.position.set(4.5, 0.05, 11.8);
    path.receiveShadow = true;
    this.scene.add(path);

    // Landscaped cypress & ornamental trees around plot
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x5c4632, roughness: 0.9 });
    const foliageMat = new THREE.MeshStandardMaterial({ color: 0x3b592c, roughness: 0.85 });
    const foliageLight = new THREE.MeshStandardMaterial({ color: 0x4e6e39, roughness: 0.85 });

    const trees: [number, number, number, boolean][] = [
      [-10.2, 6.2, 1.15, true],
      [-11.8, 2.5, 1.0, false],
      [-9.5, -6.5, 1.3, true],
      [10.4, 5.8, 1.1, false],
      [11.6, -4.5, 1.25, true],
      [8.5, -8.5, 1.05, false],
      [-4.8, 9.6, 0.85, false]
    ];
    for (const [tx, tz, sc, cypress] of trees) {
      const grp = new THREE.Group();
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.12 * sc, 0.18 * sc, 1.6 * sc, 10), trunkMat);
      trunk.position.y = 0.8 * sc;
      trunk.castShadow = true;
      grp.add(trunk);

      if (cypress) {
        const crown = new THREE.Mesh(new THREE.ConeGeometry(0.95 * sc, 4.4 * sc, 12), foliageMat);
        crown.position.y = 3.2 * sc;
        crown.castShadow = true;
        grp.add(crown);
      } else {
        const c1 = new THREE.Mesh(new THREE.DodecahedronGeometry(1.35 * sc, 1), foliageLight);
        c1.position.set(0, 2.5 * sc, 0);
        c1.scale.set(1.1, 0.9, 1.1);
        c1.castShadow = true;
        grp.add(c1);
        const c2 = new THREE.Mesh(new THREE.DodecahedronGeometry(0.95 * sc, 1), foliageMat);
        c2.position.set(0.65 * sc, 2.1 * sc, 0.35 * sc);
        c2.castShadow = true;
        grp.add(c2);
      }
      grp.position.set(tx, 0, tz);
      this.scene.add(grp);
    }

    // Low limestone garden boundary wall
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xe2ddd4, roughness: 0.82 });
    const hedgeMat = new THREE.MeshStandardMaterial({ color: 0x3b582c, roughness: 0.9 });
    const frontWall = new THREE.Mesh(new THREE.BoxGeometry(11.5, 0.85, 0.35), wallMat);
    frontWall.position.set(-3.5, 0.42, 11.2);
    frontWall.castShadow = true;
    frontWall.receiveShadow = true;
    this.scene.add(frontWall);

    const hedge = new THREE.Mesh(new THREE.BoxGeometry(11.0, 1.1, 0.7), hedgeMat);
    hedge.position.set(-3.5, 0.55, 10.5);
    hedge.castShadow = true;
    this.scene.add(hedge);
  }

  private buildVillaArchitecture() {
    const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf4f0e8, roughness: 0.78 });
    const slabMat = new THREE.MeshStandardMaterial({ color: 0xe9e4da, roughness: 0.65 });
    const woodSlatMat = new THREE.MeshStandardMaterial({ color: 0x8f623d, roughness: 0.62 });
    const deckMat = new THREE.MeshStandardMaterial({ color: 0x9b724c, roughness: 0.72 });
    const darkMetal = new THREE.MeshStandardMaterial({ color: 0x222528, roughness: 0.38, metalness: 0.75 });
    const glassMat = new THREE.MeshPhysicalMaterial({
      color: 0x88b4cc,
      roughness: 0.08,
      metalness: 0.15,
      transmission: 0.35,
      transparent: true,
      opacity: 0.78,
      reflectivity: 0.9
    });
    const balustradeMat = new THREE.MeshPhysicalMaterial({
      color: 0xc8e4f0,
      roughness: 0.06,
      transparent: true,
      opacity: 0.36
    });
    const warmInteriorMat = new THREE.MeshStandardMaterial({
      color: 0xf2e4cc,
      emissive: 0xffe4b8,
      emissiveIntensity: 0.22,
      roughness: 0.9
    });

    // Helper to build one architectural floor volume + interactive hover highlight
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
      group.userData.unitId = unitId;

      // Floor slab
      const slab = new THREE.Mesh(new THREE.BoxGeometry(width + 0.5, 0.32, depth + balconyDepth + 0.5), slabMat);
      slab.position.set(0, yBase + 0.16, balconyDepth * 0.45);
      slab.castShadow = true;
      slab.receiveShadow = true;
      group.add(slab);

      // Wood terrace/balcony deck
      const deck = new THREE.Mesh(new THREE.BoxGeometry(width + 0.1, 0.08, balconyDepth + 0.3), deckMat);
      deck.position.set(0, yBase + 0.35, depth / 2 + balconyDepth * 0.45);
      deck.receiveShadow = true;
      group.add(deck);

      // Main architectural plaster core (recessed slightly for window depth)
      const core = new THREE.Mesh(new THREE.BoxGeometry(width, floorH, depth), plasterMat);
      core.position.set(0, yBase + 0.32 + floorH / 2, 0);
      core.castShadow = true;
      core.receiveShadow = true;
      group.add(core);

      // Warm lit interior backing visible behind panoramic front & side glass
      const interiorBack = new THREE.Mesh(new THREE.BoxGeometry(width - 1.3, floorH - 0.5, 0.15), warmInteriorMat);
      interiorBack.position.set(0, yBase + 0.32 + floorH / 2, depth / 2 - 0.18);
      group.add(interiorBack);

      // Panoramic front glazing + anthracite mullions
      const winW = width - 1.2;
      const winH = floorH - 0.42;
      const winGlass = new THREE.Mesh(new THREE.BoxGeometry(winW, winH, 0.08), glassMat);
      winGlass.position.set(0, yBase + 0.32 + floorH / 2, depth / 2 + 0.03);
      group.add(winGlass);

      // Top/bottom window frame + 3 vertical mullions
      const frameTop = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.1, 0.14), darkMetal);
      frameTop.position.set(0, yBase + 0.32 + floorH - 0.2, depth / 2 + 0.05);
      group.add(frameTop);
      const frameBot = new THREE.Mesh(new THREE.BoxGeometry(winW + 0.1, 0.1, 0.14), darkMetal);
      frameBot.position.set(0, yBase + 0.38, depth / 2 + 0.05);
      group.add(frameBot);
      for (let m = -2; m <= 2; m++) {
        const mul = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH, 0.14), darkMetal);
        mul.position.set((m * winW) / 4, yBase + 0.32 + floorH / 2, depth / 2 + 0.05);
        group.add(mul);
      }

      // Side panoramic windows (left & right)
      for (const side of [-1, 1]) {
        const sGlass = new THREE.Mesh(new THREE.BoxGeometry(0.08, winH * 0.9, depth * 0.56), glassMat);
        sGlass.position.set(side * (width / 2 + 0.03), yBase + 0.32 + floorH / 2, 0.3);
        group.add(sGlass);
        const sFrame = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.09, depth * 0.58), darkMetal);
        sFrame.position.set(side * (width / 2 + 0.04), yBase + 0.32 + floorH - 0.28, 0.3);
        group.add(sFrame);
      }

      // Warm cedar vertical timber slat architectural accent on right facade corner
      for (let s = 0; s < 6; s++) {
        const slat = new THREE.Mesh(new THREE.BoxGeometry(0.1, floorH, 0.12), woodSlatMat);
        slat.position.set(width / 2 - 0.15 - s * 0.18, yBase + 0.32 + floorH / 2, depth / 2 + 0.12);
        slat.castShadow = true;
        group.add(slat);
      }

      // Glass balustrade along balcony/terrace edge
      if (balconyDepth > 0.5) {
        const bz = depth / 2 + balconyDepth + 0.08;
        const bGlass = new THREE.Mesh(new THREE.BoxGeometry(width + 0.2, 1.05, 0.05), balustradeMat);
        bGlass.position.set(0, yBase + 0.88, bz);
        group.add(bGlass);
        const bRail = new THREE.Mesh(new THREE.BoxGeometry(width + 0.24, 0.06, 0.08), darkMetal);
        bRail.position.set(0, yBase + 1.42, bz);
        group.add(bRail);
      }

      // Pergola (EG garden terrace & Penthouse rooftop)
      if (hasPergola) {
        const pz = depth / 2 + balconyDepth - 0.2;
        for (const px of [-width * 0.44, width * 0.44]) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.16, floorH, 0.16), darkMetal);
          post.position.set(px, yBase + 0.32 + floorH / 2, pz);
          post.castShadow = true;
          group.add(post);
        }
        const beam = new THREE.Mesh(new THREE.BoxGeometry(width * 0.92, 0.16, 0.18), darkMetal);
        beam.position.set(0, yBase + 0.32 + floorH - 0.08, pz);
        beam.castShadow = true;
        group.add(beam);
        for (let i = 0; i < 8; i++) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(width * 0.88, 0.08, 0.1), woodSlatMat);
          slat.position.set(0, yBase + 0.32 + floorH, depth / 2 + 0.3 + i * ((balconyDepth - 0.5) / 7));
          slat.castShadow = true;
          group.add(slat);
        }
      }

      // Interactive hover highlight volume + crisp champagne-gold wireframe outline
      const hlGeo = new THREE.BoxGeometry(width + 0.65, floorH + 0.34, depth + balconyDepth + 0.65);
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
        color: 0xd8b173,
        transparent: true,
        opacity: 0.0
      });
      const outlineMesh = new THREE.LineSegments(edges, outlineMat);
      outlineMesh.position.copy(highlightMesh.position);
      group.add(outlineMesh);

      // Tag all child meshes for raycasting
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

    // WE 01 — Erdgeschoss Gartenresidenz (y: 0.12 .. 3.44)
    buildFloorUnit("we1", 0.12, 3.05, 11.6, 8.4, 2.6, true);

    // WE 02 — 1. OG Bel Étage (y: 3.48 .. 6.80)
    buildFloorUnit("we2", 3.48, 3.05, 11.6, 8.4, 2.2, false);

    // WE 03 — Penthouse Weinberg-Suite (recessed Staffelgeschoss with wide wrap-around rooftop deck!)
    buildFloorUnit("we3", 6.84, 3.30, 9.2, 6.8, 3.2, true);

    // Flat roof overhang cap above Penthouse
    const roofCap = new THREE.Mesh(new THREE.BoxGeometry(10.0, 0.34, 7.8), slabMat);
    roofCap.position.set(0, 10.62, 0.1);
    roofCap.castShadow = true;
    roofCap.receiveShadow = true;
    this.scene.add(roofCap);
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
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      this.updateHover(e.clientX - rect.left, e.clientY - rect.top);
    });

    dom.addEventListener("pointerleave", () => {
      this.setHoveredUnit(null, 0, 0);
    });

    dom.addEventListener("pointerup", (e) => {
      if (!this.active) return;
      const dist = Math.hypot(e.clientX - this.pointerDownPos.x, e.clientY - this.pointerDownPos.y);
      if (dist > 6) return; // was an orbit drag, not a click
      const rect = dom.getBoundingClientRect();
      this.pointer.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      this.pointer.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      const hit = this.raycastUnit();
      if (hit) {
        this.callbacks.onSelectUnit(hit);
      }
    });
  }

  private raycastUnit(): UnitId | null {
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const allHitMeshes = this.unitGroups.flatMap((g) => g.hitMeshes);
    const hits = this.raycaster.intersectObjects(allHitMeshes, false);
    if (hits.length > 0) {
      const uid = hits[0].object.userData.unitId as UnitId | undefined;
      return uid || null;
    }
    return null;
  }

  private updateHover(sx: number, sy: number) {
    const uid = this.raycastUnit();
    this.setHoveredUnit(uid, sx, sy);
  }

  public highlightUnit(unitId: UnitId | null) {
    this.setHoveredUnit(unitId, 0, 0, false);
  }

  private setHoveredUnit(unitId: UnitId | null, sx: number, sy: number, notify = true) {
    this.hoveredUnit = unitId;
    this.renderer.domElement.style.cursor = unitId ? "pointer" : "grab";
    if (notify) {
      this.callbacks.onHoverUnit(unitId, sx, sy);
    }
  }

  public resetCamera() {
    this.introActive = false;
    this.camera.position.set(17.5, 9.2, 18.5);
    this.controls.target.set(0, 4.2, 0);
    this.controls.update();
  }

  public setActive(active: boolean) {
    this.active = active;
    this.renderer.domElement.style.display = active ? "block" : "none";
    if (active) {
      this.handleResize();
    } else {
      this.setHoveredUnit(null, 0, 0);
    }
  }

  public handleResize() {
    const w = Math.max(this.container.clientWidth, 320);
    const h = Math.max(this.container.clientHeight, 260);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private animate = () => {
    this.rafId = requestAnimationFrame(this.animate);
    if (!this.active) return;

    const dt = Math.min(this.clock.getDelta(), 0.05);

    if (this.introActive) {
      this.introAngle += dt * 0.14;
      const radius = 24.5;
      this.camera.position.x = Math.sin(this.introAngle) * radius;
      this.camera.position.z = Math.cos(this.introAngle) * radius;
      this.camera.position.y = 8.8 + Math.sin(this.introAngle * 0.7) * 0.6;
      this.camera.lookAt(0, 4.2, 0);
    } else {
      this.controls.update();
    }

    // Smoothly animate unit hover highlights
    for (const g of this.unitGroups) {
      const isTarget = this.hoveredUnit === g.unitId;
      const hlMat = g.highlightMesh.material as THREE.MeshBasicMaterial;
      const olMat = g.outlineMesh.material as THREE.LineBasicMaterial;
      const targetHl = isTarget ? 0.22 : 0.0;
      const targetOl = isTarget ? 0.92 : 0.0;
      hlMat.opacity += (targetHl - hlMat.opacity) * 0.18;
      olMat.opacity += (targetOl - olMat.opacity) * 0.18;
    }

    this.renderer.render(this.scene, this.camera);
  };

  /** Expose unit screen projections for deterministic automated testing / accessibility */
  public getUnitScreenCenter(unitId: UnitId): { x: number; y: number } | null {
    const idx = UNITS.findIndex((u) => u.id === unitId);
    if (idx < 0) return null;
    const yCenter = idx === 0 ? 1.8 : idx === 1 ? 5.1 : 8.6;
    const v = new THREE.Vector3(0, yCenter, 3.0);
    v.project(this.camera);
    const rect = this.renderer.domElement.getBoundingClientRect();
    return {
      x: rect.left + ((v.x + 1) * 0.5) * rect.width,
      y: rect.top + ((-v.y + 1) * 0.5) * rect.height
    };
  }

  public dispose() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.controls.dispose();
    this.renderer.dispose();
  }
}
