export interface Hotspot {
  targetRoomId: string;
  label: string;
  /** Horizontal angle in degrees (-180..180, 0 = front window) */
  yaw: number;
  /** Vertical angle in degrees (-45..45) */
  pitch: number;
}

export type UnitId = "we1" | "we2" | "we3";
export type TourAreaId = "common" | UnitId;

export interface RoomStandpoint {
  id: string;
  unitId: TourAreaId;
  name: string;
  shortName: string;
  area: string;
  description: string;
  panoramaUrl: string;
  initialYaw: number;
  initialPitch: number;
  mapX: number;
  mapY: number;
  hotspots: Hotspot[];
}

export interface FloorPlanRoomRect {
  roomId: string;
  label: string;
  area: string;
  x: number;
  y: number;
  w: number;
  h: number;
  isOutdoor?: boolean;
}

export interface TourAreaSpec {
  id: TourAreaId;
  code: string;
  name: string;
  price: string;
  defaultRoomId: string;
  rooms: RoomStandpoint[];
  planRooms: FloorPlanRoomRect[];
}

export interface UnitSpec extends TourAreaSpec {
  id: UnitId;
  floorLabel: string;
  tagline: string;
  priceNumeric: number;
  livingArea: string;
  outdoorArea: string;
  roomsCount: string;
  ceilingHeight: string;
  status: "Verfügbar" | "Reserviert";
  orientation: string;
  floorIndex: number;
  highlights: string[];
  description: string;
}

export interface GalleryItem {
  id: string;
  title: string;
  subtitle: string;
  unitId: UnitId;
  roomId: string;
  imageUrl: string;
}

export const APP_VERSION = "v1.0.0";

export const PROPERTY_META = {
  name: "Villa Weinberg",
  subtitle: "Zeitgenössische Stadtvilla mit drei Eigentumswohnungen",
  location: "Deidesheim · Deutsche Weinstraße (Pfalz)",
  brokerName: "Pfalzwerk Immobilien GmbH (Demo)",
  brokerAddress: "Weinstraße 48 (fiktiv), 67146 Deidesheim",
  brokerPhone: "+49 (0) 6326 0000-00 (Demo)",
  brokerEmail: "demo@pfalzwerk-immobilien.example",
  completion: "Bezugsfertig Q4 2026",
  energyStandard: "KfW 40 QNG · Erdwärme & Photovoltaik",
  demoDisclaimer:
    "Demo-Projekt — Objekt, Anbieter, Grundrisse und Preise sind frei erfunden. Keine reale Immobilie und kein Verkaufsangebot."
};

