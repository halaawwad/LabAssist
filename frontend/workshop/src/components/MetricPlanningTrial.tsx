import { useEffect, useRef, useState } from 'react'
import { workshopTablesApi, type MetricOptions, type MetricPlan } from '../api/workshopTables'
import { useI18n } from '../i18n/i18nContext'

const defaults: MetricOptions = { groupCount: 25, capacity: 2, spareGroups: 0, roomWidth: 25, roomDepth: 15, tableWidth: 2, tableDepth: 1, projectWidth: 2, projectDepth: 1, workClearance: 0.6, aisle: 1.2, wallMargin: 0.6, serviceDepth: 1.2, allowSmaller: true, smallMinWidth: 0.8, smallMinDepth: 0.6 }

export function MetricPlanningTrial() {
  const { language } = useI18n()
  const text = (en: string, ar: string) => language === 'ar' ? ar : en
  const [input, setInput] = useState(defaults)
  const [result, setResult] = useState<MetricPlan | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(false)
  const request = useRef(0)
  useEffect(() => () => { request.current++ }, [])
  const update = (key: keyof MetricOptions, value: number | boolean) => { setInput(current => ({ ...current, [key]: value })); setResult(null); setError(false) }
  const run = async () => {
    const current = ++request.current
    setBusy(true); setError(false); setResult(null)
    try { const plan = await workshopTablesApi.metricSandbox(input); if (current === request.current) setResult(plan) }
    catch { if (current === request.current) setError(true) }
    finally { if (current === request.current) setBusy(false) }
  }
  const fields: { key: Exclude<keyof MetricOptions, 'allowSmaller'>; en: string; ar: string; min: number; max: number; step?: number }[] = [
    { key: 'groupCount', en: 'Number of groups', ar: 'عدد المجموعات', min: 0, max: 200, step: 1 },
    { key: 'roomWidth', en: 'Room length (m)', ar: 'طول الورشة (م)', min: 1, max: 100 },
    { key: 'roomDepth', en: 'Room width (m)', ar: 'عرض الورشة (م)', min: 1, max: 100 },
    { key: 'projectWidth', en: 'Project length (m)', ar: 'طول المشروع (م)', min: 0.1, max: 20 },
    { key: 'projectDepth', en: 'Project width (m)', ar: 'عرض المشروع (م)', min: 0.1, max: 20 },
  ]
  const advanced: typeof fields = [
    { key: 'smallMinWidth', en: 'Minimum proposed small-table length (m)', ar: 'أقل طول مفترض للطاولة الصغيرة (م)', min: 0.5, max: 2 },
    { key: 'smallMinDepth', en: 'Minimum proposed small-table width (m)', ar: 'أقل عرض مفترض للطاولة الصغيرة (م)', min: 0.4, max: 1 },
    { key: 'workClearance', en: 'Working clearance around each station (m)', ar: 'فراغ العمل والكراسي حول كل محطة (م)', min: 0, max: 3 },
    { key: 'aisle', en: 'Main and cross aisle width (m)', ar: 'عرض الممر الرئيسي وبين الصفوف (م)', min: 0.3, max: 10 },
    { key: 'wallMargin', en: 'Wall clearance (m)', ar: 'فراغ محيط الجدران (م)', min: 0, max: 5 },
    { key: 'serviceDepth', en: 'Reserved back-wall service strip (m)', ar: 'عمق شريط الخزائن والخدمات الخلفي (م)', min: 0, max: 20 },
    { key: 'spareGroups', en: 'Spare group places', ar: 'أماكن مجموعات احتياطية', min: 0, max: 10, step: 1 },
  ]
  const controls = (items: typeof fields) => items.map(f => <label key={f.key}>{text(f.en, f.ar)}<input aria-label={text(f.en, f.ar)} className="input" type="number" min={f.min} max={f.max} step={f.step ?? 0.01} value={input[f.key]} disabled={busy} onChange={e => update(f.key, Math.min(f.max, Math.max(f.min, Number(e.target.value))))} /></label>)
  return <form className="form-stack metric-trial" dir={language === 'ar' ? 'rtl' : 'ltr'} onSubmit={e => { e.preventDefault(); void run() }}>
    <p>{text('Planning basis: 25 × 15 m (375 m²). All existing rectangular benches keep their 2 × 1 m dimensions and may move. Round tables may be replaced. Project size applies to every group in this trial; oversized projects get separate floor space beside their bench.', 'الأساس المعتمد للتجربة: 25 × 15 م (375 م²). كل الطاولات المستطيلة الحالية تبقى 2 × 1 م، ويتغير موقعها فقط. الدائرية يمكن استبدالها. حجم المشروع ينطبق على كل المجموعات؛ المشروع الأكبر من الطاولة نحجز له حيّزاً أرضياً بجانبها.')}</p>
    <label><input type="checkbox" checked={input.allowSmaller} disabled={busy} onChange={e => update('allowSmaller', e.target.checked)} /> {text('Propose smaller new tables in remaining space', 'اقتراح طاولات جديدة أصغر في الفراغ المتبقي')}</label>
    <div className="sandbox-fields">{controls(fields)}
      <label>{text('Maximum groups allowed per table', 'أقصى مجموعات مسموحة لكل طاولة')}<select className="input" aria-label={text('Maximum groups allowed per table', 'أقصى مجموعات مسموحة لكل طاولة')} value={input.capacity} disabled={busy} onChange={e => update('capacity', Number(e.target.value))}><option value={1}>1</option><option value={2}>2</option></select></label>
    </div>
    <details><summary>{text('Table, working clearance and reserved space', 'أبعاد الطاولة وفراغ العمل والمساحات المحجوزة')}</summary><p>{text('Clearance and service-strip values are editable planning assumptions, not building-code requirements.', 'قيم الفراغات وشريط الخدمات افتراضات تخطيط قابلة للتعديل، وليست اشتراطات بناء معتمدة.')}</p><div className="sandbox-fields">{controls(advanced)}</div></details>
    <button className="btn btn-primary" type="submit" disabled={busy}>{busy ? text('Calculating…', 'جارٍ الحساب…') : text('Calculate space and capacity', 'احسب المساحة والسعة')}</button>
    {error && <p role="alert">{text('Could not calculate. Check the dimensions and try again.', 'تعذّر الحساب. تحقق من الأبعاد وحاول مجدداً.')}</p>}
    {result && <section aria-live="polite">
      <p>{text('Room area', 'مساحة الورشة')}: <strong>{result.roomArea} m²</strong> · {text('Work zone after reserved areas', 'منطقة العمل بعد حجز الممرات والخدمات')}: {result.usableArea.toFixed(2)} m²</p>
      <p><strong>{text('Capacity of the proposed layout', 'السعة المحسوبة لهذا الاقتراح')}: {result.maximumGroups} {text('groups', 'مجموعة')}</strong></p>
      {!result.fixedFurnitureFits && <p role="alert">{text('The fixed benches themselves do not fit with these clearances. Their dimensions and count have not been reduced.', 'الطاولات الثابتة نفسها لا تسع مع الفراغات المدخلة. لم نصغّر قياساتها أو نقلّل عددها.')}</p>}
      {result.unplacedGroups > 0 ? <p className="metric-limit" role="alert">{text('Does not fit', 'العدد لا يسع')}: {result.options.groupCount} {text('requested', 'مطلوبة')}؛ {text('fits', 'يسع')} {result.placedGroups}، {text('unplaced', 'بلا مكان')} {result.unplacedGroups}. {text('Adding more tables cannot fix a space deficit.', 'زيادة الطاولات لا تحل نقص المساحة.')}</p> : <p>{text('Fits within the entered geometric assumptions', 'يسع ضمن الافتراضات الهندسية المدخلة')}: {result.placedGroups} / {result.options.groupCount}</p>}
      <p>{text('Groups per station permitted by project footprint', 'المجموعات لكل محطة حسب حجم المشروع')}: {result.groupsPerTable}. {result.groupsPerTable < result.options.capacity && text('The project is too large to share this table with a second group.', 'حجم المشروع لا يسمح بمشاركة الطاولة مع مجموعة ثانية.')}</p>
      <p>{text('Preserved fixed benches (2 × 1 m)', 'الطاولات الثابتة المحفوظة (2 × 1 م)')}: {result.fixedTableCount} · {text('New proposed tables', 'طاولات جديدة مقترحة')}: {result.newTables}</p>
      <p>{text('Round tables proposed for replacement', 'دائرية مقترح استبدالها')}: {result.replacedRoundTables} · {text('Additional tables beyond replacements', 'طاولات إضافية فوق الاستبدال')}: {result.additionalTablesNeeded}</p>
      {!!result.unusedRoundTables && <p>{text('Round tables not retained in this proposed room layout', 'طاولات دائرية غير مستخدمة في مخطط الغرفة المقترح')}: {result.unusedRoundTables}</p>}
      <ul>{result.tableProposals.map(p => <li key={`${p.width}x${p.depth}`}>{p.count} × <strong>{p.width} × {p.depth} m</strong> — {p.smaller ? text('smaller proposed table', 'طاولة أصغر مقترحة') : text('standard-size new table', 'طاولة جديدة بالقياس الأساسي')}</li>)}</ul>
      {!!result.spareShortfall && <p>{text('Unavailable spare places', 'أماكن احتياطية غير متاحة')}: {result.spareShortfall}</p>}
      <MetricFloor plan={result} />
      <small>{text('Blue: circulation. Grey: reserved services. Green: working zones. Purple borders: smaller proposed benches. Capacity is for evaluated parallel-row layouts with uniform projects, not a proof of global optimal packing or certified safety/egress. Room and clearance values are planning assumptions. No data is saved.', 'الأزرق للممرات، الرمادي للخدمات، والأخضر لحيّز العمل؛ الإطار البنفسجي لطاولة أصغر مقترحة. السعة تخص توزيعات الصفوف المدروسة والمشاريع موحدة الحجم، وليست برهاناً على أفضل رص عالمي أو اعتماد سلامة ومخارج. الأبعاد والفراغات افتراضات تخطيط. لا تُحفظ بيانات.')}</small>
    </section>}
  </form>
}

