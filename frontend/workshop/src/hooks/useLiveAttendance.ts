import { useEffect, useState } from 'react'
import { apiMode, webClient } from '../../../../shared/auth/web-session'
import type { AttendanceDay, AttendanceTerm } from '../../../../shared/contracts/workshop-attendance'

export function useLiveAttendance() {
  const [data, setData] = useState<AttendanceDay | null>(null)
  const [error, setError] = useState(false)
  const [attempt, setAttempt] = useState(0)
  useEffect(() => {
    if (!apiMode(import.meta.env)) return
    let active = true
    const client = webClient(import.meta.env)
    const day = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Hebron', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    setError(false)
    client.authorizedRequest<AttendanceTerm[]>('/workshop-attendance/terms').then(terms => {
      if (!terms.length) return null
      return client.authorizedRequest<AttendanceDay>(`/workshop-attendance/day?termId=${encodeURIComponent(terms[0].id)}&day=${day}`)
    }).then(result => { if (active) setData(result) }).catch(() => { if (active) setError(true) })
    return () => { active = false }
  }, [attempt])
  return { data, error, retry: () => setAttempt(value => value + 1) }
}
