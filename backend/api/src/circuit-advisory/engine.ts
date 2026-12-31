import {moduleElectricalChecks} from './module-checks';
import {isWiringGuidance} from './finding-status';
import {resolveModuleDefaults,isolatedModuleTerminal,resolvedModule} from './module-models';
import {learnedFactChecks} from './rag/learned-checks';
import {operatingStateChecks} from './operating-state-checks';
import {atlasRemediationChecks} from './atlas-remediation';
import {withVirtualControllerCapabilities} from './connection-knowledge';
import {applyReviewedVirtualDefaults,reviewedVirtualChecks} from './reviewed-virtual-models';
import {groupElectricalFindings} from "./diagnostic-groups";
import {connectionIntelligence} from "./connection-intelligence";
import {RUNTIME_RELEASE} from "./runtime-release";
import {dcChecks} from "./dc-checks";
import {inferVirtualInputs} from "./inference";
import { functionalChecks, FUNCTIONAL_EVIDENCE } from "./functional-checks";
import ELECTRICAL_LAB_POLICY from "./data/electrical-lab-policy.json";
import { expandedChecks } from "./expanded-checks";
import { EXPANDED_COPY } from "./expanded-copy";
import type { AnalysisConditions } from "./conditions";
import { buildCircuitGraph } from "./graph";
import { sha256 } from "@noble/hashes/sha256";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils";
import type { ArchiveData } from "../../../../shared/contracts/circuits";
import type {
  PinRoles,
  WiringLanguage,
  WiringFinding,
  WiringReview,
  WiringCorrection,
} from "../../../../shared/contracts/circuit-advisory";
import { retrieveEvidence } from "./knowledge";
import { DEFAULT_KNOWLEDGE, numberFact, type WiringKnowledge } from "./knowledge-data";
export const ENGINE_VERSION = "net-evidence-v27-construction-r1";
export type Model = {
  id: string;
  version: number;
  definition: { pins?: { name: string; kind: string; dir?: string; internalNet?: string }[] };
  pins: {
    index: number;
    name: string;
    kind: string;
    direction: string;
    connector?: string;
    voltage?: number;
  }[];
};
export function stable(value: unknown): string {
  return Array.isArray(value)
    ? "[" + value.map(stable).join(",") + "]"
    : value && typeof value === "object"
      ? "{" +
        Object.keys(value)
          .sort()
          .map((k) => JSON.stringify(k) + ":" + stable((value as Record<string, unknown>)[k]))
          .join(",") +
        "}"
      : (JSON.stringify(value) ?? "null");
}
const hash = (v: unknown) => bytesToHex(sha256(utf8ToBytes(stable(v))));
const immutableKnowledgeHashes = new WeakMap<object, string>();
function knowledgeHash(k: WiringKnowledge) {
  if (!Object.isFrozen(k)) return hash(k);
  let h = immutableKnowledgeHashes.get(k);
  if (!h) {
    h = hash(k);
    immutableKnowledgeHashes.set(k, h);
  }
  return h;
}
export function electricalFingerprint(
  data: ArchiveData,
  models: Model[],
  roles: PinRoles = {},
  knowledge: WiringKnowledge = DEFAULT_KNOWLEDGE,
  conditions: AnalysisConditions = {},
) {
  return hash({
    engine: ENGINE_VERSION,
    runtime: RUNTIME_RELEASE,
    knowledge: knowledgeHash(knowledge),
    conditions,
    models: [...models].sort((a, b) =>
      (a.id + ":" + a.version).localeCompare(b.id + ":" + b.version),
    ),
    roles,
    parts: data.parts
      .map((p) => ({
        id: p.id,
        type: p.type,
        modelVersion: p.modelVersion ?? 1,
        voltage: p.voltage,
        resistance: p.resistance,
        potentiometerPosition: p.potentiometerPosition,
        enabled: p.enabled,
        moduleSettings: p.moduleSettings,
        electricalVariant: p.electricalVariant,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
    wires: data.wires
      .map((w) => ({
        id: w.id,
        ends: [w.from, w.to].sort((a, b) => stable(a).localeCompare(stable(b))),
        type: w.type ?? "jumper-mm",
        gauge: w.type === "power" ? (w.gauge ?? 22) : undefined,
      }))
      .sort((a, b) => a.id.localeCompare(b.id)),
  });
}
type Text = [string, string, string];
const COPY: Record<string, { title: Text; reason: Text; effect: Text; action: Text }> = {
  ...EXPANDED_COPY,
  CONNECTOR: {
    title: [
      "طرف السلك لا يلائم الموصل",
      "Cable end does not fit the connector",
      "Cable end مش مناسب للـconnector",
    ],
    reason: [
      "نوع الموصل وطرف السلك لا يتطابقان في إصدار القطعة المحدد.",
      "The cable end does not match the connector on the exact component revision.",
      "الـcable end مش مطابق للـconnector بهاد model revision.",
    ],
    effect: [
      "قد لا يوجد اتصال مادي موثوق رغم ظهور خط على الرسم.",
      "A drawn line does not establish a reliable physical connection.",
      "وجود خط بالرسم مش إثبات physical connection.",
    ],
    action: [
      "حدد نوع سلك يناسب الطرفين؛ ثم افحص الكهرباء بشكل مستقل.",
      "Choose a cable fitting both connectors, then check electrical compatibility separately.",
      "اختار wire يناسب الطرفين وبعدين افحص electrical compatibility.",
    ],
  },
  SCOPE: {
    title: [
      "التوصيل خارج نطاق الفحص الحالي",
      "Connection outside current review scope",
      "Connection خارج نطاق الـreview الحالي",
    ],
    reason: [
      "هذا المسار يتضمن أطراف كهرباء الشبكة أو مصدرًا يتجاوز نطاق الجهد الحالي للأداة.",
      "The path includes mains terminals or a source beyond the engine's present voltage scope.",
      "المسار فيه mains terminals أو supply أعلى من voltage scope الحالي للأداة.",
    ],
    effect: [
      "لا تقدم هذه الأداة تحققًا من العزل والحماية لهذا المسار.",
      "This tool does not verify isolation and protection for this path.",
      "الأداة ما بتتحقق من isolation وprotection لهاد المسار.",
    ],
    action: [
      "لا تعتمد مراجعة الجهد المنخفض كتوجيه لهذا المسار؛ يلزم مخطط قدرة وحماية موثق ومراجعة مختصة.",
      "Do not treat a low-voltage review as wiring guidance for this path; use documented power/protection design and qualified review.",
      "ما تعتمد low-voltage review كتوجيه هون؛ لازم power/protection design موثق ومراجعة مختصة.",
    ],
  },

  POWER_PATH: {
    title: [
      "تغذية القطعة غير مثبتة",
      "Component power path not established",
      "الـpower path مش متحقق",
    ],
    reason: [
      "لا يوجد مسار تغذية مكتمل وموثق بالقيم المحددة.",
      "No complete documented supply path is established at the specified values.",
      "ما في supply path كامل وموثق بالقيم المحددة.",
    ],
    effect: [
      "لا يجوز افتراض أن المخارج تعمل أو إصدار حكم مكتمل على الإشارات.",
      "Powered outputs cannot be assumed, and signal checking remains incomplete.",
      "ما بنفترض إن outputs شغالة؛ فحص الـsignals لسه ناقص.",
    ],
    action: [
      "حدد مصدر التغذية والأرضي وحالة المفتاح، وراجع تنظيم المصدر إذا استُخدمت سكة تغذية مباشرة.",
      "Specify the supply, return and switch state; verify regulation if using a direct power rail.",
      "حدد supply وGND وswitch state؛ وتحقق من regulation إذا بتستخدم power rail مباشرة.",
    ],
  },

  EMPTY: {
    title: ["الدارة فارغة", "Empty circuit", "الـcircuit فاضية"],
    reason: [
      "لا توجد قطع لفحصها.",
      "There are no components to inspect.",
      "ما في components للفحص.",
    ],
    effect: [
      "لا توجد نتيجة كهربائية بعد.",
      "No electrical result is available yet.",
      "لسه ما في electrical result.",
    ],
    action: [
      "أضف القطع ومصدر الطاقة بقيمته.",
      "Add components and an explicitly rated supply.",
      "أضف القطع وقيمة الـpower supply.",
    ],
  },
  SOURCE_VALUE: {
    title: ["قيمة مصدر الطاقة ناقصة", "Supply value missing", "قيمة الـsupply ناقصة"],
    reason: [
      "جهد المصدر غير محدد؛ لا يجوز افتراضه.",
      "The source voltage is unspecified; it cannot be assumed.",
      "الـvoltage مش محدد؛ ما بنفترضه.",
    ],
    effect: [
      "لا يمكن التحقق من توافق الجهد.",
      "Voltage compatibility cannot be established.",
      "ما بنقدر نتحقق من voltage compatibility.",
    ],
    action: [
      "حدّد جهد المصدر الحقيقي من إعدادات القطعة.",
      "Set the actual supply voltage in the component properties.",
      "حدد الـvoltage الحقيقي من properties القطعة.",
    ],
  },
  SHORT_SOURCE: {
    title: ["قصر بين قطبي المصدر", "Supply short circuit", "Short circuit بين قطبي المصدر"],
    reason: [
      "القطبان متصلان عبر مسار موصل دون مقاومة محددة.",
      "The supply terminals share a conductive net without a specified resistance.",
      "طرفا الـsupply على نفس conductive net بدون resistance محددة.",
    ],
    effect: [
      "قد يمر تيار كبير وتسخن الأسلاك أو يتلف المصدر.",
      "High current may heat wiring or damage the source.",
      "ممكن يمر current عالي ويسخن السلك أو يتلف الـsupply.",
    ],
    action: [
      "افصل الطاقة وأزل مسار القصر المحدد قبل إعادة الفحص.",
      "Disconnect power and remove the marked shorting path before rechecking.",
      "افصل الـpower وأزل مسار الـshort المحدد وبعدين افحص.",
    ],
  },
  POLARITY: {
    title: [
      "توصيل الموجب بالأرضي",
      "Positive supply connected to ground",
      "الـpositive موصول على GND",
    ],
    reason: [
      "الموجب متصل بطرف أرضي في قطعة أخرى.",
      "The positive source terminal reaches another component's ground pin.",
      "الـPLUS واصل لطرف GND بقطعة ثانية.",
    ],
    effect: [
      "قد تنعكس التغذية أو ينشأ قصر عند اكتمال المسار.",
      "This may reverse the supply or create a short when the circuit closes.",
      "ممكن يصير reverse polarity أو short لما يكمل المسار.",
    ],
    action: [
      "افصل التغذية وراجع الموجب والسالب وأسماء الأطراف المحددة.",
      "Disconnect power and check polarity against the marked pin names.",
      "افصل الـsupply وراجع polarity وأسماء الـpins المحددة.",
    ],
  },
  VOLTAGE: {
    title: [
      "الجهد خارج النطاق الموثق",
      "Voltage outside documented range",
      "الـvoltage خارج الـrange الموثق",
    ],
    reason: [
      "الجهد المحدد لا يطابق النطاق الموثق لهذا الطرف تحديدًا.",
      "The specified voltage is outside the documented range of this exact pin.",
      "قيمة الـvoltage خارج الـrange الخاص بهاد الـpin.",
    ],
    effect: [
      "قد يتعطل التشغيل أو تتضرر القطعة؛ حد اللوحة ليس حد كل طرف.",
      "Operation may fail or the component may be damaged; a board rating is not every pin's rating.",
      "ممكن القطعة ما تشتغل أو تتضرر؛ board rating مش لكل pin.",
    ],
    action: [
      "افصل الطاقة وصحح المصدر أو الطرف وفق الدليل؛ التصحيح المعروض يُفحص أولًا.",
      "Disconnect power and correct the source or endpoint using the cited specification; displayed corrections are rechecked.",
      "افصل الـpower وصحح الـsource أو الـpin حسب الدليل؛ الـfix المعروض مفحوص.",
    ],
  },
  POWER_SIGNAL: {
    title: [
      "مصدر تغذية على طرف إشارة",
      "Supply connected to a signal pin",
      "Power supply على signal pin",
    ],
    reason: [
      "المصدر موصل مباشرة إلى طرف وظيفته إشارة لا مدخل تغذية.",
      "A supply is directly connected to a signal rather than a power-input pin.",
      "الـsupply رايح مباشرة على signal بدل power input.",
    ],
    effect: [
      "قد يُفرض جهد غير مناسب أو تُمنع وظيفة الإشارة.",
      "This can impose an inappropriate voltage or prevent signal operation.",
      "ممكن ينفرض voltage مش مناسب أو تتعطل الـsignal.",
    ],
    action: [
      "راجع وظيفة الطرف في الدليل؛ لا توصل مصدر الطاقة مكان خرج حساس أو إشارة تحكم.",
      "Check the pin function; do not substitute a supply for a sensor output or control signal.",
      "راجع pin function؛ ما تحط supply بدل sensor output أو control signal.",
    ],
  },
  SOURCE_CONFLICT: {
    title: [
      "جمع مصادر جهد على مسار واحد",
      "Sources tied to the same net",
      "أكثر من source على نفس net",
    ],
    reason: [
      "المسار يجمع خرجَي تغذية؛ تساوي الجهد الاسمي لا يثبت جواز جمعهما.",
      "The net joins power outputs; equal nominal voltages do not establish safe parallel operation.",
      "الـnet جامعة power outputs؛ نفس nominal voltage مش دليل إن جمعهن مناسب.",
    ],
    effect: [
      "قد يحدث تيار عكسي بين المصادر أو تعارض في التنظيم.",
      "Backfeed or regulator contention may occur.",
      "ممكن يصير backfeed أو regulator contention.",
    ],
    action: [
      "افصل المصادر المتوازية وحدد مصدرًا أو دائرة عزل موثقة.",
      "Separate the sources and specify one supply or a documented isolation circuit.",
      "افصل الـsources وحدد supply واحدة أو isolation circuit موثقة.",
    ],
  },
  DIRECTION: {
    title: ["تعارض اتجاه الإشارة", "Signal direction conflict", "تعارض signal direction"],
    reason: [
      "خرج موصل بخرج، أو طرف مخصص للإدخال اختير كخرج.",
      "Two outputs are connected, or an input-only pin was assigned as an output.",
      "Output موصول بـoutput، أو input-only pin مختار output.",
    ],
    effect: [
      "قد يتعارض خرجان أو لا تعمل وظيفة الطرف المطلوبة.",
      "Output contention or an unavailable pin function may result.",
      "ممكن يصير output contention أو وظيفة الـpin ما تشتغل.",
    ],
    action: [
      "حدد طرف إدخال مناسبًا مقابل الخرج، وراجع وظيفة الطرف الموثقة.",
      "Use an appropriate input opposite the output and check the documented pin function.",
      "اختار input مقابل الـoutput وراجع pin function الموثقة.",
    ],
  },
  MODE: {
    title: ["دور الطرف غير محدد", "Pin role not specified", "دور الـGPIO مش محدد"],
    reason: [
      "هذا الطرف متعدد الوظائف ولا يمكن استنتاج اتجاهه من السلك.",
      "This multifunction pin's direction cannot be inferred from a wire.",
      "الـpin متعددة الوظائف؛ السلك ما بحدد إذا input أو output.",
    ],
    effect: [
      "فحص تعارض المخارج غير مكتمل لهذا الطرف.",
      "Output-contention checking is incomplete for this pin.",
      "فحص output contention لسه ناقص لهاد الـpin.",
    ],
    action: [
      "وظيفة هذه الإشارة غير محسومة من القطع المتصلة؛ تحقق من الوظيفة المطلوبة والدليل قبل تشغيل الدارة.",
      "The connected components do not establish this signal intent; verify its required function and documented drive behavior before operation.",
      "وظيفة الإشارة لسه غير محسومة؛ تحقق من intended function والدليل قبل التشغيل.",
    ],
  },
  GROUND: {
    title: ["مرجع أرضي غير مكتمل", "Ground reference incomplete", "الـcommon ground ناقص"],
    reason: [
      "لا يوجد مسار أرضي موثق بين القطعة ومصدرها أو طرفَي الإشارة.",
      "No documented ground path joins the component to its supply or signal partner.",
      "ما في GND path بين القطعة والـsupply أو بين طرفَي الـsignal.",
    ],
    effect: [
      "مستوى الإشارة والجهد النسبي غير مضمونين.",
      "Signal levels and relative voltage are not established.",
      "الـsignal level والـrelative voltage مش متحققين.",
    ],
    action: [
      "راجع الأرضي المشترك إذا كانت الواجهة غير معزولة، وحدد أي عزل موجود.",
      "Check the common ground for a non-isolated interface and identify any actual isolation.",
      "راجع common GND للـnon-isolated interface وحدد أي isolation موجود.",
    ],
  },
  I2C: {
    title: ["تبادل طرفَي ناقل البيانات", "I2C lines crossed", "SDA وSCL مقلوبات"],
    reason: [
      "طرف البيانات موصل بطرف الساعة.",
      "The data line is connected to the clock line.",
      "الـdata line موصولة على clock line.",
    ],
    effect: [
      "الاتصال عبر الناقل لن يطابق التوصيل المطلوب.",
      "The bus wiring does not match the required signal roles.",
      "الـbus wiring مش مطابق لوظائف الإشارات.",
    ],
    action: [
      "صِل البيانات بالبيانات والساعة بالساعة بعد التحقق من الجهد.",
      "Connect data to data and clock to clock after checking voltage compatibility.",
      "وصل SDA مع SDA وSCL مع SCL بعد voltage check.",
    ],
  },
  LED: {
    title: [
      "لم تُثبت حماية تيار الصمام",
      "LED current limitation unverified",
      "حماية LED current مش متحققة",
    ],
    reason: [
      "لم توجد مقاومة تسلسلية محددة في مسار الصمام.",
      "No specified series resistor was found in the LED current path.",
      "ما لقينا series resistor محددة بمسار الـLED.",
    ],
    effect: [
      "قد يتجاوز التيار حد الصمام أو طرف التحكم.",
      "Current may exceed the LED or controller-pin limit.",
      "ممكن الـcurrent يتجاوز حد الـLED أو GPIO.",
    ],
    action: [
      "أضف مقاومة مناسبة؛ تحديد قيمتها يحتاج جهد المصدر وهبوط الصمام والتيار وقدرة المقاومة.",
      "Specify a suitable resistor using source voltage, LED forward voltage, current and resistor power rating.",
      "حدد resistor مناسبة حسب supply voltage وLED forward voltage وcurrent وpower rating.",
    ],
  },
  LOAD: {
    title: ["حمل قدرة على طرف تحكم", "Power load on controller pin", "Power load على GPIO"],
    reason: [
      "محرك أو حمل قدرة موصل مباشرة بطرف إشارة.",
      "A motor or power load is directly connected to a signal pin.",
      "Motor أو power load موصول مباشرة على signal pin.",
    ],
    effect: [
      "تيار التشغيل والبدء والحث قد يتجاوز تحمل الطرف.",
      "Run/start current and inductive transients may exceed the pin capability.",
      "Running وstall current والـinductive transients ممكن يتجاوزوا تحمل الـpin.",
    ],
    action: [
      "استخدم مشغلًا مناسبًا وحماية موثقة، وحدد تيار الحمل والمصدر بدل افتراضهما.",
      "Use a suitable driver and documented protection, and specify load and source current ratings.",
      "استخدم driver مناسب وحماية موثقة وحدد current ratings بدل التخمين.",
    ],
  },
  MODEL: {
    title: [
      "مواصفات إضافية مطلوبة",
      "Additional specifications needed",
      "بدنا specifications إضافية",
    ],
    reason: [
      "هوية القطعة بالكتالوج لا تكفي لإثبات كل حدود الجهد والتيار وتفاصيل اللوحة.",
      "A catalog identity alone does not verify every electrical limit or board variant.",
      "Catalog identity لحالها ما بتثبت كل electrical limits أو board variant.",
    ],
    effect: [
      "الفحص البنيوي متاح، لكن لا توجد موافقة كهربائية شاملة.",
      "Topology can be checked, but no complete electrical clearance is established.",
      "بنقدر نفحص topology، بس ما في complete electrical clearance.",
    ],
    action: [
      "حدد الموديل الفعلي وورقة المواصفات وحدود المصدر والحمل والحماية المطلوبة.",
      "Identify the exact hardware variant, datasheet, supply/load ratings and required protection.",
      "حدد exact model والداتا شيت وsupply/load ratings والحماية.",
    ],
  },
  RESISTOR: {
    title: [
      "مواصفات المقاومة غير مكتملة",
      "Resistor specification incomplete",
      "Resistor specification ناقصة",
    ],
    reason: [
      "القيمة الأومية أو قدرة التحمل غير موثقة بما يكفي لحساب التسخين.",
      "Resistance or power rating is insufficiently documented to establish dissipation.",
      "Resistance أو power rating مش موثقة لحساب dissipation.",
    ],
    effect: [
      "وجود مقاومة لا يثبت أن التيار والحرارة ضمن الحدود.",
      "A resistor's presence does not establish acceptable current and temperature.",
      "وجود resistor مش إثبات إن current والحرارة ضمن الحدود.",
    ],
    action: [
      "حدد القيمة والقدرة، ثم احسب التيار والقدرة من فرق الجهد الفعلي على المقاومة.",
      "Specify resistance and rated power, then evaluate current and dissipation from actual resistor voltage.",
      "حدد resistance وpower rating واحسب current وdissipation من الجهد الفعلي عليها.",
    ],
  },
};
const text = (v: Text, l: WiringLanguage) => v[l === "ar" ? 0 : l === "en" ? 1 : 2];
const key = (partId: string, pin: number) => JSON.stringify([partId, pin]);
export const GPIO_BOARDS = new Set([
  "arduino-uno",
  "arduino-nano",
  "arduino-mega",
  "esp32",
  "esp8266",
  "raspberry-pi-4",
]);
const SIGNAL = new Set(["digital", "analog", "pwm", "sda", "scl", "tx", "rx", "spi"]);
export function analyzeCircuit(
  data: ArchiveData,
  models: Model[],
  language: WiringLanguage,
  roles: PinRoles = {},
  question = "",
  corrections = true,
  knowledge: WiringKnowledge = DEFAULT_KNOWLEDGE,
  conditions: AnalysisConditions = {},
): WiringReview {
  const requestedConditions=conditions, requestedRoles=roles;
  conditions=applyReviewedVirtualDefaults(data,conditions,knowledge);
  if(conditions.virtualProfiles)knowledge=withVirtualControllerCapabilities(knowledge);
  data=resolveModuleDefaults(data,conditions,knowledge);
  if(conditions.virtualProfiles){const inferred=inferVirtualInputs(data,models,knowledge,conditions);data=inferred.data;conditions=inferred.conditions;}
  roles = Object.assign(
    Object.create(null),
    Object.fromEntries(
      Object.entries(roles).map(([id, pins]) => [id, Object.assign(Object.create(null), pins)]),
    ),
  );
  for (const [id, functions] of Object.entries(conditions.pinFunctions ?? {}))
    for (const [pin, fn] of Object.entries(functions)) {
      if(fn==='gpio-bidirectional')continue;
      const mode = ["gpio-output", "pwm", "software-pwm", "servo-control", "uart-tx", "spi-mosi", "spi-sck", "spi-cs"].includes(fn) ? "output" : "input";
      if (roles[id]?.[pin] && roles[id][pin] !== mode)
        throw Error("Contradictory pin function and direction");
      (roles[id] ??= Object.create(null))[pin] = mode;
    }
  const factValue = (id: string, field: "min" | "max" | "value" = "value") =>
    numberFact(knowledge, id, field);
  const parts = new Map(data.parts.map((p) => [p.id, p]));
  const modelByKey = new Map(models.map((m) => [JSON.stringify([m.id, m.version]), m]));
  const model = (id: string) => {
    const p = parts.get(id)!;
    return modelByKey.get(JSON.stringify([p.type, p.modelVersion ?? 1]))!;
  };
  const profiled = (id: string) => (parts.get(id)?.modelVersion ?? 1) === 1;
  const usedPins = new Set(
    data.wires.flatMap((w) => [key(w.from.partId, w.from.pin), key(w.to.partId, w.to.pin)]),
  );
  const touchingMap = new Map<string, ArchiveData["wires"]>();
  for (const w of data.wires)
    for (const id of new Set([w.from.partId, w.to.partId])) {
      const rows = touchingMap.get(id) ?? [];
      rows.push(w);
      touchingMap.set(id, rows);
    }

  const pin = (partId: string, index: number) => model(partId).pins.find((p) => p.index === index)!;
  const label = (partId: string, index: number) =>
    `${partId}:${pin(partId, index).name}`;
  const graph = buildCircuitGraph(data, models, undefined, knowledge);
  const net = graph.net;
  const ground = (id: string) => model(id).pins.find((p) => p.kind === "ground");
  const sameGround = (a: string, b: string) => {
    const ga = ground(a),
      gb = ground(b);
    return !!ga && !!gb && net(a, ga.index) === net(b, gb.index);
  };
  const touching = (id: string) => touchingMap.get(id) ?? [];
  const inNet = (root: string) =>
    data.wires.filter((w) => net(w.from.partId, w.from.pin) === root).map((w) => w.id);
  const findings: WiringFinding[] = [];
  const add = (
    code: string,
    severity: WiringFinding["severity"],
    ids: string[],
    wireIds: string[],
    pins: string[],
    evidenceIds: string[],
    detail = "",
  ) => {
    const commonCathode=code==='POLARITY'&&pins.some(p=>/:(COM|COM2|COMMON|CATHODE)$/.test(p))&&evidenceIds.some(e=>e.includes('kingbright'));
    const nonServoStatic=code==='SIGNAL_CONSTANT'&&!ids.some(id=>['sg90','mg995'].includes(parts.get(id)?.type??''));
    const reviewedScope=(code==='MODEL'||code==='PROFILE_SCOPE')&&ids.some(id=>{const p=parts.get(id);return p&&((knowledge['verifiedVirtualProfiles']??[]) as Array<{id:string;model:string}>).some(v=>v.model===p.type&&v.id===conditions.componentVariants?.[id]);});
    const c = COPY[code==='SOURCE_CONFLICT'&&severity==='warning'?'SOURCE_CONDITION':commonCathode?'COMMON_CATHODE_POLARITY':nonServoStatic?'STATIC_COMMUNICATION_LINE':reviewedScope?'REVIEWED_PROFILE_SCOPE':code]!;
    const id = hash({
      code,
      ids: [...ids].sort(),
      wireIds: [...wireIds].sort(),
      pins: [...pins].sort(),
    }).slice(0, 20);
    if (findings.some((f) => f.id === id)) return;
    findings.push({
      id,
      code,
      severity,
      partIds: ids,
      wireIds,
      pins,
      evidenceIds,
      title: text(c.title, language),
      reason: text(c.reason, language) + (detail ? " " + detail : ""),
      effect: text(c.effect, language),
      action: text(c.action, language),
      corrections: [],
      ...(code==='VOLTAGE'&&detail.match(/^([\d.]+) V; ([\d.]+)–([\d.]+) V/)?{actual:detail.split(';')[0],expected:detail.match(/^([\d.]+) V; ([\d.]+)–([\d.]+) V/)![2]+'–'+detail.match(/^([\d.]+) V; ([\d.]+)–([\d.]+) V/)![3]+' V'}:{}),
      ...(code==='DC_LED_CURRENT'&&detail.match(/I=([\d.]+) mA/)?{actual:detail.match(/I=([\d.]+) mA/)![1]+' mA (conditional fixed-drop model)',expected:'≤20 mA educational screening target; physical part rating remains required'}:{}),
    });
  };
  type Rail = { net: string; ref: string; value: number; partId: string; pin: number };
  const rails: Rail[] = [];
  if (!data.parts.length) add("EMPTY", "information", [], [], [], ["net-rules"]);
  for (const p of data.parts) {
    if (p.type !== "power-source") continue;
    const plus = model(p.id).pins.find((x) => x.name === "PLUS"),
      minus = model(p.id).pins.find((x) => x.name === "MINUS");
    if (!plus || !minus) continue;
    if (p.voltage !== undefined && p.voltage > ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage)
      add(
        "SCOPE",
        "error",
        [p.id],
        touching(p.id).map((w) => w.id),
        [],
        ["net-rules"],
      );
    if (p.voltage === undefined) {
      add(
        "SOURCE_VALUE",
        "warning",
        [p.id],
        touching(p.id).map((w) => w.id),
        [label(p.id, plus.index)],
        ["net-rules"],
      );
      continue;
    }
    const r = {
      net: net(p.id, plus.index),
      ref: net(p.id, minus.index),
      value: p.voltage,
      partId: p.id,
      pin: plus.index,
    };
    rails.push(r);
    if (r.net === r.ref && r.value > 0)
      add(
        "SHORT_SOURCE",
        "error",
        [p.id],
        inNet(r.net),
        [label(p.id, plus.index), label(p.id, minus.index)],
        ["net-rules"],
      );
  }
  // Opt-in educational DC-output boundary only; no mains energization or insulation model.
  if(conditions.virtualProfiles)for(const p of data.parts.filter(p=>p.type==='s-60-12'&&p.enabled===true)){
    const plus=model(p.id).pins.find(x=>x.name==='V+'),minus=model(p.id).pins.find(x=>x.name==='V-');if(plus&&minus){rails.push({net:net(p.id,plus.index),ref:net(p.id,minus.index),value:12,partId:p.id,pin:plus.index});add('VIRTUAL_PROFILE','information',[p.id],[],[],['net-rules'],'Explicit pre-energized ideal 12V DC-output test boundary. AC L/N/PE are outside scope and must remain unconnected. Neither mains operation nor physical 5A capacity is certified.');}
  }
  // Explicit external USB power is a declared boundary source, never a fabricated VIN connection.
  // Only documented classic-board outputs are derived here; other board regulators remain unknown.
  for (const [id, input] of Object.entries(conditions.externalBoardPower ?? {})) {
    const p = parts.get(id);
    if (
      !p ||
      !["arduino-uno", "arduino-nano", "arduino-mega"].includes(p.type) ||
      input.entry !== "usb" ||
      input.voltageV !== 5
    )
      continue;
    const g = ground(id);
    if (!g) continue;
    for (const name of ["5V", "3V3"]) {
      const pin = model(id).pins.find((p) => p.name === name);
      if (pin)
        rails.push({
          net: net(id, pin.index),
          ref: net(id, g.index),
          value: name === "5V" ? 5 : 3.3,
          partId: id,
          pin: pin.index,
        });
    }
  }
  // Educational workspace assumption; never proof of a physical USB connection or current rating.
  if(conditions.virtualProfiles)for(const p of data.parts){
    if(!['arduino-uno','arduino-nano','arduino-mega','esp32','esp8266','raspberry-pi-4'].includes(p.type))continue;
    const mode=conditions.boardPowerModes?.[p.id];
    const entries=model(p.id).pins.filter(x=>['VIN','5V','3V3'].includes(x.name));
    const wiredEntry=rails.some(r=>r.partId!==p.id&&entries.some(e=>net(p.id,e.index)===r.net))||data.parts.some(src=>src.type==='power-source'&&model(src.id).pins.some(sp=>sp.name==='PLUS'&&entries.some(e=>net(p.id,e.index)===net(src.id,sp.index))));
    if(mode==='off'||mode==='unknown'||mode==='external'||!mode&&wiredEntry)continue;
    if(conditions.externalBoardPower?.[p.id])continue;
    const g=ground(p.id);if(!g)continue;
    for(const [name,value] of (['arduino-uno','arduino-nano','arduino-mega','esp32','raspberry-pi-4'].includes(p.type)?[['5V',5],['3V3',3.3]]:[['3V3',3.3]]) as [string,number][]){const pp=model(p.id).pins.find(x=>x.name===name);if(pp)rails.push({net:net(p.id,pp.index),ref:net(p.id,g.index),value,partId:p.id,pin:pp.index});}
    add('VIRTUAL_PROFILE','information',[p.id],[],[],['net-rules'],'USB5V educational assumption; physical USB presence and current capacity are not established.');
  }
  const boardFacts: Record<string, { vin: string; logic: string; rail: string; source: string }> = {
    "arduino-uno": { vin: "uno-vin-range", logic: "uno-logic", rail: "uno-3v3", source: "uno-vin" },
    "arduino-nano": {
      vin: "nano-vin-range",
      logic: "arduino-nano-logic",
      rail: "arduino-nano-3v3",
      source: "nano-pinout",
    },
    "arduino-mega": {
      vin: "mega-vin-range",
      logic: "arduino-mega-logic",
      rail: "arduino-mega-3v3",
      source: "mega-manual",
    },
  };
  // Only derive regulator outputs when a verified VIN supply and its return are present.
  for (const p of data.parts) {
    if (!Object.hasOwn(boardFacts, p.type) || !profiled(p.id)) continue;
    const board = boardFacts[p.type];
    if(!board)continue;
    const vin = model(p.id).pins.find((x) => x.name === "VIN"),
      g = ground(p.id);
    if (!vin || !g) continue;
    const valid = rails.find(
      (r) =>
        r.net === net(p.id, vin.index) &&
        r.ref === net(p.id, g.index) &&
        r.net !== r.ref &&
        r.value >= factValue(board.vin, "min") &&
        r.value <= factValue(board.vin, "max"),
    );
    if (valid)
      for (const [name, value] of [
        ["5V", factValue(board.logic)],
        ["3V3", factValue(board.rail)],
      ] as const) {
        const out = model(p.id).pins.find((x) => x.name === name);
        if (out)
          rails.push({
            net: net(p.id, out.index),
            ref: net(p.id, g.index),
            value,
            partId: p.id,
            pin: out.index,
          });
      }
  }
  if(conditions.virtualProfiles)for(const p of data.parts.filter(p=>p.type==='xl4015')){
    const ip=model(p.id).pins.find(x=>x.name==='VIN+'),im=model(p.id).pins.find(x=>x.name==='VIN-'),op=model(p.id).pins.find(x=>x.name==='OUT+'),om=model(p.id).pins.find(x=>x.name==='OUT-');if(!ip||!im||!op||!om)continue;
    const input=rails.find(r=>r.net===net(p.id,ip.index)&&r.ref===net(p.id,im.index));if(!input)continue;const target=p.voltage;
    if(target!==undefined&&(target>input.value||target<1.25||target>32||input.value<8||input.value>36))add('CONVERTER','error',[p.id,input.partId],[...inNet(input.net),...inNet(net(p.id,op.index))],[label(p.id,ip.index),label(p.id,op.index)],['xl4015-manufacturer'],'XL4015 is buck-only. Requested output '+target+' V with input '+input.value+' V is outside the documented step-down operating envelope.');
    else if(target!==undefined&&target<input.value-0.3){rails.push({net:net(p.id,op.index),ref:net(p.id,om.index),value:target,partId:p.id,pin:op.index});add('VIRTUAL_PROFILE','information',[p.id],[],[],['xl4015-manufacturer'],'Conditional ideal regulated-output target '+target+' V used for downstream static calculations. Regulation under load, efficiency, input demand and module thermal/current limits are not established.');}
  }
  for (const r of rails)
    if (r.net === r.ref && r.value > 0)
      add(
        "SHORT_SOURCE",
        "error",
        [r.partId],
        inNet(r.net),
        [label(r.partId, r.pin)],
        [parts.get(r.partId)?.type === "arduino-uno" ? "uno-io" : "net-rules"],
      );
  for (const p of data.parts) {
    if (p.type === "arduino-uno" && !rails.some((r) => r.partId === p.id && r.value === 5 || r.value===5 && model(p.id).pins.some(pp=>pp.name==="5V"&&net(p.id,pp.index)===r.net) && !!ground(p.id) && net(p.id,ground(p.id)!.index)===r.ref))
      add(
        "POWER_PATH",
        "information",
        [p.id],
        touching(p.id).map((w) => w.id),
        [],
        ["uno-vin"],
      );
    if (p.type === "power-switch" && p.enabled === undefined)
      add(
        "POWER_PATH",
        "information",
        [p.id],
        touching(p.id).map((w) => w.id),
        [],
        ["net-rules"],
      );
  }
  moduleElectricalChecks(data,models,knowledge,conditions,rails,add,language);
  const role = (id: string, index: number) => {
    const p = parts.get(id)!,
      pp = pin(id, index);
    if (p.type === "esp32" && profiled(p.id) && /^GPIO3[4-9]$/.test(pp.name)) return "in";
    const cap = knowledge.componentSpecs?.find(
      (s) => s.model === p.type && s.modelVersion === (p.modelVersion ?? 1),
    )?.capabilities;
    if (cap?.inputOnly.includes(pp.name)) return "in";
    const intended=conditions.pinFunctions?.[id]?.[pp.name];
    if(p.type!=='esp32'&&intended?.startsWith('uart-')&&cap?.uart[pp.name])return cap.uart[pp.name]==='tx'?'out':'in';
    if (cap?.gpio.includes(pp.name) && roles[id]?.[pp.name])
      return roles[id][pp.name] === "output" ? "out" : "in";
    if (pp.direction !== "io") return pp.direction;
    return roles[id]?.[pp.name] === "input"
      ? "in"
      : roles[id]?.[pp.name] === "output"
        ? "out"
        : pp.direction;
  };
  const bus = (id: string, index: number) => {
    const p = parts.get(id)!,
      pp = pin(id, index);
    const selected = conditions.pinFunctions?.[id]?.[pp.name];
    if (selected)
      return selected === "adc"
        ? "analog"
        : selected === "pwm"
          ? "pwm"
          : selected === "i2c-sda"
            ? "sda"
            : selected === "i2c-scl"
              ? "scl"
              : selected === "uart-tx"
                ? "tx"
                : selected === "uart-rx"
                  ? "rx"
                  : selected.startsWith("spi-")
                    ? "spi"
                    : "digital";
    return p.type === "arduino-uno" && profiled(p.id) && pp.name === "A4"
      ? "sda"
      : p.type === "arduino-uno" && profiled(p.id) && pp.name === "A5"
        ? "scl"
        : pp.kind;
  };
  const known = new Set(["arduino-uno", "power-source", "power-switch"]),
    unverifiedModels = new Set<string>();
  for (const p of data.parts) {
    const selectedProfile=conditions.virtualProfiles&&((knowledge['verifiedVirtualProfiles']??[]) as Array<{id:string;model:string;evidenceIds:string[]}>).find(v=>v.model===p.type&&v.id===conditions.componentVariants?.[p.id]);
    const documentedCapabilities=conditions.virtualProfiles&&knowledge.componentSpecs?.find(s=>s.model===p.type)?.capabilities;
    const idealModel=conditions.virtualProfiles&&(p.type.startsWith('resistor-')||['breadboard','breadboard-400'].includes(p.type));
    if (!known.has(p.type) || !profiled(p.id)) {
      if(!selectedProfile&&!documentedCapabilities&&!idealModel)unverifiedModels.add(p.type);
      add(
        selectedProfile||documentedCapabilities||idealModel?'PROFILE_SCOPE':'MODEL',
        "information",
        [p.id],
        [],
        [],
        [
          p.type === "esp32"
            ? "esp32-io"
            : p.type === "lm35"
              ? "lm35-supply"
              : p.type === "l298n"
                ? "l298-scope"
                : "catalog-connectors",
        ],
        p.type,
      );
    }
    if (
      p.type.startsWith("resistor-") &&
      !(p.resistance !== undefined && p.resistance > 0 && conditions.resistorPowerW?.[p.id])
    )
      add(
        "RESISTOR",
        "information",
        [p.id],
        touching(p.id).map((w) => w.id),
        [],
        ["net-rules"],
        p.resistance !== undefined ? `${p.resistance} Ω` : "",
      );
    for (const pp of model(p.id).pins) {
      const connected = usedPins.has(key(p.id, pp.index));
      if (!connected) continue;
      const root = net(p.id, pp.index),
        on = rails.filter((r) => r.net === root && r.value > 0);
      if (pp.kind === "ground")
        for (const r of on)
          if (r.partId !== p.id && parts.get(r.partId)?.type === "power-source")
            add(
              "POLARITY",
              "error",
              [r.partId, p.id],
              inNet(root),
              [label(p.id, pp.index)],
              ["net-rules"],
            );
      let limits: { min?: number; max: number; fact: string } | undefined;
      if (Object.hasOwn(boardFacts, p.type) && profiled(p.id))
        limits =
          pp.name === "VIN"
            ? {
                min: factValue(boardFacts[p.type]!.vin, "min"),
                max: factValue(boardFacts[p.type]!.vin, "max"),
                fact: boardFacts[p.type]!.source,
              }
            : pp.name === "3V3"
              ? { max: factValue(boardFacts[p.type]!.rail), fact: p.type === "arduino-uno" ? "uno-io" : boardFacts[p.type]!.source }
              : pp.kind !== "ground"
                ? { max: factValue(boardFacts[p.type]!.logic), fact: p.type === "arduino-uno" && pp.name === "5V" ? "uno-5v-rail" : boardFacts[p.type]!.source }
                : undefined;
      if (p.type === "esp32" && profiled(p.id) && pp.name.startsWith("GPIO"))
        limits = { max: factValue("esp32-logic"), fact: "esp32-io" };
      if (p.type === "lm35" && profiled(p.id) && pp.kind === "power")
        limits = {
          min: factValue("lm35-supply-range", "min"),
          max: factValue("lm35-supply-range", "max"),
          fact: "lm35-supply",
        };
      for (const r of on) {
        if (r.partId === p.id && r.pin === pp.index) continue;
        if (
          limits &&
          (!ground(p.id) || r.ref === net(p.id, ground(p.id)!.index)) &&
          (r.value > limits.max || (limits.min !== undefined && r.value < limits.min))
        )
          add(
            "VOLTAGE",
            "error",
            [r.partId, p.id],
            inNet(root),
            [label(p.id, pp.index)],
            [limits.fact],
            `${r.value} V; ${limits.min ?? 0}–${limits.max} V; ${limits.min === undefined ? "nominal-domain screening, not absolute maximum" : "documented operating range"}`,
          );
        if (
          parts.get(r.partId)?.type === "power-source" &&
          SIGNAL.has(pp.kind) &&
          (pp.direction === "out" || roles[p.id]?.[pp.name] === "output")
        )
          add(
            "POWER_SIGNAL",
            "error",
            [r.partId, p.id],
            inNet(root),
            [label(p.id, pp.index)],
            ["net-rules", "catalog-connectors"],
          );
        if (pp.kind !== "ground" && !isolatedModuleTerminal(p,pp.name,knowledge) && ground(p.id) && r.ref !== net(p.id, ground(p.id)!.index))
          add(
            "GROUND",
            "warning",
            [r.partId, p.id],
            inNet(root),
            [label(p.id, pp.index)],
            ["net-rules"],
          );
      }
      if (
        GPIO_BOARDS.has(p.type) &&
        pp.direction === "io" &&
        SIGNAL.has(pp.kind) &&
        !roles[p.id]?.[pp.name]
      )
        add(
          "MODE",
          "information",
          [p.id],
          touching(p.id)
            .filter(
              (w) =>
                (w.from.pin === pp.index && w.from.partId === p.id) ||
                (w.to.pin === pp.index && w.to.partId === p.id),
            )
            .map((w) => w.id),
          [label(p.id, pp.index)],
          ["catalog-connectors"],
        );
      if (
        p.type === "esp32" &&
        profiled(p.id) &&
        /^GPIO3[4-9]$/.test(pp.name) &&
        roles[p.id]?.[pp.name] === "output"
      )
        add(
          "DIRECTION",
          "error",
          [p.id],
          touching(p.id).map((w) => w.id),
          [label(p.id, pp.index)],
          ["esp32-io"],
        );
    }
    if (p.type.startsWith("led-")) {
      const neighbors = touching(p.id).map((w) =>
        parts.get(w.from.partId === p.id ? w.to.partId : w.from.partId)!,
      );
      if (
        !neighbors.some(
          (n) => n.type.startsWith("resistor-") && n.resistance !== undefined && n.resistance > 0,
        )
      )
        add(
          "LED",
          "warning",
          [p.id],
          touching(p.id).map((w) => w.id),
          [],
          ["led-series"],
        );
    }
  }
  for(const r of rails)if(r.net===r.ref&&r.value>0)add('SHORT_SOURCE','error',[r.partId],inNet(r.net),[label(r.partId,r.pin)],['net-rules']);
  const roots = new Set(rails.map((r) => r.net));
  for (const root of roots) {
    const sources = rails.filter((r) => r.net === root && r.value > 0);
    if (sources.length > 1)
      add(
        "SOURCE_CONFLICT",
        new Set(sources.map(r=>r.ref)).size===1&&new Set(sources.map(r=>r.value)).size>1?"error":"warning",
        [...new Set(sources.map((r) => r.partId))],
        inNet(root),
        sources.map((r) => label(r.partId, r.pin)),
        ["net-rules"],
        new Set(sources.map(r=>r.ref)).size!==1?'Positive terminals share a net but source returns are distinct. A source-to-source fault current is not established; verify the intended power-domain relation and any indirect return paths.':new Set(sources.map(r=>r.value)).size===1?'Equal nominal voltage sources share both terminals. Current sharing, reverse-current protection and individual source budgets are not established; do not sum their capacities.':'Unequal declared voltage sources share both positive and return nets; incompatible ideal voltage boundaries.',
      );
  }
  for (const w of data.wires) {
    const a = w.from,
      b = w.to,
      pa = pin(a.partId, a.pin),
      pb = pin(b.partId, b.pin),
      ma = parts.get(a.partId)!,
      mb = parts.get(b.partId)!;
    const mains = (id: string, name: string) =>
      parts.get(id)?.type === "s-60-12" && ["L", "N", "PE"].includes(name);
    if (mains(a.partId, pa.name) || mains(b.partId, pb.name))
      add(
        "SCOPE",
        "error",
        [ma.id, mb.id],
        [w.id],
        [label(ma.id, a.pin), label(mb.id, b.pin)],
        ["net-rules"],
      );
    const ends: Record<string, [string, string]> = {
      "jumper-mm": ["male", "male"],
      "jumper-mf": ["male", "female"],
      "jumper-fm": ["female", "male"],
      "jumper-ff": ["female", "female"],
    };
    const cable = ends[w.type ?? "jumper-mm"];
    const fits = (connector: string | undefined, end: string) =>
      connector === "socket" ? end === "male" : connector === "header" ? end === "female" : false;
    if (w.type !== 'power' && (pa.connector === "unknown" || pb.connector === "unknown" || !cable || !fits(pa.connector, cable[0]) || !fits(pb.connector, cable[1])))
      add(
        "CONNECTOR",
        "error",
        [ma.id, mb.id],
        [w.id],
        [label(ma.id, a.pin), label(mb.id, b.pin)],
        ["catalog-connectors"],
      );
    if (
      role(a.partId, a.pin) === "out" &&
      role(b.partId, b.pin) === "out" &&
      SIGNAL.has(pa.kind) &&
      SIGNAL.has(pb.kind)
    )
      add(
        "DIRECTION",
        "error",
        [ma.id, mb.id],
        [w.id],
        [label(ma.id, a.pin), label(mb.id, b.pin)],
        ["catalog-connectors"],
      );
    if ([bus(ma.id, a.pin), bus(mb.id, b.pin)].sort().join("-") === "scl-sda")
      add(
        "I2C",
        "error",
        [ma.id, mb.id],
        [w.id],
        [label(ma.id, a.pin), label(mb.id, b.pin)],
        ["uno-i2c"],
      );
    if (
      (SIGNAL.has(pa.kind) && ["dc-motor", "water-pump", "relay"].includes(mb.type)&&!rails.some(r=>r.net===net(mb.id,b.pin)&&r.value>0)) ||
      (SIGNAL.has(pb.kind) && ["dc-motor", "water-pump", "relay"].includes(ma.type)&&!rails.some(r=>r.net===net(ma.id,a.pin)&&r.value>0))
    ) {
      const load = ["dc-motor", "water-pump"].includes(ma.type)
        ? ma
        : ["dc-motor", "water-pump"].includes(mb.type)
          ? mb
          : undefined;
      if (load)
        add(
          "LOAD",
          "error",
          [ma.id, mb.id],
          [w.id],
          [label(ma.id, a.pin), label(mb.id, b.pin)],
          ["l298-scope"],
        );
    }
    if (
      SIGNAL.has(pa.kind) &&
      SIGNAL.has(pb.kind) &&
      ma.id !== mb.id &&
      !sameGround(ma.id, mb.id) &&
      !isolatedModuleTerminal(ma,pa.name,knowledge)&&!isolatedModuleTerminal(mb,pb.name,knowledge) &&
      ground(ma.id) &&
      ground(mb.id)
    )
      add(
        "GROUND",
        "warning",
        [ma.id, mb.id],
        [w.id],
        [label(ma.id, a.pin), label(mb.id, b.pin)],
        ["net-rules"],
      );
    // A configured output's logic level is checked only for known powered UNO outputs.
    for (const [src, dst] of [
      [a, b],
      [b, a],
    ] as const) {
      const ps = parts.get(src.partId)!,
        pd = parts.get(dst.partId)!;
      if (
        ps.type === "arduino-uno" &&
        profiled(ps.id) &&
        pd.type === "esp32" &&
        profiled(pd.id) &&
        sameGround(ps.id, pd.id) &&
        role(ps.id, src.pin) === "out" &&
        pin(pd.id, dst.pin).name.startsWith("GPIO") &&
        rails.some((r) => r.partId === ps.id && r.value === 5)
      )
        add(
          "VOLTAGE",
          "error",
          [ps.id, pd.id],
          [w.id],
          [label(ps.id, src.pin), label(pd.id, dst.pin)],
          ["uno-io", "esp32-io"],
          "5 V → 3.3 V",
        );
    }
  }
  // Check shared nets, not just directly joined endpoints: breadboards and switches may bridge several wires.
  const signals = new Map<string, { partId: string; index: number }[]>();
  for (const p of data.parts)
    for (const pp of model(p.id).pins) {
      if (!SIGNAL.has(pp.kind) || !usedPins.has(key(p.id, pp.index))) continue;
      const root = net(p.id, pp.index);
      const list = signals.get(root) ?? [];
      list.push({ partId: p.id, index: pp.index });
      signals.set(root, list);
    }
  for (const [root, members] of signals) {
    const outs = members.filter((p) => role(p.partId, p.index) === "out");
    if (outs.length > 1)
      add(
        "DIRECTION",
        "error",
        [...new Set(outs.map((p) => p.partId))],
        inNet(root),
        outs.map((p) => label(p.partId, p.index)),
        ["catalog-connectors"],
      );
    for (const src of outs)
      for (const dst of members) {
        if (
          parts.get(src.partId)?.type === "arduino-uno" &&
          profiled(src.partId) &&
          parts.get(dst.partId)?.type === "esp32" &&
          sameGround(src.partId, dst.partId) &&
          profiled(dst.partId) &&
          pin(dst.partId, dst.index).name.startsWith("GPIO") &&
          rails.some((r) => r.partId === src.partId && r.value === 5)
        )
          add(
            "VOLTAGE",
            "error",
            [src.partId, dst.partId],
            inNet(root),
            [label(src.partId, src.index), label(dst.partId, dst.index)],
            ["uno-io", "esp32-io"],
            "5 V → 3.3 V",
          );
      }
  }
  expandedChecks(data, models, knowledge, roles, conditions, rails, add);
  functionalChecks(data, models, knowledge, conditions, roles, add);
  atlasRemediationChecks(data,models,knowledge,conditions,rails,add,requestedConditions);
  operatingStateChecks(data,models,knowledge,conditions,requestedConditions,rails,add);
  dcChecks(data,models,knowledge,conditions,rails,add);
  learnedFactChecks(data,models,knowledge,conditions,add,rails);
  reviewedVirtualChecks(data,models,knowledge,conditions,rails,add);
  connectionIntelligence(data,models,knowledge,conditions,add,findings,language);
  // Replace an obsolete unloaded-divider limitation only when general MNA actually solved this same ADC node.
  const solvedAdc=findings.filter(f=>f.code==='DC_ESTIMATE'&&f.reason.includes('High-impedance virtual ADC measurement')).flatMap(f=>f.pins);
  for(let i=findings.length-1;i>=0;i--){const f=findings[i]!;if(f.code==='DIVIDER'&&f.severity==='information'&&f.pins.some(p=>solvedAdc.includes(p))&&(/Only an isolated two-resistor|Additional node loading/.test(f.reason)))findings.splice(i,1);}

  findings.splice(0,findings.length,...groupElectricalFindings(data,models,knowledge,findings));
  for(const f of findings)if(f.code==='BUS_CROSSED'&&f.reason.includes('SPI'))f.relatedConsequences=[...(f.relatedConsequences??[]),{code:'SPI_ROLE',title:f.title,reason:'Legacy diagnostic alias for SPI role mismatch; same root cause, not a second fault.',severity:f.severity}];
  findings.sort(
    (a, b) =>
      ({ error: 0, warning: 1, information: 2 })[a.severity] -
        { error: 0, warning: 1, information: 2 }[b.severity] || a.id.localeCompare(b.id),
  );
  if (corrections)
    for (const f of findings) {
      if (f.code !== "VOLTAGE") continue;
      for (const wireId of f.wireIds) {
        const w = data.wires.find((w) => w.id === wireId)!;
        for (const end of ["from", "to"] as const) {
          const endpoint = w[end],
            p = parts.get(endpoint.partId)!;
          if (p.type !== "arduino-uno" || !profiled(p.id) || pin(p.id, endpoint.pin).name !== "5V")
            continue;
          const vin = model(p.id).pins.find((x) => x.name === "VIN");
          if (!vin) continue;
          const rail = rails.find(
            (r) =>
              r.net === net(p.id, endpoint.pin) &&
              parts.get(r.partId)?.type === "power-source" &&
              r.value >= factValue("uno-vin-range", "min") &&
              r.value <= factValue("uno-vin-range", "max"),
          );
          if (!rail) continue;
          const changed = structuredClone(data);
          changed.wires.find((x) => x.id === wireId)![end] = {
            partId: p.id,
            pin: vin.index,
            pinName: vin.name,
          };
          const check = analyzeCircuit(
            changed,
            models,
            language,
            roles,
            question,
            false,
            knowledge,
            conditions,
          );
          const before = new Set(findings.filter((x) => x.severity === "error").map((x) => x.id));
          if (
            check.findings.some((x) => x.id === f.id) ||
            check.findings.some((x) => x.severity === "error" && !before.has(x.id))
          )
            continue;
          const correction: WiringCorrection = {
            id: hash({ wireId, end, pin: vin.index }).slice(0, 20),
            kind: "move-endpoint",
            wireId,
            end,
            partId: p.id,
            pin: vin.index,
            pinName: vin.name,
            verifiedAgainstRule: f.id,
            label:
              language === "en"
                ? `Move ${p.id}:5V → VIN; rechecked ${rail.value} V input`
                : language === "ar"
                  ? `انقل التوصيل من ${p.id}:5V إلى VIN؛ فُحص دخل ${rail.value} V`
                  : `انقل ${p.id}:5V إلى VIN؛ الـ${rail.value} V input مفحوص`,
          };
          f.corrections.push(correction);
        }
      }
    }
  if(corrections)for(const f of findings.filter(f=>['GPIO_POWER','SIGNAL_CONSTANT','FUNCTION_ADC'].includes(f.code))){
    const candidates:{wireId:string;end:'from'|'to';partId:string;pin:number;pinName:string}[]=[];
    for(const wireId of f.wireIds){const wire=data.wires.find(w=>w.id===wireId);if(!wire)continue;
      for(const end of ['from','to'] as const){const endpoint=wire[end],part=parts.get(endpoint.partId)!;
        if(f.code==='GPIO_POWER'){
          if(!knowledge.componentSpecs?.find(s=>s.model===part.type&&s.modelVersion===(part.modelVersion??1))?.capabilities?.gpio.includes(pin(part.id,endpoint.pin).name))continue;
          const other=wire[end==='from'?'to':'from'];if(!['sg90','mg995'].includes(parts.get(other.partId)?.type??''))continue;
          for(const supply of data.parts.filter(p=>p.type==='power-source'&&p.voltage!==undefined&&p.voltage>=4.8&&p.voltage<=5)){
            const plus=model(supply.id).pins.find(p=>p.name==='PLUS');if(plus)candidates.push({wireId,end,partId:supply.id,pin:plus.index,pinName:plus.name});
          }
        }else{
          const capability=knowledge.componentSpecs?.find(s=>s.model===part.type&&s.modelVersion===(part.modelVersion??1))?.capabilities;
          if(f.code==='SIGNAL_CONSTANT'&&['sg90','mg995'].includes(part.type)||f.code==='FUNCTION_ADC'&&!capability)continue;
          const controller=capability?part:data.parts.find(p=>knowledge.componentSpecs?.find(s=>s.model===p.type&&s.modelVersion===(p.modelVersion??1))?.capabilities);if(!controller)continue;
          const caps=knowledge.componentSpecs?.find(s=>s.model===controller.type&&s.modelVersion===(controller.modelVersion??1))?.capabilities;if(!caps)continue;
          const alternatives=f.code==='SIGNAL_CONSTANT'?caps.gpio.filter(name=>!caps.inputOnly.includes(name)&&!['D0','D1','GPIO0','GPIO2','GPIO12','GPIO15'].includes(name)):caps.adc;
          for(const name of alternatives){const target=model(controller.id).pins.find(p=>p.name===name);if(target&&(!usedPins.has(key(controller.id,target.index))||controller.id===part.id&&endpoint.pin===target.index))candidates.push({wireId,end,partId:controller.id,pin:target.index,pinName:target.name});}
        }
      }
    }
    for(const target of candidates.slice(0,6)){
      const changed=structuredClone(data),wire=changed.wires.find(w=>w.id===target.wireId)!;wire[target.end]={partId:target.partId,pin:target.pin,pinName:target.pinName};
      const checked=analyzeCircuit(changed,models,language,requestedRoles,question,false,knowledge,requestedConditions);
      const errorKey=(x:WiringFinding)=>x.code+':'+[...x.partIds].sort().join(',');const previous=new Set(findings.filter(x=>x.severity==='error').map(errorKey));
      if(checked.findings.some(x=>x.code===f.code&&x.partIds.some(id=>f.partIds.includes(id)))||checked.findings.some(x=>x.severity==='error'&&!previous.has(errorKey(x))))continue;
      f.corrections.push({id:hash(target).slice(0,20),kind:'move-endpoint',...target,verifiedAgainstRule:f.id,label:language==='en'?`Move endpoint to ${target.partId}:${target.pinName}; rechecked within supported rules`:`انقل الطرف إلى ${target.partId}:${target.pinName}؛ أعيد فحصه ضمن القواعد المتاحة`});
      if(f.corrections.length>=2)break;
    }
  }
  return {
    engineVersion: ENGINE_VERSION,
    runtime:{...RUNTIME_RELEASE,databaseVerified:false},
    knowledge:{version:knowledge.version,verifiedFactIds:knowledge.facts.filter(f=>data.parts.some(p=>p.type===f.model)).map(f=>f.id),matchedCaseIds:[]},
    graphHash: electricalFingerprint(data, models, roles, knowledge, conditions),
    status: findings.some((f) => f.severity === "error")
      ? "issues_found"
      : findings.some((f) => !isWiringGuidance(f))
        ? "needs_information"
        : "no_detected_issue",
    findings,
    evidence: retrieveEvidence(
      data.parts.map((p) => p.type),
      findings.flatMap((f) => f.evidenceIds),
      question,
      [...knowledge.evidence,...FUNCTIONAL_EVIDENCE],
    ),
    coverage: {
      parts: data.parts.length,
      wires: data.wires.length,
      unverifiedModels: [...unverifiedModels].sort(),
    },
    ai: { status: "not_requested", focusIds: [] },
    scopeNote:
      language === "en"
        ? "Static wiring checks against listed evidence. Not a physical safety certificate, firmware execution or transient/thermal simulation."
        : language === "ar"
          ? "فحص ثابت للتوصيلات وفق الأدلة المعروضة. لا يمثل ضمان سلامة مادية أو تشغيل برنامج أو محاكاة حرارية ولحظية."
          : "فحص wiring ثابت حسب الأدلة؛ مش physical safety certificate ولا firmware أو thermal/transient simulation.",
  };
}
