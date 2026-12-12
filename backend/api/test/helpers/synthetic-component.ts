/**
 * One internally consistent synthetic component for generation tests: a single identity and
 * revision, compact geometry, the documented SIG terminal seated in the PCB's plated hole, two
 * distinct manufacturer images that draw that same board, a product page that documents the pin,
 * and pin-mapping readings that cite exactly those images. Nothing here describes a real product.
 */
import { createCanvas } from "@napi-rs/canvas";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const SYNTHETIC_REVISION = "A";
/** Plated through-hole of the PCB (mm, board frame); SIG is seated in it. */
const HOLE = { x: -18, z: -11 };
const BOARD = { width: 45, depth: 30 };

export const geminiText = (value: unknown) => ({ text: JSON.stringify(value), candidates: [{ finishReason: "STOP" }] });
const sha256 = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");

/** Compact description with a build plan; SIG cites the product page (source `pageSource`: after any documents). */
export function syntheticGeometry(pageSource = 0) {
  const raw = JSON.parse(readFileSync(resolve("test/fixtures/compact-rich-geometry.json"), "utf8").replace(/^﻿/, ""));
  raw.revision = SYNTHETIC_REVISION;
  raw.pins = [{ number: 1, name: "SIG", kind: "digital", function: "Signal", source: pageSource, position: [HOLE.x, 1, HOLE.z], size: [0.6, 3, 0.6], shape: "cylinder", terminalType: "header-pin", exit: "-y" }];
  raw.buildPlan = [{ builder: "pcb", part: 0 }, { builder: "chip", part: 1 }, { builder: "lead", part: 2 }, { builder: "smd", part: 3, count: 3, step: [3, 0, 0] }, { builder: "femaleHeader", part: 4 }];
  return raw;
}

/** Top-view image of the synthetic board (10 px per mm): a photograph or a pinout drawing. */
function boardImage(name: string, style: "photo" | "pinout") {
  const scale = 10, canvas = createCanvas(BOARD.width * scale + 40, BOARD.depth * scale + 70), g = canvas.getContext("2d");
  const x = (mm: number) => 20 + (mm + BOARD.width / 2) * scale, y = (mm: number) => 50 + (mm + BOARD.depth / 2) * scale;
  g.fillStyle = style === "photo" ? "#d9d4c7" : "#ffffff"; g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = "#111111"; g.font = "16px sans-serif"; g.fillText(`${name} rev ${SYNTHETIC_REVISION} (${style})`, 20, 28);
  g.fillStyle = style === "photo" ? "#1f6b3a" : "#ffffff"; g.strokeStyle = "#111111"; g.lineWidth = 2;
  g.fillRect(x(-BOARD.width / 2), y(-BOARD.depth / 2), BOARD.width * scale, BOARD.depth * scale);
  g.strokeRect(x(-BOARD.width / 2), y(-BOARD.depth / 2), BOARD.width * scale, BOARD.depth * scale);
  g.beginPath(); g.arc(x(HOLE.x), y(HOLE.z), 15, 0, Math.PI * 2); g.fillStyle = "#c9a227"; g.fill(); g.stroke();
  g.fillStyle = style === "photo" ? "#ffffff" : "#111111"; g.font = "bold 18px sans-serif"; g.fillText("SIG", x(HOLE.x) + 20, y(HOLE.z) + 6);
  return canvas.toBuffer("image/png");
}

/** Evidence content: any given documents first, then the page that documents SIG, then two images of the same board and revision. */
export function syntheticEvidence(name: string, documents: { url: string; title: string; format: "PDF"; data: string }[] = []) {
  const images = (["photo", "pinout"] as const).map(style => boardImage(name, style));
  return {
    images,
    evidence: {
      documents,
      pages: [{ url: "https://example.test/product", title: `${name} product page`, text: `${name} revision ${SYNTHETIC_REVISION}. Pinout: SIG signal output on the plated through-hole.`, tier: "manufacturer" as const }],
      images: images.map((bytes, k) => ({ url: `https://example.test/${k ? "pinout" : "photo"}.png`, mimeType: "image/png", tier: "manufacturer" as const, data: bytes.toString("base64"), sha256: sha256(bytes) })),
    },
  };
}

/** One independent reading: both images (sources `firstImage`, `firstImage + 1`) show SIG at the PCB's plated hole (part 0, hole 0). */
export function pinMappingReading(name: string, images: Buffer[], firstImage = 1) {
  return geminiText({
    product: name,
    revision: SYNTHETIC_REVISION,
    observations: images.map((bytes, k) => ({ method: "image", sourceIndex: firstImage + k, imageSha256: sha256(bytes), product: name, revision: SYNTHETIC_REVISION, region: [0.02, 0.1, 0.15, 0.15], view: "top", imageUp: "-z", order: "left-to-right", part: 0, holes: [0], labels: ["SIG"] })),
  });
}

/** A reading of evidence that shows no legible terminal labels. */
export const illegibleReading = (name: string) => geminiText({ product: name, revision: SYNTHETIC_REVISION, observations: [] });

/**
 * Provider stub for one synthetic component, answered by stage: the extraction, two independent pin-mapping
 * readings of its manufacturer images, and a visual review that cannot be completed, so publication degrades
 * to a labelled partial model whose SIG terminal is enabled only through the corroborated mapping.
 */
export function syntheticProvider(name: string, images: Buffer[], extraction: unknown, documents: { url: string }[] = []) {
  const stages = { extraction: 0, mapping: 0, review: 0 };
  const generateContent = jest.fn(async (request: any) => {
    const system = String(request?.config?.systemInstruction ?? "");
    if (system.includes("which documented terminal sits at which physical contact")) { stages.mapping++; return pinMappingReading(name, images, documents.length + 1); }
    if (system.includes("Independently compare the generated screenshots")) { stages.review++; return { text: "{unavailable", candidates: [{ finishReason: "STOP" }] }; }
    stages.extraction++;
    const retrieved = documents.map(document => ({ urlRetrievalStatus: "URL_RETRIEVAL_STATUS_SUCCESS", retrievedUrl: document.url }));
    return { text: JSON.stringify(extraction), candidates: [{ finishReason: "STOP", ...(retrieved.length ? { urlContextMetadata: { urlMetadata: retrieved } } : {}) }] };
  });
  return { generateContent, stages };
}
