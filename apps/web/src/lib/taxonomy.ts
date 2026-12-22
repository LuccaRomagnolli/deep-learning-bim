import type { CriticalityNBR16747, PathologyClass, PathologyOrigin, SeverityLevel } from "./types";

export const TAXONOMY_VERSION = "1.0.0";

export const OFFICIAL_TAXONOMY: PathologyClass[] = [
  {
    id: 0,
    code: "crack_structural",
    label_pt: "Fissura / Trinca / Rachadura",
    group: "structural_concrete",
    default_severity: "high",
    critical_safety: true,
    confirm_threshold: 0.72,
    review_threshold: 0.35,
    color_hex: "#EF4444",
    description: "Aberturas lineares em concreto, alvenaria ou revestimento rígido.",
  },
  {
    id: 1,
    code: "spalling",
    label_pt: "Desplacamento de Concreto",
    group: "structural_concrete",
    default_severity: "critical",
    critical_safety: true,
    confirm_threshold: 0.70,
    review_threshold: 0.32,
    color_hex: "#DC2626",
    description: "Destacamento, lascamento ou perda de cobrimento do concreto estrutural.",
  },
  {
    id: 2,
    code: "exposed_rebar",
    label_pt: "Armadura Exposta",
    group: "structural_concrete",
    default_severity: "critical",
    critical_safety: true,
    confirm_threshold: 0.68,
    review_threshold: 0.30,
    color_hex: "#991B1B",
    description: "Exposição direta de barras de aço estrutural por falha de cobrimento.",
  },
  {
    id: 3,
    code: "rebar_corrosion",
    label_pt: "Corrosão de Armadura",
    group: "structural_concrete",
    default_severity: "critical",
    critical_safety: true,
    confirm_threshold: 0.70,
    review_threshold: 0.32,
    color_hex: "#B45309",
    description: "Oxidação visível de armaduras ou manchas ferruginosas emergindo de fissuras.",
  },
  {
    id: 4,
    code: "honeycombing",
    label_pt: "Bicheira / Falha de Concretagem",
    group: "constructive_defect",
    default_severity: "high",
    critical_safety: true,
    confirm_threshold: 0.72,
    review_threshold: 0.35,
    color_hex: "#D97706",
    description: "Nichos de concretagem, vazios e segregação de agregados.",
  },
  {
    id: 5,
    code: "water_infiltration",
    label_pt: "Infiltração / Mancha de Umidade",
    group: "moisture_biodeterioration",
    default_severity: "high",
    critical_safety: false,
    confirm_threshold: 0.75,
    review_threshold: 0.38,
    color_hex: "#0284C7",
    description: "Manchas ativas ou recorrentes de umidade, percolação ou vazamento.",
  },
  {
    id: 6,
    code: "mold_fungi",
    label_pt: "Mofo / Bolor / Fungos",
    group: "moisture_biodeterioration",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.75,
    review_threshold: 0.38,
    color_hex: "#0F766E",
    description: "Proliferação biológica fúngica escura ou esverdeada associada à umidade.",
  },
  {
    id: 7,
    code: "efflorescence",
    label_pt: "Eflorescência",
    group: "moisture_biodeterioration",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.74,
    review_threshold: 0.36,
    color_hex: "#06B6D4",
    description: "Depósito cristalino esbranquiçado de sais solúveis lixiviados.",
  },
  {
    id: 8,
    code: "biological_growth",
    label_pt: "Vegetação / Musgo / Líquen",
    group: "degradation",
    default_severity: "low",
    critical_safety: false,
    confirm_threshold: 0.78,
    review_threshold: 0.40,
    color_hex: "#16A34A",
    description: "Crescimento de vegetação invasora, musgos ou líquens em juntas ou fachadas.",
  },
  {
    id: 9,
    code: "paint_blistering_peeling",
    label_pt: "Bolhas / Descascamento de Pintura",
    group: "finishing",
    default_severity: "low",
    critical_safety: false,
    confirm_threshold: 0.76,
    review_threshold: 0.38,
    color_hex: "#9333EA",
    description: "Empolamento, bolhas, descascamento ou saponificação em pintura.",
  },
  {
    id: 10,
    code: "plaster_detachment",
    label_pt: "Descolamento / Esfarelamento de Reboco",
    group: "finishing",
    default_severity: "high",
    critical_safety: true,
    confirm_threshold: 0.72,
    review_threshold: 0.35,
    color_hex: "#C026D3",
    description: "Perda de aderência, desagregação ou queda de argamassa de revestimento.",
  },
  {
    id: 11,
    code: "tile_detachment_crack",
    label_pt: "Cerâmica / Revestimento Solto ou Trincado",
    group: "finishing",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.75,
    review_threshold: 0.38,
    color_hex: "#E11D48",
    description: "Placas cerâmicas, porcelanatos ou pastilhas trincadas ou estufadas.",
  },
  {
    id: 12,
    code: "grout_sealant_failure",
    label_pt: "Falha de Rejunte / Selante / Junta",
    group: "finishing",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.75,
    review_threshold: 0.38,
    color_hex: "#F59E0B",
    description: "Fissuração, perda de rejunte ou deterioração de mastique em juntas.",
  },
  {
    id: 13,
    code: "surface_stain_dirt",
    label_pt: "Escorrimento / Sujidade Superficial",
    group: "degradation",
    default_severity: "low",
    critical_safety: false,
    confirm_threshold: 0.80,
    review_threshold: 0.42,
    color_hex: "#64748B",
    description: "Manchamento atmosférico ou escorrimento pluvial sem dano estrutural.",
  },
  {
    id: 14,
    code: "metal_corrosion",
    label_pt: "Corrosão em Elemento Metálico",
    group: "degradation",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.74,
    review_threshold: 0.36,
    color_hex: "#EA580C",
    description: "Oxidação em esquadrias, guarda-corpos, rufos ou tubulações metálicas.",
  },
  {
    id: 15,
    code: "constructive_defect_exec",
    label_pt: "Falha Construtiva / Execução Inadequada",
    group: "constructive_defect",
    default_severity: "medium",
    critical_safety: false,
    confirm_threshold: 0.76,
    review_threshold: 0.40,
    color_hex: "#4F46E5",
    description: "Desalinhamento severo, fora de prumo/nível ou arremate incompleto.",
  },
];

