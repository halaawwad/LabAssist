import { analyzeCircuit, type Model } from "../../../../../backend/api/src/circuit-advisory/engine";
import { DEFAULT_KNOWLEDGE } from "../../../../../backend/api/src/circuit-advisory/knowledge-data";
import type { AnalysisConditions } from "../../../../../backend/api/src/circuit-advisory/conditions";
import type { ArchiveData } from "../../../../../shared/contracts/circuits";
import type { WiringLanguage } from "../../../../../shared/contracts/circuit-advisory";
self.onmessage = (
  event: MessageEvent<{
    key: string;
    language: WiringLanguage;
    data: ArchiveData;
    models: Model[];
    conditions: AnalysisConditions;
    knowledge?: typeof DEFAULT_KNOWLEDGE;
  }>,
) => {
  const { key, language, data, models, conditions, knowledge } = event.data;
  try {
    const review = analyzeCircuit(
      data,
      models,
      language,
      {},
      "",
      true,
      knowledge ?? DEFAULT_KNOWLEDGE,
      conditions,
    );
    self.postMessage({ key, language, review });
  } catch {
    self.postMessage({
      key,
      language,
      error:
        "Local full analysis requires complete catalog mappings and consistent operating modes.",
    });
  }
};