export const COMMON_AREA: TourAreaSpec = {
  id: "common",
  code: "Treppenhaus",
  name: "Foyer & Etagen-Rundgang",
  price: "Gemeinschaftsflächen",
  defaultRoomId: "foyer_eg",
  rooms: [
    {
      id: "foyer_eg",
      unitId: "common",
      name: "Eingangsbereich & Foyer (EG)",
      shortName: "Foyer (EG)",
      area: "28 m²",
      description:
        "Repräsentatives Entree mit Briefkastenanlage, Aufzug, Sichtbeton- & Eichenholz-Akzenten sowie direktem Zugang zu WE 01 und Treppe ins 1. OG.",
      panoramaUrl: "./panoramas/foyer_eg.jpg",
      initialYaw: 0,
      initialPitch: -2,
      mapX: 200,
      mapY: 215,
      hotspots: [
        { targetRoomId: "stairs_og1", label: "Treppe hoch ins 1. OG", yaw: -38, pitch: 8 },
        { targetRoomId: "we1_living", label: "Wohnungstür WE 01 (Gartenresidenz)", yaw: 92, pitch: -4 }
      ]
    },
    {
      id: "stairs_og1",
      unitId: "common",
      name: "Treppenhaus · 1. Obergeschoss",
      shortName: "Podest 1. OG",
      area: "22 m²",
      description:
        "Lichtdurchflutetes Treppenhaus mit Eichenstufen, Ganzglasgeländer, Aufzugshalt und Eingangstür zur Bel Étage (WE 02).",
      panoramaUrl: "./panoramas/stairs_og1.jpg",
      initialYaw: 0,
      initialPitch: -2,
      mapX: 200,
      mapY: 132,
      hotspots: [
        { targetRoomId: "stairs_ph", label: "Treppe hoch ins Penthouse", yaw: -38, pitch: 8 },
        { targetRoomId: "we2_living", label: "Wohnungstür WE 02 (Bel Étage)", yaw: 92, pitch: -4 },
        { targetRoomId: "foyer_eg", label: "Treppe hinunter ins Foyer (EG)", yaw: 44, pitch: -14 }
      ]
    },
    {
      id: "stairs_ph",
      unitId: "common",
      name: "Treppenhaus · Penthouse-Ebene",
      shortName: "Podest Penthouse",
      area: "22 m²",
      description:
        "Sonnendurchflutetes oberstes Podest mit Oberlicht, privatem Aufzugshalt und Eingang zur Penthouse Weinberg-Suite (WE 03).",
      panoramaUrl: "./panoramas/stairs_ph.jpg",
      initialYaw: 0,
      initialPitch: -2,
      mapX: 200,
      mapY: 48,
      hotspots: [
        { targetRoomId: "we3_living", label: "Wohnungstür WE 03 (Penthouse)", yaw: 92, pitch: -4 },
        { targetRoomId: "stairs_og1", label: "Treppe hinunter ins 1. OG", yaw: 44, pitch: -14 }
      ]
    }
  ],
  planRooms: [
    { roomId: "stairs_ph", label: "Penthouse-Podest → WE 03", area: "Staffelgeschoss", x: 40, y: 16, w: 320, h: 68 },
    { roomId: "stairs_og1", label: "Treppenhaus 1. OG → WE 02", area: "1. Obergeschoss", x: 40, y: 98, w: 320, h: 68 },
    { roomId: "foyer_eg", label: "Eingang & Foyer → WE 01", area: "Erdgeschoss", x: 40, y: 180, w: 320, h: 68 }
  ]
};

