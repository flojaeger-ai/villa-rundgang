import "./style.css";
import {
  GALLERY_ITEMS,
  getRoomById,
  getTourAreaById,
  getUnitById,
  TourAreaId,
  UnitId,
  UNITS
} from "./data/property";
import { ExteriorScene } from "./tour/ExteriorScene";
import { PanoramaViewer } from "./tour/PanoramaViewer";
import { InteriorWalkScene } from "./tour/InteriorWalkScene";
import { renderFloorPlanSvg } from "./components/FloorPlanSvg";

class VillaWeinbergApp {
  private stageEl = document.getElementById("tour-stage")!;
  private viewportEl = document.getElementById("tour-viewport")!;
  private walkPortalLayerEl = document.getElementById("walk-portal-layer")!;
  private hotspotLayerEl = document.getElementById("pano-hotspot-layer")!;
  private loaderEl = document.getElementById("tour-loader")!;
  private tooltipEl = document.getElementById("exterior-tooltip")!;
  private hudExteriorEl = document.getElementById("hud-exterior")!;
  private hudInteriorEl = document.getElementById("hud-interior")!;
  private hudUnitCodeEl = document.getElementById("hud-unit-code")!;
  private hudRoomNameEl = document.getElementById("hud-room-name")!;
  private hudRoomDescEl = document.getElementById("hud-room-desc")!;
  private roomListEl = document.getElementById("tour-room-list")!;
  private minimapEl = document.getElementById("tour-minimap")!;
  private walkHintEl = document.getElementById("walk-controls-hint")!;
  private joystickEl = document.getElementById("walk-joystick")!;
  private joystickKnobEl = document.getElementById("walk-joystick-knob")!;

  private exterior: ExteriorScene;
  private walkScene: InteriorWalkScene;
  private panorama: PanoramaViewer;

  private mode: "exterior" | "interior" = "exterior";
  private interiorView: "walk" | "pano" = "walk";
  private activeUnitId: TourAreaId = "we1";
  private activeRoomId: string = "we1_living";
  private selectedFloorplanTab: UnitId = "we1";
  private lightboxRoomTarget: { unitId: UnitId; roomId: string } | null = null;

  constructor() {
    this.exterior = new ExteriorScene(this.viewportEl, {
      onHoverUnit: (unitId, sx, sy) => this.handleExteriorHover(unitId, sx, sy),
      onSelectUnit: (unitId) => this.enterUnit(unitId)
    });

    this.walkScene = new InteriorWalkScene(this.viewportEl, this.walkPortalLayerEl, {
      onRoomZoneChange: (roomId) => this.updateRoomHudOnly(roomId),
      onSelectPortal: (areaId, roomId) => this.enterUnit(areaId, roomId, false),
      onLoadStart: () => {
        this.loaderEl.hidden = false;
      },
      onLoadComplete: () => {
        this.loaderEl.hidden = true;
      }
    });

    this.panorama = new PanoramaViewer(this.viewportEl, this.hotspotLayerEl, {
      onSelectHotspot: (roomId) => this.goToRoom(roomId),
      onLoadStart: () => {
        this.loaderEl.hidden = false;
      },
      onLoadComplete: () => {
        this.loaderEl.hidden = true;
      }
    });

    // Expose deterministic test hooks for Playwright verification
    (window as unknown as Record<string, unknown>).__villaApp = {
      getUnitScreenCenter: (uid: UnitId) => this.exterior.getUnitScreenCenter(uid),
      getPlayerPose: () => this.walkScene.getPlayerPose(),
      stepMove: (fwd: number, strafe = 0) => this.walkScene.stepMove(fwd, strafe),
      setInteriorView: (v: "walk" | "pano") => this.setInteriorView(v),
      getState: () => ({
        mode: this.mode,
        interiorView: this.interiorView,
        unitId: this.activeUnitId,
        roomId: this.activeRoomId
      })
    };

    this.renderUnitsSection();
    this.renderFloorplanSection();
    this.renderGallerySection();
    this.bindUIEvents();
    this.bindJoystick();
  }

