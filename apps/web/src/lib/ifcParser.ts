export type BimElementKind = "IFCCOLUMN" | "IFCBEAM" | "IFCSLAB" | "IFCWALL" | "IFCWINDOW" | "IFCROOF";

export interface BimElement3D {
  guid: string;
  name: string;
  ifcType: BimElementKind;
  storey: string;
  position: [number, number, number]; // x, y, z (metros)
  size: [number, number, number]; // width, height, depth (metros)
}

export interface ParsedIfcModel {
  projectName: string;
  projectGuid: string;
  storeys: string[];
  elements: BimElement3D[];
  source: "demo" | "uploaded_ifc";
}

export function createDemoBimModel(): ParsedIfcModel {
  const elements: BimElement3D[] = [
    // Lajes
    {
      guid: "1A9kL2mN4pQ6rS8tU0vW1X",
      name: "Laje Piso Subsolo 1",
      ifcType: "IFCSLAB",
      storey: "Subsolo 1",
      position: [0, 0.12, 0],
      size: [14, 0.24, 10],
    },
    {
      guid: "2B8jK3lM5nO7pQ9rS1tU2Y",
      name: "Laje Térreo (L01)",
      ifcType: "IFCSLAB",
      storey: "Térreo",
      position: [0, 3.4, 0],
      size: [14, 0.24, 10],
    },
    {
      guid: "9Z7yX5wV3uT1sR9qP7oN5M",
      name: "Laje Cobertura (L02)",
      ifcType: "IFCSLAB",
      storey: "1º Pavimento",
      position: [0, 6.7, 0],
      size: [14, 0.24, 10],
    },

    // Pilares Subsolo 1 (incluindo Pilar P14 com o GUID usado nos testes!)
    {
      guid: "3cUahvA8f8gP9xLkQ0mN1B",
      name: "Pilar P14",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [-5.2, 1.75, -3.4],
      size: [0.55, 3.1, 0.55],
    },
    {
      guid: "3cUahvA8f8gP9xLkQ0mN2C",
      name: "Pilar P15",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [0, 1.75, -3.4],
      size: [0.55, 3.1, 0.55],
    },
    {
      guid: "3cUahvA8f8gP9xLkQ0mN3D",
      name: "Pilar P16",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [5.2, 1.75, -3.4],
      size: [0.55, 3.1, 0.55],
    },
    {
      guid: "3cUahvA8f8gP9xLkQ0mN4E",
      name: "Pilar P21",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [-5.2, 1.75, 3.4],
      size: [0.55, 3.1, 0.55],
    },
    {
      guid: "3cUahvA8f8gP9xLkQ0mN5F",
      name: "Pilar P22",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [0, 1.75, 3.4],
      size: [0.55, 3.1, 0.55],
    },
    {
      guid: "3cUahvA8f8gP9xLkQ0mN6G",
      name: "Pilar P23",
      ifcType: "IFCCOLUMN",
      storey: "Subsolo 1",
      position: [5.2, 1.75, 3.4],
      size: [0.55, 3.1, 0.55],
    },

    // Vigas Subsolo 1
    {
      guid: "4dVbiwB9g9hQ0yMlR1nO2H",
      name: "Viga V04 (Eixo Norte)",
      ifcType: "IFCBEAM",
      storey: "Subsolo 1",
      position: [0, 3.05, -3.4],
      size: [11.0, 0.55, 0.35],
    },
    {
      guid: "4dVbiwB9g9hQ0yMlR1nO3I",
      name: "Viga V08 (Eixo Sul)",
      ifcType: "IFCBEAM",
      storey: "Subsolo 1",
      position: [0, 3.05, 3.4],
      size: [11.0, 0.55, 0.35],
    },

    // Paredes de Vedação / Fachada (Térreo)
    {
      guid: "5eWcjxC0h0iR1zNmS2oP4J",
      name: "Parede Fachada Norte",
      ifcType: "IFCWALL",
      storey: "Térreo",
      position: [0, 5.05, -4.6],
      size: [13.2, 3.05, 0.25],
    },
    {
      guid: "5eWcjxC0h0iR1zNmS2oP5K",
      name: "Parede Fachada Oeste",
      ifcType: "IFCWALL",
      storey: "Térreo",
      position: [-6.6, 5.05, 0],
      size: [0.25, 3.05, 9.2],
    },
    {
      guid: "5eWcjxC0h0iR1zNmS2oP6L",
      name: "Parede Interna Hall",
      ifcType: "IFCWALL",
      storey: "Térreo",
      position: [2.2, 5.05, 0.5],
      size: [0.2, 3.05, 6.2],
    },

    // Pilares Térreo
    {
      guid: "6fXdkyD1i1jS2aOnT3pQ7M",
      name: "Pilar P14 (Térreo)",
      ifcType: "IFCCOLUMN",
      storey: "Térreo",
      position: [-5.2, 5.05, -3.4],
      size: [0.5, 3.05, 0.5],
    },
    {
      guid: "6fXdkyD1i1jS2aOnT3pQ8N",
      name: "Pilar P16 (Térreo)",
      ifcType: "IFCCOLUMN",
      storey: "Térreo",
      position: [5.2, 5.05, -3.4],
      size: [0.5, 3.05, 0.5],
    },
    {
      guid: "6fXdkyD1i1jS2aOnT3pQ9O",
      name: "Pilar P23 (Térreo)",
      ifcType: "IFCCOLUMN",
      storey: "Térreo",
      position: [5.2, 5.05, 3.4],
      size: [0.5, 3.05, 0.5],
    },
  ];

  return {
    projectName: "TorreA_Estrutural.ifc (Modelo BIM Demonstrativo)",
    projectGuid: "2O2Fr$t4X7Zf8NOew3FNr2",
    storeys: ["Subsolo 1", "Térreo", "1º Pavimento"],
    elements,
    source: "demo",
  };
}