export const UNITS: UnitSpec[] = [
  {
    id: "we1",
    code: "WE 01",
    name: "Gartenresidenz",
    floorLabel: "Erdgeschoss · Privatgarten",
    tagline: "Ebenerdiges Wohnen mit 145 m² Südwest-Garten und Pergola-Terrasse",
    price: "895.000 €",
    priceNumeric: 895000,
    livingArea: "148 m²",
    outdoorArea: "42 m² Terrasse + 145 m² Garten",
    roomsCount: "4 Zimmer",
    ceilingHeight: "2,85 m",
    status: "Verfügbar",
    orientation: "Süd / West",
    floorIndex: 0,
    highlights: [
      "Bodentiefe Schiebefenster mit schwellenlosem Übergang zur Holzterrasse",
      "Offene Designerküche mit Marmor-Kochinsel & Weinkühlschrank",
      "Privatgarten mit Pergola, Rasenfläche & freiem Blick in die Reben",
      "2 Tiefgaragen-Stellplätze mit 11-kW-Wallbox inklusive"
    ],
    description:
      "Die Gartenresidenz verbindet Großzügigkeit mit unmittelbarer Nähe zur Natur. Der 54 m² große Wohn- und Essbereich öffnet sich über eine 8 Meter breite Glasfront direkt auf die überdachte Südwest-Terrasse und in den privaten Garten.",
    defaultRoomId: "we1_living",
    rooms: [
      {
        id: "we1_living",
        unitId: "we1",
        name: "Wohnen & Essen",
        shortName: "Wohnen",
        area: "54 m²",
        description: "Lichtdurchfluteter Wohnbereich mit Eichenparkett, Holzlamellen-Akzentwand, Designermöbeln und Panoramablick.",
        panoramaUrl: "./panoramas/we1_living.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 150,
        mapY: 135,
        hotspots: [
          { targetRoomId: "we1_kitchen", label: "Zur Designerküche", yaw: 138, pitch: -4 },
          { targetRoomId: "we1_terrace", label: "Auf die Gartenterrasse", yaw: 0, pitch: -6 },
          { targetRoomId: "we1_bedroom", label: "Zum Master-Schlafzimmer", yaw: -110, pitch: -4 },
          { targetRoomId: "foyer_eg", label: "Zurück ins Foyer (EG)", yaw: -162, pitch: -5 }
        ]
      },
      {
        id: "we1_kitchen",
        unitId: "we1",
        name: "Designerküche",
        shortName: "Küche",
        area: "26 m²",
        description: "Freistehende Marmor-Kochinsel, deckenhohe Einbauschränke, Messingarmaturen und beleuchteter Weinklimaschrank.",
        panoramaUrl: "./panoramas/we1_kitchen.jpg",
        initialYaw: 0,
        initialPitch: -4,
        mapX: 310,
        mapY: 135,
        hotspots: [
          { targetRoomId: "we1_living", label: "Zum Wohn- & Essbereich", yaw: -130, pitch: -5 },
          { targetRoomId: "we1_terrace", label: "Auf die Gartenterrasse", yaw: 175, pitch: -5 }
        ]
      },
      {
        id: "we1_bedroom",
        unitId: "we1",
        name: "Master-Schlafzimmer",
        shortName: "Schlafen",
        area: "24 m²",
        description: "Ruhiger Rückzugsort mit Holzlamellen-Kopfteilwand, Einbauschrank, feinen Textilien und direktem Gartenzugang.",
        panoramaUrl: "./panoramas/we1_bedroom.jpg",
        initialYaw: 0,
        initialPitch: -4,
        mapX: 70,
        mapY: 205,
        hotspots: [
          { targetRoomId: "we1_living", label: "Zurück ins Wohnzimmer", yaw: 120, pitch: -5 },
          { targetRoomId: "we1_terrace", label: "Zur Gartenterrasse", yaw: 180, pitch: -4 }
        ]
      },
      {
        id: "we1_terrace",
        unitId: "we1",
        name: "Südwest-Gartenterrasse",
        shortName: "Terrasse",
        area: "42 m²",
        description: "Sonnige Holzterrasse mit moderner Holzlamellen-Pergola, Outdoor-Lounge und weitem Blick in die Hügellandschaft.",
        panoramaUrl: "./panoramas/we1_terrace.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 200,
        mapY: 42,
        hotspots: [
          { targetRoomId: "we1_living", label: "Ins Wohnzimmer", yaw: 180, pitch: -4 },
          { targetRoomId: "we1_kitchen", label: "In die Küche", yaw: 145, pitch: -5 }
        ]
      }
    ],
    planRooms: [
      { roomId: "we1_terrace", label: "Südwest-Terrasse & Pergola", area: "42 m²", x: 30, y: 12, w: 340, h: 58, isOutdoor: true },
      { roomId: "we1_living", label: "Wohnen & Essen", area: "54 m²", x: 30, y: 76, w: 215, h: 105 },
      { roomId: "we1_kitchen", label: "Designerküche", area: "26 m²", x: 251, y: 76, w: 119, h: 105 },
      { roomId: "we1_bedroom", label: "Master-Schlafzimmer", area: "24 m²", x: 30, y: 187, w: 165, h: 62 }
    ]
  },
  {
    id: "we2",
    code: "WE 02",
    name: "Bel Étage",
    floorLabel: "1. Obergeschoss · Panoramabalkon",
    tagline: "Weitblick über die Weinberge mit Kaminlounge und Tageslicht-Spa-Bad",
    price: "845.000 €",
    priceNumeric: 845000,
    livingArea: "134 m²",
    outdoorArea: "28 m² Überdachter Balkon",
    roomsCount: "4 Zimmer",
    ceilingHeight: "2,85 m",
    status: "Verfügbar",
    orientation: "Süd / West",
    floorIndex: 1,
    highlights: [
      "Repräsentativer Wohnbereich mit integriertem Effekt-Kamin & Nussbaum-Akzenten",
      "Freistehende Badewanne vor bodentiefem Panoramafenster im Spa-Bad",
      "28 m² überdachte Loggia mit Ganzglas-Brüstung & unverbaubarem Fernblick",
      "Barrierefreier Aufzug direkt aus der Tiefgarage bis vor die Wohnungstür"
    ],
    description:
      "Im ersten Obergeschoss eröffnet sich der weite Blick über die Deidesheimer Weinlagen. Warme Salbei- und Sandtöne treffen auf geöltes Eichenparkett, eine gemütliche Kaminwand und ein lichtdurchflutetes Wellness-Badezimmer.",
    defaultRoomId: "we2_living",
    rooms: [
      {
        id: "we2_living",
        unitId: "we2",
        name: "Wohnen & Kaminlounge",
        shortName: "Wohnen",
        area: "50 m²",
        description: "Großzügiger Wohn- und Essbereich in warmen Sand- und Salbeitönen mit moderner Kaminwand.",
        panoramaUrl: "./panoramas/we2_living.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 145,
        mapY: 130,
        hotspots: [
          { targetRoomId: "we2_balcony", label: "Auf den Panoramabalkon", yaw: 0, pitch: -5 },
          { targetRoomId: "we2_bath", label: "Ins Spa-Badezimmer", yaw: 125, pitch: -5 },
          { targetRoomId: "we2_bedroom", label: "Ins Schlafzimmer", yaw: -110, pitch: -5 },
          { targetRoomId: "stairs_og1", label: "Zurück ins Treppenhaus (1. OG)", yaw: -162, pitch: -5 }
        ]
      },
      {
        id: "we2_bath",
        unitId: "we2",
        name: "Spa-Badezimmer",
        shortName: "Spa-Bad",
        area: "18 m²",
        description: "Freistehende Design-Badewanne, Walk-in-Regendusche, Marmor-Doppelwaschtisch und hinterleuchtete Rundspiegel.",
        panoramaUrl: "./panoramas/we2_bath.jpg",
        initialYaw: -15,
        initialPitch: -5,
        mapX: 310,
        mapY: 130,
        hotspots: [
          { targetRoomId: "we2_living", label: "Zum Wohnbereich", yaw: -140, pitch: -5 },
          { targetRoomId: "we2_bedroom", label: "Zum Schlafzimmer", yaw: 155, pitch: -5 }
        ]
      },
      {
        id: "we2_bedroom",
        unitId: "we2",
        name: "Schlafzimmer",
        shortName: "Schlafen",
        area: "22 m²",
        description: "Ruhiges Schlafzimmer mit bodentiefem Fenster, Einbauschrank und Blick ins Grüne.",
        panoramaUrl: "./panoramas/we2_bedroom.jpg",
        initialYaw: 0,
        initialPitch: -4,
        mapX: 110,
        mapY: 215,
        hotspots: [
          { targetRoomId: "we2_living", label: "Ins Wohnzimmer", yaw: 115, pitch: -5 },
          { targetRoomId: "we2_bath", label: "Ins Spa-Bad", yaw: -135, pitch: -5 }
        ]
      },
      {
        id: "we2_balcony",
        unitId: "we2",
        name: "Panoramabalkon",
        shortName: "Balkon",
        area: "28 m²",
        description: "Überdachte Loggia mit Ganzglasgeländer, Outdoor-Lounge und weitem Blick über die Landschaft.",
        panoramaUrl: "./panoramas/we2_balcony.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 200,
        mapY: 40,
        hotspots: [
          { targetRoomId: "we2_living", label: "Ins Wohnzimmer", yaw: 180, pitch: -5 }
        ]
      }
    ],
    planRooms: [
      { roomId: "we2_balcony", label: "Überdachter Panoramabalkon", area: "28 m²", x: 30, y: 12, w: 340, h: 52, isOutdoor: true },
      { roomId: "we2_living", label: "Wohnen & Kaminlounge", area: "50 m²", x: 30, y: 70, w: 215, h: 110 },
      { roomId: "we2_bath", label: "Tageslicht-Spa-Bad", area: "18 m²", x: 251, y: 70, w: 119, h: 110 },
      { roomId: "we2_bedroom", label: "Schlafzimmer & Ankleide", area: "22 m²", x: 30, y: 186, w: 190, h: 64 }
    ]
  },
  {
    id: "we3",
    code: "WE 03",
    name: "Penthouse Weinberg-Suite",
    floorLabel: "Staffelgeschoss · 68 m² Dachterrasse",
    tagline: "3,10 m Raumhöhe, über Eck verglast, Showküche & umlaufende Dachterrasse",
    price: "1.290.000 €",
    priceNumeric: 1290000,
    livingArea: "166 m²",
    outdoorArea: "68 m² Umlaufende Dachterrasse",
    roomsCount: "3,5 Zimmer",
    ceilingHeight: "3,10 m",
    status: "Reserviert",
    orientation: "Süd / West / Ost (270°)",
    floorIndex: 2,
    highlights: [
      "3,10 m lichte Raumhöhe und über Eck verglaster 66 m² Wohn- & Galeriebereich",
      "Penthouse-Showküche mit dunklem Naturmarmor & Weinklimaschrank-Wand",
      "68 m² umlaufende Dachterrasse mit Pergola, Lounge & 270°-Weinbergpanorama",
      "Direkter Aufzugszugang mit privatem Schlüsselchip direkt in die Wohnung"
    ],
    description:
      "Die Krönung der Villa Weinberg: Das alleinige Staffelgeschoss beeindruckt mit 3,10 m Deckenhöhe, geräuchertem Eichenparkett, einer dunklen Marmor-Showküche und einer 68 m² großen Dachterrasse mit Rundumblick über die Pfalz.",
    defaultRoomId: "we3_living",
    rooms: [
      {
        id: "we3_living",
        unitId: "we3",
        name: "Penthouse-Wohnbereich",
        shortName: "Wohnen",
        area: "66 m²",
        description: "3,10 m Raumhöhe, über Eck verglaste Panoramafenster, geräuchertes Eichenparkett und Kamin.",
        panoramaUrl: "./panoramas/we3_living.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 145,
        mapY: 135,
        hotspots: [
          { targetRoomId: "we3_rooftop", label: "Auf die Dachterrasse", yaw: 0, pitch: -5 },
          { targetRoomId: "we3_kitchen", label: "Zur Showküche", yaw: 135, pitch: -5 },
          { targetRoomId: "we3_bath", label: "Zum Masterbad", yaw: -110, pitch: -5 },
          { targetRoomId: "stairs_ph", label: "Zurück ins Treppenhaus (Penthouse)", yaw: -162, pitch: -5 }
        ]
      },
      {
        id: "we3_kitchen",
        unitId: "we3",
        name: "Penthouse-Showküche",
        shortName: "Showküche",
        area: "28 m²",
        description: "Dunkler Marmorblock, Messing-Pendelleuchten, Weinkühlschrank und direkter Terrassenzugang.",
        panoramaUrl: "./panoramas/we3_kitchen.jpg",
        initialYaw: 0,
        initialPitch: -4,
        mapX: 305,
        mapY: 135,
        hotspots: [
          { targetRoomId: "we3_living", label: "Zum Wohnbereich", yaw: -130, pitch: -5 },
          { targetRoomId: "we3_rooftop", label: "Auf die Dachterrasse", yaw: 175, pitch: -5 }
        ]
      },
      {
        id: "we3_bath",
        unitId: "we3",
        name: "Penthouse-Masterbad",
        shortName: "Masterbad",
        area: "22 m²",
        description: "Freistehende Wanne vor Panoramaglas, Marmorwände, Doppelwaschtisch und Walk-in-Regendusche.",
        panoramaUrl: "./panoramas/we3_bath.jpg",
        initialYaw: -10,
        initialPitch: -5,
        mapX: 105,
        mapY: 215,
        hotspots: [
          { targetRoomId: "we3_living", label: "Zurück ins Wohnzimmer", yaw: -140, pitch: -5 }
        ]
      },
      {
        id: "we3_rooftop",
        unitId: "we3",
        name: "68 m² Dachterrasse",
        shortName: "Dachterrasse",
        area: "68 m²",
        description: "Umlaufende Sonnenterrasse mit Pergola, Outdoor-Esstisch, Lounge und 270°-Fernblick.",
        panoramaUrl: "./panoramas/we3_rooftop.jpg",
        initialYaw: 0,
        initialPitch: -2,
        mapX: 200,
        mapY: 38,
        hotspots: [
          { targetRoomId: "we3_living", label: "In den Wohnbereich", yaw: 180, pitch: -5 },
          { targetRoomId: "we3_kitchen", label: "In die Showküche", yaw: 145, pitch: -5 }
        ]
      }
    ],
    planRooms: [
      { roomId: "we3_rooftop", label: "68 m² Umlaufende Dachterrasse", area: "68 m²", x: 20, y: 10, w: 360, h: 58, isOutdoor: true },
      { roomId: "we3_living", label: "Penthouse-Wohnen (3,10 m)", area: "66 m²", x: 30, y: 74, w: 215, h: 108 },
      { roomId: "we3_kitchen", label: "Showküche", area: "28 m²", x: 251, y: 74, w: 119, h: 108 },
      { roomId: "we3_bath", label: "Master-Spa-Bad", area: "22 m²", x: 30, y: 188, w: 180, h: 62 }
    ]
  }
];

