"use client";

import JSZip from "jszip";
import type { ClientAnalysisResult } from "./visionClient";

const DB_NAME = "dl_bim_field_v1";
const DB_VERSION = 1;
const STORE_PENDING = "pending_uploads";
const STORE_ORIGINALS = "raw_originals_4k";

export interface OfflinePendingUpload {
  id: string;
  inspectionId: string | null;
  siteId: string;
  filename: string;
  analysis: ClientAnalysisResult;
  bimMeta: {
    ifcElementGuid?: string;
    storey?: string;
    spaceName?: string;
  };
  capturedAt: string;
}

export interface Original4kRecord {
  imageId: string;
  siteId: string;
  inspectionTitle: string;
  filename: string;
  width: number;
  height: number;
  sizeBytes: number;
  mimeType: string;
  ifcElementGuid: string;
  storey: string;
  spaceName: string;
  capturedAt: string;
  blob: Blob;
}

export type Original4kMeta = Omit<Original4kRecord, "blob">;

function openFieldDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === "undefined") {
      reject(new Error("IndexedDB indisponível neste navegador."));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_PENDING)) {
        db.createObjectStore(STORE_PENDING, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORE_ORIGINALS)) {
        db.createObjectStore(STORE_ORIGINALS, { keyPath: "imageId" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error("Falha ao abrir banco offline IndexedDB."));
  });
}

export async function enqueueOfflinePhoto(item: OfflinePendingUpload): Promise<void> {
  const db = await openFieldDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING, "readwrite");
    tx.objectStore(STORE_PENDING).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function listOfflinePhotos(): Promise<OfflinePendingUpload[]> {
  try {
    const db = await openFieldDb();
    return await new Promise<OfflinePendingUpload[]>((resolve, reject) => {
      const tx = db.transaction(STORE_PENDING, "readonly");
      const req = tx.objectStore(STORE_PENDING).getAll();
      req.onsuccess = () => resolve((req.result as OfflinePendingUpload[]) || []);
      req.onerror = () => reject(req.error);
    });
  } catch {
    return [];
  }
}

export async function removeOfflinePhoto(id: string): Promise<void> {
  const db = await openFieldDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_PENDING, "readwrite");
    tx.objectStore(STORE_PENDING).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function saveOriginal4kPhoto(record: Original4kRecord): Promise<void> {
  try {
    const db = await openFieldDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_ORIGINALS, "readwrite");
      tx.objectStore(STORE_ORIGINALS).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // Armazenamento 4K local é best-effort caso cota do navegador esteja cheia
  }
}

export async function listOriginal4kMetas(): Promise<Original4kMeta[]> {
  try {
    const db = await openFieldDb();
    const all = await new Promise<Original4kRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_ORIGINALS, "readonly");
      const req = tx.objectStore(STORE_ORIGINALS).getAll();
      req.onsuccess = () => resolve((req.result as Original4kRecord[]) || []);
      req.onerror = () => reject(req.error);
    });
    return all
      .map((rec) => ({
        imageId: rec.imageId,
        siteId: rec.siteId,
        inspectionTitle: rec.inspectionTitle,
        filename: rec.filename,
        width: rec.width,
        height: rec.height,
        sizeBytes: rec.sizeBytes,
        mimeType: rec.mimeType,
        ifcElementGuid: rec.ifcElementGuid,
        storey: rec.storey,
        spaceName: rec.spaceName,
        capturedAt: rec.capturedAt,
      }))
      .sort((a, b) => b.capturedAt.localeCompare(a.capturedAt));
  } catch {
    return [];
  }
}

export async function exportOriginals4kZip(): Promise<{ count: number; totalMb: number }> {
  const db = await openFieldDb();
  const all = await new Promise<Original4kRecord[]>((resolve, reject) => {
    const tx = db.transaction(STORE_ORIGINALS, "readonly");
    const req = tx.objectStore(STORE_ORIGINALS).getAll();
    req.onsuccess = () => resolve((req.result as Original4kRecord[]) || []);
    req.onerror = () => reject(req.error);
  });

  if (all.length === 0) return { count: 0, totalMb: 0 };

  const zip = new JSZip();
  const imgsFolder = zip.folder("originals_4k");
  const manifest: Array<Record<string, unknown>> = [];
  let totalBytes = 0;

  for (const rec of all) {
    const safeSite = rec.siteId.replace(/[^a-zA-Z0-9_-]/g, "_");
    const safeName = `${safeSite}_${rec.imageId}_${rec.filename.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    imgsFolder?.file(safeName, rec.blob);
    totalBytes += rec.sizeBytes;
    manifest.push({
      file_name: safeName,
      image_id: rec.imageId,
      site_id: rec.siteId,
      inspection_title: rec.inspectionTitle,
      width: rec.width,
      height: rec.height,
      size_bytes: rec.sizeBytes,
      sahi_recommended: Math.max(rec.width, rec.height) > 1280,
      ifc_element_guid: rec.ifcElementGuid,
      storey: rec.storey,
      space_name: rec.spaceName,
      captured_at: rec.capturedAt,
    });
  }

  zip.file("manifest_4k.json", JSON.stringify(manifest, null, 2));
  zip.file(
    "README_GOOGLE_DRIVE.txt",
    [
      "Deep Learning BIM — Pacote de Fotos Originais 4K / Drone (Sem Perda)",
      "Destino oficial no Google Drive (5 TB):",
      "  MyDrive/deep-learning-bim/01_raw_sources/proprietary_batches/",
      "",
      "Imagens com dimensão > 1280px são fatiadas automaticamente via SAHI (672x672, overlap 20%)",
      "no pipeline ml/training/sahi_tiler.py para preservar fissuras submilimétricas.",
    ].join("\n")
  );

  const blob = await zip.generateAsync({ type: "blob" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `originais_4k_drive_${new Date().toISOString().slice(0, 10)}.zip`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return { count: all.length, totalMb: Number((totalBytes / (1024 * 1024)).toFixed(2)) };
}

export async function clearOriginal4kVault(): Promise<void> {
  const db = await openFieldDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_ORIGINALS, "readwrite");
    tx.objectStore(STORE_ORIGINALS).clear();
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}
