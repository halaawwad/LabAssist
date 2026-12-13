import ssd1306 from './data/wiring-ssd1306-interface.v32.json';
import driver30 from './data/wiring-driver-module.v30.json';
import bipolar29 from './data/wiring-bipolar-motor.v29.json';
import revision28 from './data/wiring-identity-buzzer.v28.json';
import nrf from './data/wiring-nrf-profile.v27.json';
import learnedNrf from './data/wiring-learned-nrf.v27.json';
import ports from './data/wiring-port-current.v26.json';
import esp from './data/wiring-esp01s-model.v25.json';
import ledBinding from './data/wiring-led-binding.v25.json';
import modules from './data/wiring-module-models.v24.json';
import activated from './data/wiring-activated-models.v22.json';
import localReuse from './data/wiring-local-reuse.v21.json';
import learnedLm35 from './data/wiring-learned-lm35.v21.json';
import sourceModels from './data/wiring-source-models.v20.json';
import reviewedVirtual from './data/wiring-verified-virtual-models.v19.json';
import operating from "./data/wiring-operating-models.v18.json";
import inference from "./data/wiring-inference.v17.json";
import staticModels from "./data/wiring-atlas-models.v16.json";
import atlas from "./data/wiring-atlas-profiles.v15.json";
import extension from "./data/wiring-connections.v13.json";
import controllers from "./data/wiring-controller-capabilities.v14.json";
import type { WiringKnowledge } from "./knowledge-types";
/** Read projection over immutable releases; candidate/virtual information is never physical certification. */
export function withConnectionKnowledge(base: WiringKnowledge): WiringKnowledge {
 const reviewedProfiles=[...reviewedVirtual.profiles,...sourceModels.profiles,...localReuse.profiles,...activated.profiles,...modules.profiles,...esp.profiles,...ledBinding.profiles,...nrf.profiles,...revision28.profiles,...bipolar29.profiles,...driver30.profiles,...ssd1306.profiles].map(p=>p.id==='nordic-nrf24l01-nonplus-v2'?{...p,automaticVirtualDefault:false,activeBindingRelease:revision28.version}:p);

  const additions = [...ssd1306.evidence,
    ...extension.evidence,
    ...ports.evidence,
    ...learnedNrf.evidence,
    ...revision28.evidence,...bipolar29.evidence,...driver30.evidence,
    ...controllers.evidence,
    ...atlas.evidence,
    ...staticModels.evidence,
    ...inference.evidence,
    ...operating.evidence,
    ...reviewedVirtual.evidence,
    ...sourceModels.evidence,
    ...localReuse.evidence,
    ...activated.evidence,
    ...modules.evidence,
    ...esp.evidence,
    ...ledBinding.evidence,
    ...learnedLm35.evidence,
  ];
  return {
    ...base,
    facts: [
      ...base.facts.map(f=>{const binding=ledBinding.factBindings.find(b=>b.factId===f.id&&b.model===f.model);if(!binding)return f;if(Object.entries(binding.expected).some(([key,value])=>f[key]!==value))throw Error('Existing fact differs from reviewed identity binding');return{...f,variant:binding.variant,verificationStatus:'source_reviewed_virtual_model',activeBindingRelease:ledBinding.version,evidenceIds:[...new Set([...f.evidenceIds,binding.evidenceId])],conditions:[...new Set([...(f.conditions??[]),...binding.conditions])],sourceReferences:[...(f.sourceReferences??[]).filter(r=>r.evidenceId!==binding.evidenceId),binding.sourceReference]};}),
      ...reviewedVirtual.facts,
      ...sourceModels.facts,
      ...localReuse.facts,
      ...activated.facts,
      ...modules.facts,
      ...esp.facts,
      ...learnedNrf.facts,
      ...revision28.facts,...bipolar29.facts,...driver30.facts,
      ...learnedLm35.facts,
      ...inference.facts.filter((f) => !base.facts.some((old) => old.id === f.id)),
    ],
    moduleProfiles: [...modules.profiles,...esp.profiles,...revision28.profiles.filter(p=>p.model==='buzzer'),...bipolar29.profiles,...driver30.profiles],
    virtualComponentProfiles: atlas.profiles,
    verifiedVirtualProfiles: reviewedProfiles,
    staticModelPresets: staticModels.presets,
    electricalVariants: [...new Map([
      ...((base["electricalVariants"] ?? []) as { id: string; model: string }[]),
      ...staticModels.electricalVariants,
      ...reviewedProfiles.map(p=>({id:p.id,model:p.model,modelVersion:p.modelVersion,verificationStatus:"documented_selected_variant",physicalSpecimenVerified:false})),
    ].map(v=>[v.model+':'+v.id+':'+('modelVersion' in v?v.modelVersion:1),v])).values()],
    identityAliases: atlas.identityAliases,
    evidence: [...ssd1306.evidence,
      ...base.evidence,
      ...additions.filter((e) => !base.evidence.some((old) => old.id === e.id)),
    ],
    rules: [
      ...base.rules,
      ...[...extension.rules, ...controllers.rules].filter(
        (r) => !base.rules.some((old) => old.id === r.id),
      ),
    ],
  };
}
export const virtualControllerProfiles = controllers.virtualControllerProfiles;
const stringMap = (value: Record<string, string | undefined>) =>
  Object.fromEntries(
    Object.entries(value).filter(
      (entry): entry is [string, string] => typeof entry[1] === "string",
    ),
  );
export function withVirtualControllerCapabilities(base: WiringKnowledge): WiringKnowledge {
  if (!base.componentSpecs) return base;
  return {
    ...base,
    componentSpecs: base.componentSpecs.map((spec) => {
      const profile = virtualControllerProfiles.find((p) => p.model === spec.model);
      return profile
        ? {
            ...spec,
            ...(spec.model === "raspberry-pi-4"
              ? {
                  identityConflict: false,
                  componentRevision:
                    "Virtual shared 40-pin header; legacy ID preserved; physical model not certified",
                }
              : {}),
            capabilities: {
              ...profile.capabilities,
              i2c: stringMap(profile.capabilities.i2c),
              spi: stringMap(profile.capabilities.spi),
              uart: stringMap(profile.capabilities.uart),
            },
            evidenceIds: [...new Set([...spec.evidenceIds, ...profile.evidenceIds])],
            conditions: [
              ...new Set([
                ...spec.conditions,
                profile.variant + "; virtual capability mapping only",
              ]),
            ],
            knownLimitations: [
              ...new Set([
                ...spec.knownLimitations,
                "Physical revision, power capacity, firmware and ADC input range remain unresolved.",
              ]),
            ],
          }
        : spec;
    }),
  };
}
