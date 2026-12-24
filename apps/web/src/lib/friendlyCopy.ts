import type { HostedLoadProgress, LoadedOnnxSessionInfo } from "./onnxBrowserEngine";
import type { FindingRead, QCStatus, ReviewStatus } from "./types";

export const BRAND = {
  appName: "Vistora",
  tagline: "Diagnóstico visual de imóveis, simples e confiável",
  modelName: "Íris",
  modelRole: "Especialista visual em patologias",
} as const;

export type FriendlyCategoryKey = "structure" | "moisture" | "finishing" | "conservation";

export interface FriendlyPathologyInfo {
  code: string;
  friendlyName: string;
  categoryKey: FriendlyCategoryKey;
  categoryLabel: string;
  whatIsIt: string;
  whyItMatters: string;
  whatToDo: string;
  whoToCall: string;
  suggestedTimeframe: string;
  commonSigns: string[];
}

export const FRIENDLY_CATEGORIES: Array<{
  key: "all" | FriendlyCategoryKey;
  label: string;
  description: string;
}> = [
  {
    key: "all",
    label: "Todos os tipos",
    description: "Os 16 problemas que a Íris reconhece em fotos de imóveis",
  },
  {
    key: "structure",
    label: "Estrutura e Paredes",
    description: "Trincas, concreto lascado, ferragem aparente e falhas de obra",
  },
  {
    key: "moisture",
    label: "Umidade e Infiltração",
    description: "Manchas d'água, mofo, bolor e marcas brancas na parede",
  },
  {
    key: "finishing",
    label: "Pintura, Piso e Reboco",
    description: "Tinta descascando, reboco fofo, pisos soltos e rejuntes gastos",
  },
  {
    key: "conservation",
    label: "Fachada e Metais",
    description: "Ferrugem em grades/janelas, limo, plantas e manchas de chuva",
  },
];

