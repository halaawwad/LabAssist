import { ELECTRICAL_LAB_POLICY } from './electrical-policy';
import type { ArchiveData } from '../contracts/circuits';
import type { WiringFinding, WiringLanguage } from '../contracts/circuit-advisory';
import k from '../../backend/api/src/circuit-advisory/data/wiring-knowledge.v6.json';
/** Only explicitly documented selectable variants; never guess from the mesh. */
export function electricalVariantOptions(model:string, modelVersion=1) {
    return k.electricalVariants.filter(v=>v.model===model && v.modelVersion===modelVersion && v.verificationStatus==='documented_selected_variant')
        .map(v=>({id:v.id,label:`${v.manufacturer} · ${v.partNumber} · ${v.revision}`}));
}

type Model = {
    id: string;
    version: number;
    pins: {
        index: number;
        name: string;
        kind: string;
        direction: string;
    }[];
    definition?: {
        pins?: {
            name: string;
            internalNet?: string;
        }[];
    };
};
export type LiveFinding = WiringFinding & {
    state: 'confirmed' | 'conditional' | 'incomplete';
    confidence: 'supported_rule' | 'needs_information';
};
/** Offline net checks using approved identities and explicit sources; no catalog numeric ratings. */
export function liveElectrical(data: ArchiveData, models: Model[], language: WiringLanguage = 'mixed'): LiveFinding[] {
    const result: LiveFinding[] = [], parent = new Map<string, string>(), parts = new Map(data.parts.map(p => [p.id, p]));
    const model = (id: string) => { const p = parts.get(id); return models.find(m => m.id === p?.type && m.version === (p?.modelVersion ?? 1)); };
    const endpoint = (id: string, index: number) => id + ':' + index;
    const root = (x: string): string => { let at = x; while (parent.has(at) && parent.get(at) !== at)
        at = parent.get(at)!; while (parent.has(x) && parent.get(x) !== at) {
        const next = parent.get(x)!;
        parent.set(x, at);
        x = next;
    } return at; };
    const union = (a: string, b: string) => { a = root(a); b = root(b); if (a !== b)
        parent.set(a, b); };
    const pin = (id: string, name: string) => model(id)?.pins.find(p => p.name === name);
    const net = (id: string, name: string) => { const p = pin(id, name); return p ? root(endpoint(id, p.index)) : undefined; };
    for (const p of data.parts) {
        const s = k.componentSpecs.find(s => s.model === p.type), m = model(p.id);
        if (!m)
            continue;
        for (const aliases of s?.internalAliases || []) {
            const first = pin(p.id, aliases[0]!);
            if (first)
                for (const name of aliases.slice(1)) {
                    const x = pin(p.id, name);
                    if (x)
                        union(endpoint(p.id, first.index), endpoint(p.id, x.index));
                }
        }
        const grounds = s?.groundPins || [];
        if (['arduino-uno', 'arduino-nano', 'arduino-mega', 'esp32'].includes(p.type) && grounds.length > 1) {
            const first = pin(p.id, grounds[0]!);
            if (first)
                for (const name of grounds.slice(1)) {
                    const x = pin(p.id, name);
                    if (x)
                        union(endpoint(p.id, first.index), endpoint(p.id, x.index));
                }
        }
        const strips = new Map<string, number>();
        for (const [i, x] of (m.definition?.pins || []).entries()) {
            if (!x.internalNet)
                continue;
            const first = strips.get(x.internalNet);
            if (first !== undefined)
                union(endpoint(p.id, i), endpoint(p.id, first));
            else
                strips.set(x.internalNet, i);
        }
        if ((p.type === 'power-switch' || p.type === 'push-button') && p.enabled === true) {
            const names = p.type === 'power-switch' ? ['IN', 'OUT'] : ['P1', 'P2'];
            const a = pin(p.id, names[0]!), b = pin(p.id, names[1]!);
            if (a && b)
                union(endpoint(p.id, a.index), endpoint(p.id, b.index));
        }
    }
    for (const w of data.wires)
        if (model(w.from.partId)?.pins.some(p => p.index === w.from.pin) && model(w.to.partId)?.pins.some(p => p.index === w.to.pin))
            union(endpoint(w.from.partId, w.from.pin), endpoint(w.to.partId, w.to.pin));
    const wires = (n: string) => data.wires.filter(w => root(endpoint(w.from.partId, w.from.pin)) === n).map(w => w.id);
    const labels = (n: string) => data.parts.flatMap(p => (model(p.id)?.pins || []).filter(x => root(endpoint(p.id, x.index)) === n).map(x => p.id + ':' + x.name));
    const add = (code: string, state: LiveFinding['state'], ids: string[], ns: string[], ar: string, en: string, reason: string, action: string, evidenceIds: string[]) => {
        const affected = [...new Set(ns.flatMap(wires))];
        const key = code + ':' + [...ids].sort().join(',') + ':' + [...ns].sort().join(',');
        if (result.some(f => f.id === key))
            return;
        result.push({ id: key, code, state, confidence: state === 'confirmed' ? 'supported_rule' : 'needs_information', severity: state === 'confirmed' ? 'error' : state === 'conditional' ? 'warning' : 'information', partIds: ids, wireIds: affected, pins: [...new Set(ns.flatMap(labels))], evidenceIds, title: language === 'en' ? en : ar, reason, effect: state === 'confirmed' ? (language === 'en' ? 'Do not energize until corrected.' : 'لا توصل التغذية قبل تصحيح الخطأ.') : (language === 'en' ? 'Additional wiring or documented parameters are required.' : 'بدها استكمال تشبيك أو معلومات موثّقة.'), action, corrections: [] });
    };
    for (const source of data.parts.filter(p => p.type === 'power-source')) {
        const plus = net(source.id, 'PLUS'), minus = net(source.id, 'MINUS');
        if(typeof source.voltage==='number'&&source.voltage>ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage){
            add('SCOPE','confirmed',[source.id],[...new Set([plus,minus].filter((n):n is string=>!!n))],
                'جهد المصدر خارج نطاق المختبر التعليمي','Source voltage outside the educational lab scope',
                language==='en'?`${source.voltage} V exceeds this lab's ${ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage} V DC validation scope. This is a product scope limit, not a component rating.`:`المصدر مضبوط على ${source.voltage}V، وفحص المختبر مخصص حتى ${ELECTRICAL_LAB_POLICY.maxEducationalDcVoltage}V DC. هذا حد نطاق الفحص، مش تصنيف تحمّل القطعة.`,
                language==='en'?'Do not energize this circuit. Check every connected pin and choose a documented compatible supply.':'لا توصل التغذية. راجع الأطراف المتصلة واختَر جهدًا موثقًا يناسب كل قطعة.',['net-rules']);
        }

        if (plus && minus && plus === minus)
            add('SHORT', 'confirmed', [source.id], [plus], 'قصر بين طرفي مصدر التغذية', 'Supply short circuit', 'PLUS و MINUS صاروا بنفس الـnet. / Both source terminals share one conductive net.', 'افصل التغذية وأزل مسار القصر. / Disconnect power and remove the short path.', ['net-rules']);
        if (!plus || !minus || typeof source.voltage !== 'number' || !Number.isFinite(source.voltage))
            continue;
        for (const p of data.parts) {
            if (p.id === source.id)
                continue;
            const s = k.componentSpecs.find(s => s.model === p.type);
            if (!s)
                continue;
            for (const name of s.groundPins)
                if (net(p.id, name) === plus && plus !== minus)
                    add('POLARITY', 'conditional', [source.id, p.id], [plus], 'راجع قطبية التغذية والأرضي', 'Check supply polarity and ground', 'موجب المصدر موصول بطرف GND؛ بدنا نتحقق من مرجع الجهد كاملًا. / Source positive reaches GND; verify the full voltage reference.', 'تحقق من مرجع المصدر والقطبية قبل التشغيل. / Check the supply reference and polarity.', ['net-rules']);
            if(['arduino-uno','arduino-nano','arduino-mega'].includes(p.type) && s.groundPins.some(name=>net(p.id,name)===minus)){
                const nominal=k.facts.find(f=>f.model===p.type&&f.quantity==='nominal_logic_voltage'&&'value' in f);
                if(nominal && 'value' in nominal && net(p.id,'5V')===plus && source.voltage!==Number(nominal.value))
                    add('NOMINAL_RAIL_MISMATCH','conditional',[source.id,p.id],[plus,minus], 'جهد المصدر لا يطابق طرف 5V','Source does not match the 5V rail',
                        language==='en'?`${source.voltage} V is connected to the nominal 5 V rail. Nominal voltage is not an absolute maximum; this connection requires correction or documented power-entry conditions.`:`المصدر ${source.voltage}V موصول بطرف اسمه 5V. الجهد الاسمي ليس حد تحمّل مطلق؛ هذا التوصيل يحتاج تصحيحًا أو شروط تغذية موثقة.`,
                        language==='en'?'Check the correct power entry and its documented operating range before energizing.':'راجع مدخل التغذية الصحيح ومجاله الموثّق قبل التشغيل.',nominal.evidenceIds);
            }
            for (const f of k.facts.filter(f => f.model === p.type && ['recommended_supply_voltage', 'operating_supply_voltage'].includes(f.quantity) && f.ratingKind === 'recommended')) {
                for (const name of f.pins) {
                    if (net(p.id, name) !== plus)
                        continue;
                    const common = s.groundPins.some(name => net(p.id, name) === minus);
                    if (common && ('min' in f && source.voltage < Number(f.min) || 'max' in f && source.voltage > Number(f.max)))
                        add('SUPPLY_RANGE', 'confirmed', [source.id, p.id], [plus, minus], 'الجهد خارج المجال الموصى به', 'Supply outside recommended range', `${source.voltage} V; ${String('min' in f ? f.min : '?')}–${String('max' in f ? f.max : '?')} V. Recommended operation, not an absolute maximum.`, language === 'en' ? 'Use a documented supply within recommended conditions.' : 'استخدم مصدر ضمن المجال الموثّق وشروطه.', f.evidenceIds);
                }
            }
        }
    }
    for (const p of data.parts) {
        const s = k.componentSpecs.find(s => s.model === p.type);
        if (!s)
            continue;
        const connected = (model(p.id)?.pins || []).some(pin => data.wires.some(w => w.from.partId === p.id && w.from.pin === pin.index || w.to.partId === p.id && w.to.pin === pin.index));
        if (!connected)
            continue;
        if (s.groundPins.length && !s.groundPins.some(name => { const n = net(p.id, name); return n && wires(n).length > 0; }))
            add('INCOMPLETE_GROUND', 'incomplete', [p.id], [], 'الأرضي لسه مش موصول', 'Ground wiring incomplete', 'عم تبني الدارة؛ نقص الـGND لحاله مش إنذار خطر مؤكد. / In-progress ground wiring is incomplete.', language === 'en' ? 'Complete the documented ground or isolation topology.' : 'كمّل الأرضي حسب المخطط الموثق أو وضّح العزل.', ['net-rules']);
    }
    return result;
}
/** Preview destinations without applying a wire or declaring unknown wiring safe. */
export function previewElectricalPins(data: ArchiveData, models: Model[], from: {
    partId: string;
    pin: number;
}) {
    const old = new Set(liveElectrical(data, models).filter(f => f.state === 'confirmed').map(f => f.code + f.partIds.join(',')));
    const hints = new Map<string, string>();
    let tested = 0;
    const sourcePart = data.parts.find(p => p.id === from.partId);
    const sourceModel = models.find(m => m.id === sourcePart?.type);
    const sourcePin = sourceModel?.pins.find(p => p.index === from.pin);
    const sourceSpec = k.componentSpecs.find(s => s.model === sourcePart?.type);
    for (const p of data.parts)
        for (const pin of models.find(m => m.id === p.type)?.pins || []) {
            if (p.id === from.partId && pin.index === from.pin)
                continue;
            const key = p.id + ':' + pin.name;
            if (tested++ >= 120) {
                hints.set(key, '#86939a');
                continue;
            }
            const next = { ...data, wires: [...data.wires, { id: 'electrical-preview', from, to: { partId: p.id, pin: pin.index }, color: '#000000', type: 'power', gauge: 22 }] };
            const conflicts = liveElectrical(next as ArchiveData, models).filter(f => f.state === 'confirmed' && !old.has(f.code + f.partIds.join(',')));
            // Gray is intentional: lack of a detected error does not prove functional compatibility.
            const targetSpec = k.componentSpecs.find(s => s.model === p.type);
            const analogCandidate = sourcePart?.type === 'lm35' && sourcePin?.name === 'OUT' && targetSpec?.capabilities?.adc.includes(pin.name);
            const sameGround = sourcePart?.id === p.id && !!sourcePin && sourceSpec?.groundPins.includes(sourcePin.name) && sourceSpec.groundPins.includes(pin.name);
            hints.set(key, conflicts.length ? '#e5484d' : sameGround ? '#5b8050' : analogCandidate ? '#3389bd' : '#86939a');
        }
    return hints;
}
