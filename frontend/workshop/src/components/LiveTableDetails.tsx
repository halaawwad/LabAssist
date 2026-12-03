import type { LiveTable, TableProject } from '../api/workshopTables'

export function groupIdentifier(group: { name: string; projectNumber: string | null; members?: { name: string }[] }) {
  return group.projectNumber?.trim() || group.name.trim() || group.members?.map(member => member.name).join(', ') || 'Unnamed group'
}

export function eligibleGroups(projects: TableProject[], table: LiveTable, termId: string) {
  return projects.filter(group => group.termId === termId &&
    (group.tableId === table.id || table.assignments.length < table.capacity))
}

export function TableGroups({ table }: { table: LiveTable }) {
  const visible = table.assignments.filter(group => group.projectId !== null)
  if (!visible.length) return null
  return <>
    <span className="floor-code live-group-labels">{visible.map(group =>
      <span key={group.projectId}>{groupIdentifier(group)}</span>)}</span>
    <span className="live-table-details" role="tooltip">{visible.map(group =>
      <span className="live-table-detail-group" key={group.projectId}>
        <strong>{groupIdentifier(group)}{group.projectNumber ? ` · ${group.name}` : ''}</strong>
        {group.members.map(member => <span key={member.id}>{member.name}</span>)}
      </span>)}</span>
  </>
}

export function GroupSelector({ groups, value, onChange, loading, failed = false, ar }: {
  groups: TableProject[]; value: string; onChange: (value: string) => void; loading: boolean; failed?: boolean; ar: boolean
}) {
  return <label>{ar ? 'المجموعة' : 'Group'}
    <select className="input" value={value} onChange={event => onChange(event.target.value)} disabled={loading || !groups.length}>
      <option value="">{ar ? 'اختر مجموعة' : 'Select a group'}</option>
      {groups.map(group => <option key={group.id} value={group.id}>{group.projectNumber && group.name.trim() ? `${group.projectNumber} · ${group.name}` : groupIdentifier(group)}</option>)}
    </select>
    {failed ? <span role="alert">{ar ? 'تعذّر تحميل المجموعات. أعد المحاولة.' : 'Could not load groups. Please retry.'}</span> : loading ? <span role="status">{ar ? 'جارٍ تحميل المجموعات…' : 'Loading groups…'}</span> :
      !groups.length && <span>{ar ? 'لا توجد مجموعات مؤهلة لهذا الفصل.' : 'No eligible groups available for this term.'}</span>}
  </label>
}