export const FRIENDLY_PATHOLOGIES: Record<string, FriendlyPathologyInfo> = {
  crack_structural: {
    code: "crack_structural",
    friendlyName: "Trinca ou rachadura",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "Uma abertura visível na parede, teto, viga ou pilar, geralmente causada por movimentação do imóvel, dilatação térmica ou sobrecarga.",
    whyItMatters:
      "Além de prejudicar o acabamento, pode indicar esforço na estrutura e abrir caminho para entrada de água da chuva.",
    whatToDo:
      "Evite apenas cobrir com massa corrida e tinta, pois ela pode abrir novamente. Observe se está aumentando ou se passa na diagonal perto de portas e janelas.",
    whoToCall: "Engenheiro civil ou arquiteto",
    suggestedTimeframe: "Avaliar nos próximos dias",
    commonSigns: ["Linha escura contínua ou em escada", "Abertura perto de janelas, vigas ou pilares"],
  },
  spalling: {
    code: "spalling",
    friendlyName: "Concreto lascando ou soltando",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "Pedaços da camada externa do concreto estão se desprendendo em pilares, vigas, lajes ou varandas.",
    whyItMatters:
      "Deixa a estrutura desprotegida e pode provocar queda de fragmentos em áreas de circulação.",
    whatToDo:
      "Isole a área abaixo caso haja risco de queda de pedaços e solicite vistoria técnica antes de refazer o acabamento.",
    whoToCall: "Engenheiro civil especialista em estruturas",
    suggestedTimeframe: "Atenção imediata",
    commonSigns: ["Bordas quebradiças no concreto", "Som oco ao bater levemente"],
  },
  exposed_rebar: {
    code: "exposed_rebar",
    friendlyName: "Ferragem aparente no concreto",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "As barras de aço internas de um pilar, viga ou laje ficaram visíveis após a queda ou falta da camada protetora de concreto.",
    whyItMatters:
      "Sem a proteção do concreto, o aço enferruja rapidamente com a umidade do ar e perde resistência estrutural.",
    whatToDo:
      "Não cubra apenas com cimento comum. É preciso limpar e tratar o aço com produtos anticorrosivos específicos antes de recompor a peça.",
    whoToCall: "Engenheiro estrutural ou empresa de recuperação",
    suggestedTimeframe: "Atenção imediata",
    commonSigns: ["Barras ou estribos de ferro visíveis", "Concreto estufado ao redor do ferro"],
  },
  rebar_corrosion: {
    code: "rebar_corrosion",
    friendlyName: "Ferrugem interna na estrutura",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "O aço dentro do concreto está oxidando, aumentando de volume e empurrando o concreto de dentro para fora.",
    whyItMatters:
      "Enfraquece progressivamente pilares, lajes e marquises, sendo muito comum em garagens, áreas externas e litoral.",
    whatToDo:
      "Solicite tratamento estrutural para remover a ferrugem, proteger a armadura e eliminar a fonte de umidade.",
    whoToCall: "Engenheiro estrutural",
    suggestedTimeframe: "Atenção imediata",
    commonSigns: ["Manchas alaranjadas saindo de trincas", "Concreto estufado acompanhando a linha do ferro"],
  },
  honeycombing: {
    code: "honeycombing",
    friendlyName: "Falha ou buracos no concreto",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "Pequenos vazios e pedras aparentes no concreto (conhecidos em obra como 'bicheira'), formados quando o concreto não preencheu bem a forma.",
    whyItMatters:
      "Reduz a resistência da peça naquele ponto e facilita a entrada de umidade até a ferragem interna.",
    whatToDo:
      "Peça avaliação técnica para limpeza e preenchimento com argamassa estrutural de alta resistência (graute).",
    whoToCall: "Engenheiro civil",
    suggestedTimeframe: "Resolver em curto prazo",
    commonSigns: ["Pedras de brita aparentes sem pasta de cimento", "Cavidades ásperas em pilares ou vigas"],
  },
  water_infiltration: {
    code: "water_infiltration",
    friendlyName: "Infiltração ou mancha de umidade",
    categoryKey: "moisture",
    categoryLabel: "Umidade e Infiltração",
    whatIsIt:
      "Passagem ou acúmulo de água através de lajes, paredes externas, banheiros, telhados ou tubulações.",
    whyItMatters:
      "Estraga pintura e móveis, favorece mofo prejudicial à saúde e, com o tempo, pode atingir a estrutura.",
    whatToDo:
      "Descubra primeiro de onde vem a água (chuva, calha, rejunte do box, cano ou umidade vinda do chão) antes de impermeabilizar e repintar.",
    whoToCall: "Impermeabilizador, encanador ou engenheiro",
    suggestedTimeframe: "Resolver em até 15 a 30 dias",
    commonSigns: ["Manchas escuras ou amareladas", "Parede fria/úmida ao toque após chuva"],
  },
  mold_fungi: {
    code: "mold_fungi",
    friendlyName: "Mofo ou bolor",
    categoryKey: "moisture",
    categoryLabel: "Umidade e Infiltração",
    whatIsIt:
      "Pontos ou manchas escuras, acinzentadas ou esverdeadas em tetos e paredes causados por fungos em locais úmidos ou pouco ventilados.",
    whyItMatters:
      "Afeta a qualidade do ar dentro do ambiente, podendo causar alergias, rinite e desconforto respiratório.",
    whatToDo:
      "Limpe com solução adequada, melhore a ventilação natural e elimine eventual vazamento ou condensação antes de aplicar tinta antimofo.",
    whoToCall: "Profissional de pintura ou impermeabilização",
    suggestedTimeframe: "Resolver em até 30 dias",
    commonSigns: ["Pontinhos pretos no teto do banheiro ou quarto", "Cheiro característico de umidade"],
  },
  efflorescence: {
    code: "efflorescence",
    friendlyName: "Manchas brancas de sais (eflorescência)",
    categoryKey: "moisture",
    categoryLabel: "Umidade e Infiltração",
    whatIsIt:
      "Pó ou crosta esbranquiçada que surge na superfície de tijolos, pisos, rejuntes ou concreto quando a água atravessa o material trazendo sais.",
    whyItMatters:
      "É um sinal claro de que existe água circulando por trás do revestimento ou da parede.",
    whatToDo:
      "Não adianta apenas lavar: bloqueie a entrada de umidade na origem e só depois faça a limpeza específica da superfície.",
    whoToCall: "Impermeabilizador ou técnico em fachadas",
    suggestedTimeframe: "Programar reparo",
    commonSigns: ["Mancha branca parecida com sal ou giz", "Escorrimento branco saindo de rejuntes"],
  },
  biological_growth: {
    code: "biological_growth",
    friendlyName: "Limo, musgo ou pequenas plantas",
    categoryKey: "conservation",
    categoryLabel: "Fachada e Metais",
    whatIsIt:
      "Camada esverdeada, escurecida ou pequenos brotos crescendo em muros, calçadas, telhados ou juntas de fachada.",
    whyItMatters:
      "Retém umidade constante contra a parede, deixa pisos escorregadios e raízes podem abrir fissuras em juntas.",
    whatToDo:
      "Remova a vegetação, lave a superfície sem agredir o revestimento e feche frestas onde a água fica acumulada.",
    whoToCall: "Equipe de limpeza e conservação predial",
    suggestedTimeframe: "Próxima manutenção preventiva",
    commonSigns: ["Camada verde aveludada em locais sombreados", "Plantinhas nascendo em frestas"],
  },
  paint_blistering_peeling: {
    code: "paint_blistering_peeling",
    friendlyName: "Pintura com bolhas ou descascando",
    categoryKey: "finishing",
    categoryLabel: "Pintura, Piso e Reboco",
    whatIsIt:
      "A película de tinta estufou formando bolhas ou está soltando em películas da parede ou do teto.",
    whyItMatters:
      "Deixa o reboco exposto à sujeira e geralmente avisa que há umidade no rodapé/parede ou preparo inadequado antes da pintura.",
    whatToDo:
      "Raspe toda a área solta, verifique se a parede está seca (especialmente perto do chão), lixe, aplique selador/fundo preparador e repinte.",
    whoToCall: "Pintor profissional",
    suggestedTimeframe: "Manutenção programada",
    commonSigns: ["Bolhas estufadas perto do rodapé", "Cascas de tinta soltando ao passar a mão"],
  },
  plaster_detachment: {
    code: "plaster_detachment",
    friendlyName: "Reboco fofo, soltando ou esfarelando",
    categoryKey: "finishing",
    categoryLabel: "Pintura, Piso e Reboco",
    whatIsIt:
      "A camada de argamassa (reboco ou emboço) perdeu aderência com a parede, ficando oca ou soltando areia.",
    whyItMatters:
      "Pode cair em placas — especialmente perigoso se estiver em fachada externa ou teto — e expõe a alvenaria.",
    whatToDo:
      "Verifique batendo levemente ao redor para achar toda a parte oca, remova o trecho comprometido e refaça o reboco com traço adequado.",
    whoToCall: "Pedreiro qualificado ou engenheiro (se for em fachada alta)",
    suggestedTimeframe: "Prioridade alta se houver risco de queda",
    commonSigns: ["Som oco ao bater os nós dos dedos", "Areia caindo e estufamento na parede"],
  },
  tile_detachment_crack: {
    code: "tile_detachment_crack",
    friendlyName: "Piso, porcelanato ou azulejo solto/trincado",
    categoryKey: "finishing",
    categoryLabel: "Pintura, Piso e Reboco",
    whatIsIt:
      "Peças cerâmicas, porcelanatos ou pastilhas que estufaram, apresentam som oco ou trincaram.",
    whyItMatters:
      "Em pisos internos pode estourar subitamente e causar cortes; em fachadas externas, pastilhas soltas oferecem risco de queda.",
    whatToDo:
      "Retire as peças soltas com cuidado e reassente com argamassa colante apropriada respeitando o espaço das juntas.",
    whoToCall: "Azulejista / assentador (ou empresa de fachada externa)",
    suggestedTimeframe: "Resolver em até 30 dias (imediato se em fachada)",
    commonSigns: ["Piso fazendo barulho oco ao pisar", "Peças levemente levantadas nas bordas"],
  },
  grout_sealant_failure: {
    code: "grout_sealant_failure",
    friendlyName: "Rejunte ou vedação gastos/abertos",
    categoryKey: "finishing",
    categoryLabel: "Pintura, Piso e Reboco",
    whatIsIt:
      "O preenchimento entre pisos/azulejos (rejunte) ou a borracha de vedação em janelas, pias e juntas ressecou, rachou ou saiu.",
    whyItMatters:
      "É uma das causas mais comuns e fáceis de evitar de infiltração em banheiros, sacadas, janelas e fachadas.",
    whatToDo:
      "Remova o rejunte ou silicone velho e ressecado, limpe bem a fresta seca e aplique novo rejunte ou selante flexível.",
    whoToCall: "Profissional de manutenção predial",
    suggestedTimeframe: "Programar nos próximos 30 dias",
    commonSigns: ["Frestas escuras ou falhas entre azulejos do box", "Silicone descolando no contorno da janela"],
  },
  surface_stain_dirt: {
    code: "surface_stain_dirt",
    friendlyName: "Mancha de chuva ou sujeira externa",
    categoryKey: "conservation",
    categoryLabel: "Fachada e Metais",
    whatIsIt:
      "Marcas escuras de escorrimento d'água e poluição acumuladas em muros, peitoris de janela e fachadas, sem dano profundo.",
    whyItMatters:
      "Prejudica a aparência e valorização do imóvel e mostra onde a água da chuva escorre sem pingadeira adequada.",
    whatToDo:
      "Realize lavagem suave da superfície e avalie instalar pingadeiras em peitoris e muros para afastar o escorrimento da parede.",
    whoToCall: "Limpeza de fachada / manutenção preventiva",
    suggestedTimeframe: "Manutenção estética quando conveniente",
    commonSigns: ["Riscos escuros verticais abaixo dos cantos da janela", "Escurecimento superficial uniforme"],
  },
  metal_corrosion: {
    code: "metal_corrosion",
    friendlyName: "Ferrugem em grades, janelas ou metais",
    categoryKey: "conservation",
    categoryLabel: "Fachada e Metais",
    whatIsIt:
      "Oxidação em portões, guarda-corpos de varanda, esquadrias, calhas, rufos ou tubulações metálicas aparentes.",
    whyItMatters:
      "Se for em guarda-corpo de sacada ou escada, compromete a segurança contra quedas; em calhas e rufos, gera goteiras.",
    whatToDo:
      "Lixe até remover toda a ferrugem, aplique fundo anticorrosivo (zarcão/primer) e pintura protetora. Se o metal estiver furado ou fino em guarda-corpo, substitua a peça.",
    whoToCall: "Serralheiro ou pintor de manutenção",
    suggestedTimeframe: "Prioritário se for em guarda-corpo; 30–60 dias nos demais",
    commonSigns: ["Tinta estufada sobre o ferro com pó alaranjado", "Base de grades de varanda enferrujada"],
  },
  constructive_defect_exec: {
    code: "constructive_defect_exec",
    friendlyName: "Acabamento torto ou falha de execução",
    categoryKey: "structure",
    categoryLabel: "Estrutura e Paredes",
    whatIsIt:
      "Desalinhamento visível, parede fora de prumo, desnível no piso ou arremate incompleto deixado na construção ou reforma.",
    whyItMatters:
      "Pode acumular água parada fora do ralo, dificultar fechamento de portas/janelas ou exigir correção de garantia da obra.",
    whatToDo:
      "Registre em fotos e relatório (especialmente em vistoria de entrega de chaves ou reforma recente) para solicitar o ajuste técnico.",
    whoToCall: "Construtora, empreiteiro responsável ou vistoriador",
    suggestedTimeframe: "Registrar antes do aceite da obra ou reforma",
    commonSigns: ["Recortes mal finalizados ao redor de caixas/portas", "Água empoçando longe do ralo"],
  },
};

