export type WorkshopAttendanceStatus = "PRESENT" | "ABSENT";
export interface PersonalAttendanceDay {
  day: string;
  status: WorkshopAttendanceStatus;
  revision: number;
}
export interface PersonalAttendanceTerm {
  termId: string;
  name: string;
  startsOn: string;
  endsOn: string | null;
  days: PersonalAttendanceDay[];
}
export interface AttendanceTerm { id: string; name: string; startsOn: string; endsOn: string | null }
export interface AttendanceStudent { id: string; name: string; universityNumber: string; project: string | null; status: WorkshopAttendanceStatus | null; revision: number; absences: number }
export interface AttendanceDay { termId: string; day: string; revision: number; confirmed: boolean; students: AttendanceStudent[] }
export interface AttendanceNotice { id: string; body: string; createdAt: string; readAt: string | null }
export type SupervisedAttendanceStudent = {
  id: string;
  name: string;
  universityNumber: string | null;
  project: string;
  termId: string;
  termName: string;
  days: { day: string; status: "PRESENT" | "ABSENT" }[];
};
