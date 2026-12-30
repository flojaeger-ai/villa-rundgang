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
import { renderFloorPlanSvg } from "./components/FloorPlanSvg";

class VillaWeinbergApp {
  private stageEl = document.getElementById("tour-stage")!;
  private viewportEl = document.getElementById("tour-viewport")!;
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

  private exterior: ExteriorScene;
  private panorama: PanoramaViewer;

  private mode: "exterior" | "interior" = "exterior";
  private activeUnitId: TourAreaId = "we1";
  private activeRoomId: string = "we1_living";
  private selectedFloorplanTab: UnitId = "we1";
  private lightboxRoomTarget: { unitId: UnitId; roomId: string } | null = null;

  constructor() {
    this.exterior = new ExteriorScene(this.viewportEl, {
      onHoverUnit: (unitId, sx, sy) => this.handleExteriorHover(unitId, sx, sy),
      onSelectUnit: (unitId) => this.enterUnit(unitId)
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

    // Expose deterministic test hook for Playwright hover/projection verification
    (window as unknown as Record<string, unknown>).__villaApp = {
      getUnitScreenCenter: (uid: UnitId) => this.exterior.getUnitScreenCenter(uid),
      getState: () => ({ mode: this.mode, unitId: this.activeUnitId, roomId: this.activeRoomId })
    };

    this.renderUnitsSection();
    this.renderFloorplanSection();
    this.renderGallerySection();
    this.bindUIEvents();
  }

  private handleExteriorHover(unitId: UnitId | null, sx: number, sy: number) {
    if (!unitId || this.mode !== "exterior") {
      this.tooltipEl.hidden = true;
      return;
    }
    const u = getUnitById(unitId);
    this.tooltipEl.innerHTML = `
      <div class="tt-code">${u.code} · ${u.status}</div>
      <div class="tt-name">${u.name}</div>
      <div class="tt-facts">
        <span>${u.livingArea}</span>
        <span>${u.roomsCount}</span>
        <strong>${u.price}</strong>
      </div>
      <div class="tt-cta">Klicken für 360°-Rundgang →</div>
    `;
    const maxX = Math.max(40, this.stageEl.clientWidth - 260);
    const clampedX = Math.min(Math.max(sx, 20), maxX);
    const clampedY = Math.min(Math.max(sy, 70), this.stageEl.clientHeight - 70);
    this.tooltipEl.style.left = `${clampedX}px`;
    this.tooltipEl.style.top = `${clampedY}px`;
    this.tooltipEl.hidden = false;
  }

  public enterUnit(unitId: TourAreaId, specificRoomId?: string, scrollToStage = false) {
    const unit = getTourAreaById(unitId);
    const roomId = specificRoomId || unit.defaultRoomId;

    this.mode = "interior";
    this.activeUnitId = unitId;
    this.stageEl.dataset.mode = "interior";
    this.tooltipEl.hidden = true;
    this.hudExteriorEl.hidden = true;
    this.hudInteriorEl.hidden = false;

    this.exterior.setActive(false);
    this.panorama.setActive(true);

    this.goToRoom(roomId);

    if (scrollToStage) {
      this.stageEl.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }

  public goToRoom(roomId: string) {
    const room = getRoomById(roomId);
    if (!room) return;

    this.activeUnitId = room.unitId;
    this.activeRoomId = room.id;
    const unit = getTourAreaById(room.unitId);

    this.hudUnitCodeEl.textContent = `${unit.code} · ${unit.name} · ${unit.price}`;
    this.hudRoomNameEl.textContent = `${room.name} (${room.area})`;
    this.hudRoomDescEl.textContent = room.description;

    // Update unit switcher pills
    document.querySelectorAll<HTMLButtonElement>("[data-switch-unit]").forEach((btn) => {
      btn.classList.toggle("is-active", btn.dataset.switchUnit === unit.id);
    });

    // Render room list buttons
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

    // Render interactive mini floor plan
    this.minimapEl.innerHTML = renderFloorPlanSvg(unit, room.id, true);
    this.bindFloorPlanClicks(this.minimapEl, false);

    // Load 360° panorama & preload sibling rooms
    const preloadUrls = unit.rooms.filter((r) => r.id !== room.id).map((r) => r.panoramaUrl);
    this.panorama.loadRoom(room, preloadUrls);
  }

  public backToExterior() {
    this.mode = "exterior";
    this.stageEl.dataset.mode = "exterior";
    this.hudInteriorEl.hidden = true;
    this.hudExteriorEl.hidden = false;
    this.loaderEl.hidden = true;

    this.panorama.setActive(false);
    this.exterior.setActive(true);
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
            ${u.code} in 360° betreten →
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
                  <span>360° öffnen →</span>
                </button>
              </li>
            `
          )
          .join("")}
      </ul>
      <button type="button" class="btn-primary btn-full" id="fp-enter-unit-btn">
        Gesamte ${unit.code} in 360° erkunden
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
            <span class="gallery-360-tag">360° Tour</span>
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

  private bindUIEvents() {
    // Exterior quick-enter pills + hover preview highlight on 3D building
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

    document.getElementById("btn-zoom-in")?.addEventListener("click", () => this.panorama.zoomBy(-9));
    document.getElementById("btn-zoom-out")?.addEventListener("click", () => this.panorama.zoomBy(9));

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