export function getFriendlyPathology(code: string): FriendlyPathologyInfo {
  return (
    FRIENDLY_PATHOLOGIES[code] ?? {
      code,
      friendlyName: "Problema identificado na superfície",
      categoryKey: "structure",
      categoryLabel: "Estrutura e Paredes",
      whatIsIt: "Sinal visual detectado pela Íris que merece conferência no local.",
      whyItMatters: "Registrar e acompanhar ajuda a evitar que pequenos defeitos cresçam.",
      whatToDo: "Confira o local pessoalmente e registre uma observação para o relatório.",
      whoToCall: "Profissional de manutenção ou engenheiro",
      suggestedTimeframe: "Programar avaliação",
      commonSigns: ["Alteração visível na superfície"],
    }
  );
}

export type UrgencyLevel = "urgent" | "attention" | "watch";

export interface FriendlyUrgencyMeta {
  level: UrgencyLevel;
  label: string;
  actionTag: string;
  badgeCls: string;
  cardAccentCls: string;
  dotColor: string;
}

export function getFriendlyUrgency(finding: Pick<FindingRead, "criticality_nbr16747" | "gut_score" | "severity">): FriendlyUrgencyMeta {
  if (
    finding.criticality_nbr16747 === "critico" ||
    finding.gut_score >= 48 ||
    finding.severity === "critical"
  ) {
    return {
      level: "urgent",
      label: "Urgente",
      actionTag: "Prioridade alta",
      badgeCls: "bg-red-50 text-red-800 border border-red-200",
      cardAccentCls: "bg-red-600",
      dotColor: "#DC2626",
    };
  }
  if (
    finding.criticality_nbr16747 === "regular" ||
    finding.gut_score >= 18 ||
    finding.severity === "high" ||
    finding.severity === "medium"
  ) {
    return {
      level: "attention",
      label: "Atenção",
      actionTag: "Programar reparo",
      badgeCls: "bg-amber-50 text-amber-800 border border-amber-200",
      cardAccentCls: "bg-amber-500",
      dotColor: "#D97706",
    };
  }
  return {
    level: "watch",
    label: "Observar",
    actionTag: "Manutenção simples",
    badgeCls: "bg-brand-50 text-brand-800 border border-brand-200",
    cardAccentCls: "bg-brand-600",
    dotColor: "#0F5C4D",
  };
}