function MetricFloor({ plan }: { plan: MetricPlan }) {
  const { options: o, workZone: z } = plan
  const { language } = useI18n()
  const ar = language === 'ar'
  return <svg className="metric-floor" role="img" aria-label={ar ? 'مخطط المساحة بالأمتار' : 'Metric planning diagram'} viewBox={`0 0 ${o.roomWidth} ${o.roomDepth}`}>
    <rect width={o.roomWidth} height={o.roomDepth} fill="#f7f4ec" stroke="#526648" strokeWidth="0.08" />
    <rect x={o.wallMargin} y={o.wallMargin} width={o.aisle} height={Math.max(0, o.roomDepth - o.wallMargin * 2 - o.serviceDepth)} fill="#c5dce8" />
    <rect x={o.wallMargin} y={o.wallMargin} width={Math.max(0, o.roomWidth - o.wallMargin * 2)} height={o.aisle} fill="#c5dce8" />
    <rect x={o.wallMargin} y={Math.max(0, o.roomDepth - o.wallMargin - o.serviceDepth)} width={Math.max(0, o.roomWidth - o.wallMargin * 2)} height={Math.min(o.serviceDepth, o.roomDepth)} fill="#c9ccc6" />
    <rect x={z.x} y={z.y} width={z.width} height={z.depth} fill="#e4eef1" />
    {plan.placements.map((p, i) => <g key={i} data-metric-station={i}>
      <rect x={p.x} y={p.y} width={p.width} height={p.depth} rx="0.06" fill={p.groups.length ? '#dce8ce' : '#eef0e9'} stroke="#708763" strokeWidth="0.035" />
      <title>{p.fixedId ? `${p.fixedId} · 2 × 1 m` : `${p.tableWidth} × ${p.tableDepth} m`}</title>
      <rect x={p.x + p.table.x} y={p.y + p.table.y} width={p.table.width} height={p.table.depth} fill="#dec49b" stroke={p.smaller ? '#875aaf' : '#a88e66'} strokeWidth={p.smaller ? '0.08' : '0.035'} />
      {p.project && <rect x={p.x + p.project.x} y={p.y + p.project.y} width={p.project.width} height={p.project.depth} fill="none" stroke="#477f94" strokeWidth="0.035" strokeDasharray="0.1 0.08" />}
      <text x={p.x + p.width / 2} y={p.y + p.depth / 2} textAnchor="middle" dominantBaseline="central" fontSize={Math.min(0.38, p.width / 4)} fill="#293a23">{p.groups.map(n => `#${n}`).join(' · ') || '—'}</text>
    </g>)}
  </svg>
}