  private handleExteriorHover(unitId: UnitId | null, sx: number, sy: number) {
    if (!unitId || this.mode !== "exterior") {
      this.tooltipEl.hidden = true;
      return;
    }
    const unit = getUnitById(unitId);
    const rect = this.stageEl.getBoundingClientRect();
    const x = Math.min(Math.max(sx - rect.left + 16, 14), rect.width - 250);
    const y = Math.min(Math.max(sy - rect.top - 18, 14), rect.height - 110);
    this.tooltipEl.innerHTML = `
      <span class="tt-code">${unit.code} · ${unit.status}</span>
      <strong>${unit.name}</strong>
      <small>${unit.livingArea} · ${unit.roomsCount} · ${unit.price}</small>
      <em>Klicken für freien 3D-Rundgang →</em>
    `;
    this.tooltipEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
    this.tooltipEl.hidden = false;
  }

  public enterUnit(unitId: TourAreaId, specificRoomId?: string, scrollToStage = false) {
    const unit = getTourAreaById(unitId);
    const roomId = specificRoomId || unit.defaultRoomId;

    const finishEnter = () => {
      const wasExterior = this.mode === "exterior";
      this.mode = "interior";
      this.stageEl.dataset.mode = "interior";
      this.tooltipEl.hidden = true;
      this.hudExteriorEl.hidden = true;
      this.hudInteriorEl.hidden = false;

      this.exterior.setActive(false);
      this.syncInteriorViewVisibility();
      this.goToRoom(roomId, wasExterior);

      if (scrollToStage) {
        this.stageEl.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    };

    if (this.mode === "exterior" && !scrollToStage) {
      this.tooltipEl.hidden = true;
      this.exterior.flyIntoUnit(unitId, finishEnter);
    } else {
      finishEnter();
    }
  }

  public setInteriorView(view: "walk" | "pano") {
    this.interiorView = view;
    document.querySelectorAll<HTMLButtonElement>("[data-interior-view]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.interiorView === view);
    });
    if (this.mode === "interior") {
      this.syncInteriorViewVisibility();
      this.goToRoom(this.activeRoomId, false);
    }
  }

  private syncInteriorViewVisibility() {
    const isWalk = this.interiorView === "walk";
    this.walkScene.setActive(isWalk);
    this.panorama.setActive(!isWalk);
    this.walkHintEl.style.display = isWalk ? "flex" : "none";
    this.joystickEl.classList.toggle("is-visible", isWalk);
  }

  private updateRoomHudOnly(roomId: string) {
    const room = getRoomById(roomId);
    if (!room) return;

    this.activeUnitId = room.unitId;
    this.activeRoomId = room.id;
    const unit = getTourAreaById(room.unitId);

    this.hudUnitCodeEl.textContent = `${unit.code} · ${unit.name} · ${unit.price}`;
    this.hudRoomNameEl.textContent = `${room.name} (${room.area})`;
    this.hudRoomDescEl.textContent = room.description;

    document.querySelectorAll<HTMLButtonElement>("[data-switch-unit]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.switchUnit === unit.id);
    });

    this.roomListEl.innerHTML = unit.rooms
      .map(
        (r) => `
          <button type="button" class="room-btn ${r.id === room.id ? "is-active" : ""}" data-tour-room="${r.id}" data-testid="room-btn-${r.id}">
            ${r.shortName}
          </button>
        `
      )
      .join("");