export function getFriendlyConfidence(finding: Pick<FindingRead, "confidence_calibrated" | "decision_zone">): {
  pct: number;
  headline: string;
  needsHumanCheck: boolean;
} {
  const pct = Math.round((finding.confidence_calibrated || 0) * 100);
  if (finding.decision_zone === "confirmed" || pct >= 78) {
    return {
      pct,
      headline: `Certeza alta da Íris (${pct}%)`,
      needsHumanCheck: false,
    };
  }
  return {
    pct,
    headline: `Sinal provável (${pct}%) · confirme abaixo`,
    needsHumanCheck: true,
  };
}

export function getFriendlyPhotoQuality(status: QCStatus): {
  label: string;
  tip: string;
  cls: string;
} {
  if (status === "pass") {
    return {
      label: "Foto nítida",
      tip: "Boa iluminação e foco para análise da Íris.",
      cls: "bg-brand-50 text-brand-800 border-brand-200",
    };
  }
  if (status === "warn") {
    return {
      label: "Foto aceitável",
      tip: "Iluminação ou foco moderados — vale conferir os resultados com atenção.",
      cls: "bg-amber-50 text-amber-800 border-amber-200",
    };
  }
  return {
    label: "Foto escura ou tremida",
    tip: "Se possível, tire outra foto mais iluminada e firme para um diagnóstico melhor.",
    cls: "bg-red-50 text-red-800 border-red-200",
  };
}