export function getTaxonomyByCode(code: string): PathologyClass {
  return OFFICIAL_TAXONOMY.find((c) => c.code === code) ?? OFFICIAL_TAXONOMY[0];
}

export function nbr16747Defaults(severity: SeverityLevel, group: string): {
  criticality: CriticalityNBR16747;
  origin: PathologyOrigin;
  g: number;
  u: number;
  t: number;
  action: string;
} {
  const origin: PathologyOrigin =
    group === "structural_concrete" || group === "constructive_defect" || group === "finishing"
      ? "endogena"
      : "exogena";
  if (severity === "critical") {
    return {
      criticality: "critico",
      origin,
      g: 5,
      u: 5,
      t: 4,
      action:
        "Intervenção imediata: avaliar segurança estrutural, escoramento se necessário e recuperação especializada.",
    };
  }
  if (severity === "high") {
    return {
      criticality: "critico",
      origin,
      g: 4,
      u: 4,
      t: 3,
      action: "Intervenção prioritária (curto prazo): diagnosticar causa raiz e executar reparo técnico.",
    };
  }
  if (severity === "medium") {
    return {
      criticality: "regular",
      origin,
      g: 3,
      u: 3,
      t: 2,
      action: "Manutenção corretiva programada (médio prazo) para evitar perda progressiva de desempenho.",
    };
  }
  return {
    criticality: "minimo",
    origin: "natural",
    g: 2,
    u: 2,
    t: 1,
    action: "Manutenção preventiva/estética no próximo ciclo de conservação predial.",
  };
}