    this.roomListEl.querySelectorAll<HTMLButtonElement>("[data-tour-room]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (btn.dataset.tourRoom) this.goToRoom(btn.dataset.tourRoom);
      });
    });

    this.minimapEl.innerHTML = renderFloorPlanSvg(unit, room.id, true);
    this.bindFloorPlanClicks(this.minimapEl, false);
  }

  public goToRoom(roomId: string, withFlyIn = false) {
    const room = getRoomById(roomId);
    if (!room) return;

    const prevArea = this.activeUnitId;
    this.updateRoomHudOnly(roomId);
    const unit = getTourAreaById(room.unitId);

    if (this.interiorView === "walk") {
      if (prevArea === room.unitId && !withFlyIn && this.walkScene.getPlayerPose().areaId === room.unitId) {
        this.walkScene.glideToRoom(room.id);
      } else {
        void this.walkScene.showAreaRoom(room.unitId, room.id, withFlyIn);
      }
    } else {
      const preloadUrls = unit.rooms.filter((r) => r.id !== room.id).map((r) => r.panoramaUrl);
      this.panorama.loadRoom(room, preloadUrls);
    }
  }

  public backToExterior() {
    this.mode = "exterior";
    this.stageEl.dataset.mode = "exterior";
    this.hudInteriorEl.hidden = true;
    this.hudExteriorEl.hidden = false;
    this.loaderEl.hidden = true;

    this.walkScene.setActive(false);
    this.panorama.setActive(false);
    this.exterior.setActive(true);
    this.exterior.resetCamera();
  }

  private renderUnitsSection() {
    const grid = document.getElementById("units-grid")!;
    grid.innerHTML = UNITS.map(
      (u) => `
        <article class="unit-card" data-testid="unit-card-${u.id}">
          <div>
            <div class="unit-card-top">
              <span class="unit-code">${u.code}</span>
              <span class="status-badge ${u.status === "Verfügbar" ? "status-available" : "status-reserved"}">${u.status}</span>
            </div>
            <h3>${u.name}</h3>
            <p class="unit-floor">${u.floorLabel}</p>
            <div class="unit-price">${u.price}</div>
            <div class="unit-specs">
              <div><small>Wohnfläche</small><strong>${u.livingArea}</strong></div>
              <div><small>Zimmer</small><strong>${u.roomsCount}</strong></div>
              <div><small>Außenfläche</small><strong>${u.outdoorArea}</strong></div>
              <div><small>Raumhöhe</small><strong>${u.ceilingHeight}</strong></div>
            </div>
            <ul class="unit-highlights">
              ${u.highlights.map((h) => `<li>${h}</li>`).join("")}
            </ul>
          </div>
          <button type="button" class="btn-primary btn-full" data-card-enter="${u.id}">
            ${u.code} frei in 3D begehen →
          </button>
        </article>
      `
    ).join("");

    grid.querySelectorAll<HTMLButtonElement>("[data-card-enter]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.enterUnit(btn.dataset.cardEnter as UnitId, undefined, true);
      });
    });
  }

  private renderFloorplanSection() {
    const tabsEl = document.getElementById("floorplan-tabs")!;
    tabsEl.innerHTML = UNITS.map(
      (u) => `
        <button type="button" class="fp-tab ${u.id === this.selectedFloorplanTab ? "is-active" : ""}" data-fp-tab="${u.id}" role="tab" aria-selected="${u.id === this.selectedFloorplanTab}">
          ${u.code} · ${u.name} (${u.livingArea})
        </button>
      `
    ).join("");

    tabsEl.querySelectorAll<HTMLButtonElement>("[data-fp-tab]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.selectedFloorplanTab = btn.dataset.fpTab as UnitId;
        this.renderFloorplanSection();
      });
    });

    const unit = getUnitById(this.selectedFloorplanTab);
    const svgWrap = document.getElementById("floorplan-svg-wrap")!;
    svgWrap.innerHTML = renderFloorPlanSvg(unit, null, false);
    this.bindFloorPlanClicks(svgWrap, true);

    const sidebar = document.getElementById("floorplan-sidebar")!;
    sidebar.innerHTML = `
      <span class="unit-code">${unit.code} · ${unit.floorLabel}</span>
      <h3 style="font-size:1.85rem;margin-top:0.25rem">${unit.name}</h3>
      <p style="color:var(--ink-muted);font-size:0.9rem;margin:0.5rem 0 0">${unit.description}</p>
      <ul class="fp-room-list">
        ${unit.rooms
          .map(
            (r) => `
              <li>
                <button type="button" class="fp-room-jump" data-jump-unit="${unit.id}" data-jump-room="${r.id}" data-testid="fp-jump-${r.id}">
                  <strong>${r.name} (${r.area})</strong>
                  <span>In 3D begehen →</span>
                </button>
              </li>
            `
          )
          .join("")}
      </ul>
      <button type="button" class="btn-primary btn-full" id="fp-enter-unit-btn">
        Gesamte ${unit.code} frei in 3D erkunden
      </button>
    `;

    sidebar.querySelectorAll<HTMLButtonElement>("[data-jump-room]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.enterUnit(btn.dataset.jumpUnit as UnitId, btn.dataset.jumpRoom, true);
      });
    });
    document.getElementById("fp-enter-unit-btn")?.addEventListener("click", () => {
      this.enterUnit(unit.id, unit.defaultRoomId, true);
    });
  }

  private bindFloorPlanClicks(root: HTMLElement, scrollToStage: boolean) {
    root.querySelectorAll<SVGGElement>("[data-room-id]").forEach((el) => {
      const trigger = () => {
        const uid = el.dataset.unitId as TourAreaId;
        const rid = el.dataset.roomId!;
        if (this.mode === "interior" && !scrollToStage) {
          this.goToRoom(rid);
        } else {
          this.enterUnit(uid, rid, scrollToStage);
        }
      };
      el.addEventListener("click", trigger);
      el.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          trigger();
        }
      });
    });
  }

  private renderGallerySection() {
    const grid = document.getElementById("gallery-grid")!;
    grid.innerHTML = GALLERY_ITEMS.map(
      (item) => `
        <article class="gallery-card" data-gallery-id="${item.id}">
          <img src="${item.imageUrl}" alt="${item.title}" loading="lazy" />
          <div class="gallery-card-body">
            <div>
              <strong>${item.title}</strong>
              <small>${item.subtitle}</small>
            </div>
            <span class="gallery-360-tag">3D-Rundgang</span>
          </div>
        </article>
      `
    ).join("");

    grid.querySelectorAll<HTMLElement>("[data-gallery-id]").forEach((card) => {
      card.addEventListener("click", () => {
        const item = GALLERY_ITEMS.find((g) => g.id === card.dataset.galleryId);
        if (!item) return;
        const lb = document.getElementById("lightbox")!;
        (document.getElementById("lightbox-img") as HTMLImageElement).src = item.imageUrl;
        (document.getElementById("lightbox-img") as HTMLImageElement).alt = item.title;
        document.getElementById("lightbox-title")!.textContent = item.title;
        document.getElementById("lightbox-sub")!.textContent = item.subtitle;
        this.lightboxRoomTarget = { unitId: item.unitId, roomId: item.roomId };
        lb.hidden = false;
      });
    });
  }

  private bindJoystick() {
    let activeId: number | null = null;
    const maxR = 26;

    const updateStick = (clientX: number, clientY: number) => {
      const rect = this.joystickEl.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      let dx = clientX - cx;
      let dy = clientY - cy;
      const dist = Math.hypot(dx, dy);
      if (dist > maxR) {
        dx = (dx / dist) * maxR;
        dy = (dy / dist) * maxR;
      }
      this.joystickKnobEl.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
      this.walkScene.setJoystick(dx / maxR, -dy / maxR);
    };

    const resetStick = () => {
      activeId = null;
      this.joystickKnobEl.style.transform = "translate3d(0, 0, 0)";
      this.walkScene.setJoystick(0, 0);
    };

    this.joystickEl.addEventListener("pointerdown", (e) => {
      e.stopPropagation();
      activeId = e.pointerId;
      this.joystickEl.setPointerCapture(e.pointerId);
      updateStick(e.clientX, e.clientY);
    });
    this.joystickEl.addEventListener("pointermove", (e) => {
      if (e.pointerId !== activeId) return;
      e.stopPropagation();
      updateStick(e.clientX, e.clientY);
    });
    this.joystickEl.addEventListener("pointerup", (e) => {
      if (e.pointerId === activeId) resetStick();
    });
    this.joystickEl.addEventListener("pointercancel", resetStick);
  }

  private bindUIEvents() {
    document.querySelectorAll<HTMLButtonElement>("[data-enter-unit]").forEach((btn) => {
      const uid = btn.dataset.enterUnit as TourAreaId;
      if (uid !== "common") btn.addEventListener("mouseenter", () => this.exterior.highlightUnit(uid));
      btn.addEventListener("mouseleave", () => this.exterior.highlightUnit(null));
      btn.addEventListener("click", () => this.enterUnit(uid));
    });

    document.getElementById("btn-reset-camera")?.addEventListener("click", () => {
      this.exterior.resetCamera();
    });

    document.getElementById("btn-back-exterior")?.addEventListener("click", () => {
      this.backToExterior();
    });

    document.querySelectorAll<HTMLButtonElement>("[data-switch-unit]").forEach((btn) => {
      btn.addEventListener("click", () => {
        this.enterUnit(btn.dataset.switchUnit as TourAreaId);
      });
    });

    document.querySelectorAll<HTMLButtonElement>("[data-interior-view]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const v = btn.dataset.interiorView as "walk" | "pano";
        this.setInteriorView(v);
      });
    });

    document.getElementById("btn-pointer-lock")?.addEventListener("click", () => {
      this.walkScene.requestPointerLock();
    });

    document.getElementById("btn-zoom-in")?.addEventListener("click", () => {
      if (this.interiorView === "walk") this.walkScene.adjustFov(-6);
      else this.panorama.zoomBy(-9);
    });
    document.getElementById("btn-zoom-out")?.addEventListener("click", () => {
      if (this.interiorView === "walk") this.walkScene.adjustFov(6);
      else this.panorama.zoomBy(9);
    });

    // Lightbox controls
    const closeLb = () => {
      document.getElementById("lightbox")!.hidden = true;
    };
    document.getElementById("lightbox-close")?.addEventListener("click", closeLb);
    document.getElementById("lightbox")?.addEventListener("click", (e) => {
      if (e.target === e.currentTarget) closeLb();
    });
    document.getElementById("lightbox-open-tour")?.addEventListener("click", () => {
      closeLb();
      if (this.lightboxRoomTarget) {
        this.enterUnit(this.lightboxRoomTarget.unitId, this.lightboxRoomTarget.roomId, true);
      }
    });

    // Mobile menu
    const menuBtn = document.getElementById("mobile-menu-btn")!;
    const mobileNav = document.getElementById("mobile-nav")!;
    menuBtn.addEventListener("click", () => {
      const open = mobileNav.hidden;
      mobileNav.hidden = !open;
      menuBtn.setAttribute("aria-expanded", String(open));
    });
    mobileNav.querySelectorAll("a").forEach((a) => {
      a.addEventListener("click", () => {
        mobileNav.hidden = true;
        menuBtn.setAttribute("aria-expanded", "false");
      });
    });

    // Contact form (front-end demo only, no backend/storage)
    const form = document.getElementById("contact-form") as HTMLFormElement;
    const errEl = document.getElementById("form-error")!;
    const successEl = document.getElementById("form-success")!;
    const detailEl = document.getElementById("form-success-detail")!;

    form.addEventListener("submit", (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const name = String(fd.get("name") || "").trim();
      const email = String(fd.get("email") || "").trim();
      const unit = String(fd.get("unit") || "");

      if (!name || !email || !email.includes("@")) {
        errEl.textContent = "Bitte geben Sie Ihren Namen und eine gültige E-Mail-Adresse an.";
        errEl.hidden = false;
        return;
      }

      errEl.hidden = true;
      form.hidden = true;
      detailEl.textContent = `Vielen Dank, ${name}. Ihre unverbindliche Anfrage zu „${unit}“ wurde im Demo-Modus entgegengenommen.`;
      successEl.hidden = false;
    });

    document.getElementById("btn-reset-form")?.addEventListener("click", () => {
      form.reset();
      successEl.hidden = true;
      form.hidden = false;
    });
  }
}

new VillaWeinbergApp();