export function getFriendlyReviewBadge(status: ReviewStatus): {
  label: string;
  cls: string;
} {
  switch (status) {
    case "approved":
      return {
        label: "Confirmado",
        cls: "bg-brand-50 text-brand-800 border border-brand-200",
      };
    case "reclassified":
      return {
        label: "Tipo ajustado",
        cls: "bg-sky-50 text-sky-800 border border-sky-200",
      };
    case "false_positive":
      return {
        label: "Descartado",
        cls: "bg-stone-100 text-stone-600 border border-stone-200",
      };
    default:
      return {
        label: "Para conferir",
        cls: "bg-amber-50 text-amber-800 border border-amber-200",
      };
  }
}

export function getIrisStatusCopy(
  loadedOnnx: LoadedOnnxSessionInfo | null,
  hostedProgress: HostedLoadProgress | null,
  remoteEndpointUrl: string
): {
  state: "ready" | "loading" | "standby";
  shortLabel: string;
  bannerMessage: string;
  percent: number;
} {
  if (loadedOnnx || remoteEndpointUrl) {
    return {
      state: "ready",
      shortLabel: "Íris pronta",
      bannerMessage:
        "A Íris está pronta para analisar suas fotos aqui mesmo, sem precisar instalar ou baixar nada.",
      percent: 100,
    };
  }
  if (
    hostedProgress &&
    (hostedProgress.stage === "checking" ||
      hostedProgress.stage === "downloading" ||
      hostedProgress.stage === "initializing")
  ) {
    const stageText =
      hostedProgress.stage === "initializing"
        ? "Quase lá — ativando o olhar da Íris neste dispositivo…"
        : `Preparando a Íris automaticamente (${hostedProgress.percent}%)…`;
    return {
      state: "loading",
      shortLabel: `Preparando a Íris · ${hostedProgress.percent}%`,
      bannerMessage: stageText,
      percent: hostedProgress.percent,
    };
  }
  return {
    state: "standby",
    shortLabel: "Modo rápido",
    bannerMessage:
      "A Íris está em modo de análise rápida. Você já pode enviar fotos normalmente ou ativar a análise completa nas opções.",
    percent: 0,
  };
}