function unquoteStep(token: string | undefined): string {
  if (!token) return "";
  const trimmed = token.trim();
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replace(/''/g, "'");
  }
  return trimmed === "$" ? "" : trimmed;
}

/**
 * Parser nativo de arquivos IFC STEP (ISO-10303-21) no navegador.
 * Extrai IFCPROJECT, IFCBUILDINGSTOREY, relações espaciais e elementos construtivos
 * com seus GlobalId (GUID) reais para navegação 3D e vínculo direto às patologias.
 */
export function parseIfcStepFile(ifcText: string, filename: string): ParsedIfcModel {
  const lines = ifcText.replace(/\r\n/g, "\n").split(";\n");
  let projectName = filename;
  let projectGuid = "UNKNOWN_IFC_PROJECT";

  const storeysByRef = new Map<string, string>();
  const elementToStorey = new Map<string, string>();
  const rawElements: Array<{ ref: string; guid: string; name: string; kind: BimElementKind }> = [];

  const supported: Record<string, BimElementKind> = {
    IFCCOLUMN: "IFCCOLUMN",
    IFCBEAM: "IFCBEAM",
    IFCSLAB: "IFCSLAB",
    IFCWALL: "IFCWALL",
    IFCWALLSTANDARDCASE: "IFCWALL",
    IFCWINDOW: "IFCWINDOW",
    IFCROOF: "IFCROOF",
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line.startsWith("#")) continue;
    const match = line.match(/^(#\d+)\s*=\s*([A-Z0-9_]+)\s*\(([\s\S]*)\)\s*;?$/i);
    if (!match) continue;
    const [, ref, entityRaw, argsStr] = match;
    const entity = entityRaw.toUpperCase();

    if (entity === "IFCPROJECT") {
      const parts = argsStr.split(",");
      projectGuid = unquoteStep(parts[0]) || projectGuid;
      projectName = unquoteStep(parts[2]) || filename;
    } else if (entity === "IFCBUILDINGSTOREY") {
      const parts = argsStr.split(",");
      const sName = unquoteStep(parts[2]) || `Pavimento ${storeysByRef.size + 1}`;
      storeysByRef.set(ref, sName);
    } else if (entity === "IFCRELCONTAINEDINSPATIALSTRUCTURE") {
      // #id=IFCRELCONTAINEDINSPATIALSTRUCTURE(..., (#e1,#e2), #storey);
      const listMatch = argsStr.match(/\(([^()]*)\)\s*,\s*(#\d+)\s*$/);
      if (listMatch) {
        const refs = listMatch[1].match(/#\d+/g) ?? [];
        const storeyRef = listMatch[2];
        for (const elRef of refs) {
          elementToStorey.set(elRef, storeyRef);
        }
      }
    } else if (entity in supported) {
      const parts = argsStr.split(",");
      const guid = unquoteStep(parts[0]);
      const name = unquoteStep(parts[2]) || `${supported[entity]} ${ref}`;
      if (guid) {
        rawElements.push({ ref, guid, name, kind: supported[entity] });
      }
    }
  }

  if (rawElements.length === 0) {
    // Se o arquivo não continha entidades estruturais reconhecíveis, mantém demo com nome do arquivo
    const fallback = createDemoBimModel();
    return { ...fallback, projectName: `${filename} (sem entidades 3D — exibindo demo)` };
  }

  const storeyNames = Array.from(new Set(storeysByRef.values()));
  if (storeyNames.length === 0) storeyNames.push("Pavimento 1");
  const storeyIndexMap = new Map<string, number>();
  storeyNames.forEach((s, idx) => storeyIndexMap.set(s, idx));

  const perStoreyCount = new Map<number, number>();
  const elements: BimElement3D[] = rawElements.slice(0, 180).map((el) => {
    const sRef = elementToStorey.get(el.ref);
    const storey = (sRef && storeysByRef.get(sRef)) || storeyNames[0];
    const sIdx = storeyIndexMap.get(storey) ?? 0;
    const localIdx = perStoreyCount.get(sIdx) ?? 0;
    perStoreyCount.set(sIdx, localIdx + 1);

    const baseY = sIdx * 3.4;
    const col = localIdx % 5;
    const row = Math.floor(localIdx / 5);
    const x = (col - 2) * 3.0;
    const z = (row - 1.5) * 3.0;

    if (el.kind === "IFCSLAB" || el.kind === "IFCROOF") {
      return {
        guid: el.guid,
        name: el.name,
        ifcType: el.kind,
        storey,
        position: [0, baseY + 0.12, 0],
        size: [15, 0.24, 11],
      };
    }
    if (el.kind === "IFCCOLUMN") {
      return {
        guid: el.guid,
        name: el.name,
        ifcType: el.kind,
        storey,
        position: [x, baseY + 1.65, z],
        size: [0.55, 3.1, 0.55],
      };
    }
    if (el.kind === "IFCBEAM") {
      return {
        guid: el.guid,
        name: el.name,
        ifcType: el.kind,
        storey,
        position: [x, baseY + 3.0, z],
        size: [2.8, 0.48, 0.35],
      };
    }
    return {
      guid: el.guid,
      name: el.name,
      ifcType: el.kind,
      storey,
      position: [x, baseY + 1.65, z],
      size: [2.6, 3.0, 0.24],
    };
  });

  return {
    projectName,
    projectGuid,
    storeys: storeyNames,
    elements,
    source: "uploaded_ifc",
  };
}
