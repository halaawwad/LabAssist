export function attendanceNoticeText(body: string, arabic: boolean): string {
  if (!arabic) return body;
  return body
    .replace("Attendance corrected to present on ", "تم تصحيح الحضور إلى حاضر بتاريخ ")
    .replace("Absent on ", "غياب بتاريخ ")
    .replace("Absent students on ", "الطلاب الغائبون بتاريخ ")
    .replace("Attendance correction on ", "تصحيح الحضور بتاريخ ")
    .replace("No assigned students absent", "لا يوجد طلاب مكلّفون غائبون")
    .replace("Group: ", "المجموعة: ")
    .replace("; Project: ", "؛ المشروع: ")
    .replace("; Full-group absence: ", "؛ فترة غياب المجموعة: ")
    .replace("; Responsible supervisors: ", "؛ المشرفون المسؤولون: ")
    .replace(" to ", " إلى ");
}