export const LOCATION_PRESETS: Array<{
  label: string;
  spaceName: string;
  storey: string;
  ifcGuid: string;
}> = [
  {
    label: "Parede interna",
    spaceName: "Parede da Sala",
    storey: "Térreo",
    ifcGuid: "5eWcjxC0h0iR1zNmS2oP4J",
  },
  {
    label: "Fachada externa",
    spaceName: "Parede Fachada Norte",
    storey: "Térreo",
    ifcGuid: "5eWcjxC0h0iR1zNmS2oP4J",
  },
  {
    label: "Pilar ou Viga",
    spaceName: "Pilar P14",
    storey: "Subsolo 1",
    ifcGuid: "3cUahvA8f8gP9xLkQ0mN1B",
  },
  {
    label: "Teto ou Laje",
    spaceName: "Teto / Laje Superior",
    storey: "1º Andar",
    ifcGuid: "1aBcdE2f3gH4iJkL5mN6oP",
  },
  {
    label: "Piso ou Azulejo",
    spaceName: "Piso / Revestimento",
    storey: "Térreo",
    ifcGuid: "7qRstU8v9wX0yZaB1cD2eF",
  },
  {
    label: "Banheiro / Cozinha",
    spaceName: "Área Molhada / Box",
    storey: "1º Andar",
    ifcGuid: "9gHijK0l1mN2oPqR3sT4uV",
  },
];
