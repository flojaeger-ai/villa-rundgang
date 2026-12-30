import { TourAreaSpec } from "../data/property";

export function renderFloorPlanSvg(
  area: TourAreaSpec,
  activeRoomId: string | null,
  compact = false
): string {
  const roomRects = area.planRooms
    .map((r) => {
      const isActive = activeRoomId === r.roomId;
      const fill = isActive
        ? "rgba(168, 136, 92, 0.28)"
        : r.isOutdoor
          ? "rgba(106, 119, 104, 0.14)"
          : "rgba(250, 248, 245, 0.92)";
      const stroke = isActive ? "#A8885C" : "rgba(23, 26, 25, 0.34)";
      const sw = isActive ? 2.4 : 1.3;
      const cx = r.x + r.w / 2;
      const cy = r.y + r.h / 2;
      return `
        <g class="fp-room ${isActive ? "is-active" : ""}" data-room-id="${r.roomId}" data-unit-id="${area.id}" role="button" tabindex="0" aria-label="${r.label} (${r.area}) — 360°-Ansicht öffnen">
          <rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" rx="3" fill="${fill}" stroke="${stroke}" stroke-width="${sw}" />
          ${r.isOutdoor ? `<line x1="${r.x + 8}" y1="${r.y + r.h - 4}" x2="${r.x + r.w - 8}" y2="${r.y + r.h - 4}" stroke="#A8885C" stroke-width="2" stroke-dasharray="6 4" />` : ""}
          <text x="${cx}" y="${cy - (compact ? 2 : 5)}" text-anchor="middle" font-size="${compact ? 11 : 12.5}" font-weight="600" fill="#171A19" pointer-events="none">${r.label}</text>
          <text x="${cx}" y="${cy + (compact ? 11 : 12)}" text-anchor="middle" font-size="${compact ? 9.5 : 10.5}" fill="#5A605D" pointer-events="none">${r.area}</text>
        </g>
      `;
    })
    .join("");

  const pins = area.rooms
    .map((rm) => {
      const isActive = activeRoomId === rm.id;
      return `
        <g class="fp-pin ${isActive ? "is-active" : ""}" data-room-id="${rm.id}" data-unit-id="${area.id}" style="cursor:pointer">
          ${isActive ? `<circle cx="${rm.mapX}" cy="${rm.mapY}" r="12" fill="rgba(168,136,92,0.32)" class="fp-pulse" />` : ""}
          <circle cx="${rm.mapX}" cy="${rm.mapY}" r="${isActive ? 6.5 : 4.8}" fill="${isActive ? "#A8885C" : "#171A19"}" stroke="#FAF8F5" stroke-width="2" />
        </g>
      `;
    })
    .join("");

  return `
    <svg viewBox="0 0 400 264" class="floorplan-svg ${compact ? "is-compact" : ""}" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="Grundriss ${area.code} ${area.name}">
      <rect x="2" y="2" width="396" height="260" rx="8" fill="${compact ? "rgba(250,248,245,0.96)" : "#F4F0E9"}" stroke="rgba(23,26,25,0.12)" stroke-width="1.2" />
      <g transform="translate(362, 232)" opacity="0.65">
        <circle cx="0" cy="0" r="14" fill="none" stroke="#171A19" stroke-width="1" />
        <text x="0" y="-4" text-anchor="middle" font-size="8" font-weight="700" fill="#A8885C">S</text>
        <line x1="0" y1="9" x2="0" y2="-1" stroke="#A8885C" stroke-width="1.5" />
      </g>
      ${roomRects}
      ${pins}
    </svg>
  `;
}
