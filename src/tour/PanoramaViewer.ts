import * as THREE from "three";
import { Hotspot, RoomStandpoint } from "../data/property";

export interface PanoramaCallbacks {
  onSelectHotspot: (targetRoomId: string) => void;
  onLoadStart?: () => void;
  onLoadComplete?: () => void;
}

interface HotspotElement {
  hotspot: Hotspot;
  el: HTMLButtonElement;
  dir: THREE.Vector3;
}

/**
 * Interactive 360° Equirectangular Panorama Viewer (Three.js inverted sphere).
 * - Smooth mouse & touch drag look-around with inertia damping
 * - Scroll wheel & pinch FOV zoom (42°..88°)
 * - 3D-projected clickable room-transition hotspots
 * - Texture caching & adjacent room preloading
 */
export class PanoramaViewer {
  private container: HTMLElement;
  private hotspotLayer: HTMLElement;
  private callbacks: PanoramaCallbacks;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private sphereMat: THREE.MeshBasicMaterial;
  private loader = new THREE.TextureLoader();
  private textureCache = new Map<string, THREE.Texture>();

  private active = false;
  private rafId: number | null = null;
  private resizeObserver: ResizeObserver;

  private yaw = 0;       // degrees
  private pitch = 0;     // degrees
  private targetYaw = 0;
  private targetPitch = 0;
  private fov = 72;
  private targetFov = 72;

  private isDragging = false;
  private lastX = 0;
  private lastY = 0;
  private pinchStartDist = 0;
  private pinchStartFov = 72;

  private hotspotEls: HotspotElement[] = [];

  constructor(container: HTMLElement, hotspotLayer: HTMLElement, callbacks: PanoramaCallbacks) {
    this.container = container;
    this.hotspotLayer = hotspotLayer;
    this.callbacks = callbacks;

    this.scene = new THREE.Scene();
    const w = Math.max(container.clientWidth, 320);
    const h = Math.max(container.clientHeight, 260);
    this.camera = new THREE.PerspectiveCamera(this.fov, w / h, 0.1, 200);
    this.camera.position.set(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "high-performance" });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.domElement.className = "pano-canvas";
    this.renderer.domElement.setAttribute("data-testid", "pano-canvas");
    this.renderer.domElement.style.display = "none";
    container.appendChild(this.renderer.domElement);

    const geo = new THREE.SphereGeometry(50, 64, 48);
    geo.scale(-1, 1, 1); // invert normals to view from inside
    this.sphereMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const sphere = new THREE.Mesh(geo, this.sphereMat);
    this.scene.add(sphere);

    this.bindEvents();
    this.resizeObserver = new ResizeObserver(() => this.handleResize());
    this.resizeObserver.observe(container);

