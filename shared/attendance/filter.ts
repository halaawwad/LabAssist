import type { SupervisedAttendanceStudent } from '../contracts/workshop-attendance'

export function supervisedStatusOn(student: SupervisedAttendanceStudent, day: string) {
  return student.days.find(record => record.day === day)?.status ?? 'PENDING'
}

export function filterSupervisedStudents(students: SupervisedAttendanceStudent[], day: string, query: string, project: string, attendance: string) {
  const search = query.trim().toLocaleLowerCase()
  return students.filter(student =>
    `${student.name} ${student.universityNumber ?? ''} ${student.project}`.toLocaleLowerCase().includes(search) &&
    (project === 'all' || student.project === project) &&
    (attendance === 'all' || supervisedStatusOn(student, day) === attendance),
  )
}