export const ALL_TOUR_AREAS: TourAreaSpec[] = [COMMON_AREA, ...UNITS];

export const GALLERY_ITEMS: GalleryItem[] = [
  {
    id: "gal_living",
    title: "Penthouse-Wohnen mit 3,10 m Raumhöhe",
    subtitle: "WE 03 · Geräucherte Eiche, Kamin & Panoramaverglasung",
    unitId: "we3",
    roomId: "we3_living",
    imageUrl: "./gallery/gallery_living.jpg"
  },
  {
    id: "gal_kitchen",
    title: "Designerküche mit Marmor-Kochinsel",
    subtitle: "WE 01 · Freistehender Steinblock, Messing & Weinkühlschrank",
    unitId: "we1",
    roomId: "we1_kitchen",
    imageUrl: "./gallery/gallery_kitchen.jpg"
  },
  {
    id: "gal_bath",
    title: "Tageslicht-Spa-Bad mit Weinbergblick",
    subtitle: "WE 02 · Freistehende Wanne, Naturstein & Walk-in-Regendusche",
    unitId: "we2",
    roomId: "we2_bath",
    imageUrl: "./gallery/gallery_bath.jpg"
  },
  {
    id: "gal_rooftop",
    title: "68 m² Dachterrasse über den Reben",
    subtitle: "WE 03 · Holzlamellen-Pergola, Lounge & 270°-Fernblick",
    unitId: "we3",
    roomId: "we3_rooftop",
    imageUrl: "./gallery/gallery_rooftop.jpg"
  }
];

export function getUnitById(id: UnitId): UnitSpec {
  return UNITS.find((u) => u.id === id) || UNITS[0];
}

export function getTourAreaById(id: TourAreaId): TourAreaSpec {
  return ALL_TOUR_AREAS.find((a) => a.id === id) || COMMON_AREA;
}

export function getRoomById(roomId: string): RoomStandpoint | undefined {
  for (const a of ALL_TOUR_AREAS) {
    const r = a.rooms.find((rm) => rm.id === roomId);
    if (r) return r;
  }
  return undefined;
}