    this.animate();
  }

  private bindEvents() {
    const dom = this.renderer.domElement;

    dom.addEventListener("pointerdown", (e) => {
      if (!this.active) return;
      this.isDragging = true;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      dom.setPointerCapture(e.pointerId);
      dom.style.cursor = "grabbing";
    });

    dom.addEventListener("pointermove", (e) => {
      if (!this.active || !this.isDragging) return;
      const dx = e.clientX - this.lastX;
      const dy = e.clientY - this.lastY;
      this.lastX = e.clientX;
      this.lastY = e.clientY;
      const sensitivity = (this.fov / 72) * 0.22;
      this.targetYaw -= dx * sensitivity;
      this.targetPitch = Math.max(-72, Math.min(72, this.targetPitch + dy * sensitivity));
    });

    const endDrag = (e: PointerEvent) => {
      if (!this.isDragging) return;
      this.isDragging = false;
      try {
        dom.releasePointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      dom.style.cursor = "grab";
    };
    dom.addEventListener("pointerup", endDrag);
    dom.addEventListener("pointercancel", endDrag);

    dom.addEventListener(
      "wheel",
      (e) => {
        if (!this.active) return;
        e.preventDefault();
        this.targetFov = Math.max(42, Math.min(88, this.targetFov + e.deltaY * 0.045));
      },
      { passive: false }
    );

    // Touch pinch-to-zoom
    dom.addEventListener(
      "touchstart",
      (e) => {
        if (e.touches.length === 2) {
          this.pinchStartDist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          this.pinchStartFov = this.targetFov;
        }
      },
      { passive: true }
    );
    dom.addEventListener(
      "touchmove",
      (e) => {
        if (e.touches.length === 2 && this.pinchStartDist > 0) {
          const dist = Math.hypot(
            e.touches[0].clientX - e.touches[1].clientX,
            e.touches[0].clientY - e.touches[1].clientY
          );
          const ratio = this.pinchStartDist / Math.max(dist, 20);
          this.targetFov = Math.max(42, Math.min(88, this.pinchStartFov * ratio));
        }
      },
      { passive: true }
    );
  }

  public loadRoom(room: RoomStandpoint, preloadUrls: string[] = []) {
    this.targetYaw = room.initialYaw;
    this.targetPitch = room.initialPitch;
    this.yaw = room.initialYaw;
    this.pitch = room.initialPitch;
    this.targetFov = 72;

    this.buildHotspots(room.hotspots);

    const cached = this.textureCache.get(room.panoramaUrl);
    if (cached) {
      this.sphereMat.map = cached;
      this.sphereMat.needsUpdate = true;
      this.callbacks.onLoadComplete?.();
    } else {
      this.callbacks.onLoadStart?.();
      this.loader.load(
        room.panoramaUrl,
        (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          this.textureCache.set(room.panoramaUrl, tex);
          this.sphereMat.map = tex;
          this.sphereMat.needsUpdate = true;
          this.callbacks.onLoadComplete?.();
        },
        undefined,
        () => {
          this.callbacks.onLoadComplete?.();
        }
      );
    }

    // Background preload adjacent standpoints
    for (const url of preloadUrls) {
      if (!this.textureCache.has(url)) {
        this.loader.load(url, (tex) => {
          tex.colorSpace = THREE.SRGBColorSpace;
          tex.minFilter = THREE.LinearFilter;
          tex.generateMipmaps = false;
          this.textureCache.set(url, tex);
        });
      }
    }
  }

  private buildHotspots(hotspots: Hotspot[]) {
    this.hotspotLayer.innerHTML = "";
    this.hotspotEls = [];

    for (const hs of hotspots) {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "pano-hotspot";
      btn.setAttribute("data-testid", `hotspot-${hs.targetRoomId}`);
      btn.setAttribute("data-target-room", hs.targetRoomId);
      btn.innerHTML = `
        <span class="pano-hotspot-ring"></span>
        <span class="pano-hotspot-dot"></span>
        <span class="pano-hotspot-label">${hs.label}</span>
      `;
      btn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.callbacks.onSelectHotspot(hs.targetRoomId);
      });
      this.hotspotLayer.appendChild(btn);

      // Convert yaw/pitch degrees to 3D direction vector on unit sphere
      const phi = THREE.MathUtils.degToRad(90 - hs.pitch);
      const theta = THREE.MathUtils.degToRad(hs.yaw);
      const dir = new THREE.Vector3(
        Math.sin(phi) * Math.sin(theta),
        Math.cos(phi),
        -Math.sin(phi) * Math.cos(theta)
      );
      this.hotspotEls.push({ hotspot: hs, el: btn, dir });
    }
  }

  public setActive(active: boolean) {
    this.active = active;
    this.renderer.domElement.style.display = active ? "block" : "none";
    this.hotspotLayer.style.display = active ? "block" : "none";
    if (active) {
      this.renderer.domElement.style.cursor = "grab";
      this.handleResize();
    }
  }

  public zoomBy(delta: number) {
    this.targetFov = Math.max(42, Math.min(88, this.targetFov + delta));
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

    this.yaw += (this.targetYaw - this.yaw) * 0.14;
    this.pitch += (this.targetPitch - this.pitch) * 0.14;
    this.fov += (this.targetFov - this.fov) * 0.14;
    if (Math.abs(this.camera.fov - this.fov) > 0.05) {
      this.camera.fov = this.fov;
      this.camera.updateProjectionMatrix();
    }

    const phi = THREE.MathUtils.degToRad(90 - this.pitch);
    const theta = THREE.MathUtils.degToRad(this.yaw);
    const lookTarget = new THREE.Vector3(
      Math.sin(phi) * Math.sin(theta),
      Math.cos(phi),
      -Math.sin(phi) * Math.cos(theta)
    );
    this.camera.lookAt(lookTarget);

    this.renderer.render(this.scene, this.camera);
    this.updateHotspotPositions();
  };

  private updateHotspotPositions() {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const camDir = new THREE.Vector3();
    this.camera.getWorldDirection(camDir);

    for (const item of this.hotspotEls) {
      const dot = camDir.dot(item.dir);
      if (dot <= 0.15) {
        item.el.style.opacity = "0";
        item.el.style.pointerEvents = "none";
        continue;
      }
      const p = item.dir.clone().multiplyScalar(10).project(this.camera);
      const sx = (p.x * 0.5 + 0.5) * w;
      const sy = (-p.y * 0.5 + 0.5) * h;
      const topPad = w < 640 ? 96 : 74;
      const botPad = w < 640 ? 190 : 145;
      const visible = sx > 36 && sx < w - 36 && sy > topPad && sy < h - botPad;
      item.el.style.transform = `translate3d(${sx}px, ${sy}px, 0) translate(-50%, -50%)`;
      item.el.style.opacity = visible ? "1" : "0";
      item.el.style.pointerEvents = visible ? "auto" : "none";
    }
  }

  public dispose() {
    if (this.rafId !== null) cancelAnimationFrame(this.rafId);
    this.resizeObserver.disconnect();
    this.textureCache.forEach((t) => t.dispose());
    this.renderer.dispose();
  }
}
