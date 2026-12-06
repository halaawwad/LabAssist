/** Bilingual titles for Sprint 5 meeting notification kinds (in-app only). */
export const MEETING_NOTIFICATION_KINDS = ["MEETING_INVITE", "MEETING_UPDATED", "MEETING_RESPONSE", "MEETING_REQUEST", "MEETING_REQUEST_RESPONSE", "MEETING_CONFIRMED", "MEETING_RESCHEDULED", "MEETING_CANCELLED", "MEETING_REMINDER"] as const;
export type MeetingNotificationKind = (typeof MEETING_NOTIFICATION_KINDS)[number];
const titles: Record<MeetingNotificationKind, [string, string]> = {
  MEETING_INVITE: ["Meeting invitation", "دعوة لاجتماع"],
  MEETING_UPDATED: ["Meeting details updated", "تم تحديث تفاصيل الاجتماع"],
  MEETING_RESPONSE: ["Student responded to a meeting", "رد طالب على اجتماع"],
  MEETING_REQUEST: ["New meeting request", "طلب اجتماع جديد"],
  MEETING_REQUEST_RESPONSE: ["Meeting request answered", "تم الرد على طلب الاجتماع"],
  MEETING_CONFIRMED: ["Meeting confirmed", "تم تأكيد الاجتماع"],
  MEETING_RESCHEDULED: ["Meeting rescheduled", "تمت إعادة جدولة الاجتماع"],
  MEETING_CANCELLED: ["Meeting cancelled", "تم إلغاء الاجتماع"],
  MEETING_REMINDER: ["Meeting reminder", "تذكير باجتماع"],
};
export const isMeetingNotification = (kind: string | null | undefined): kind is MeetingNotificationKind => !!kind && kind in titles;
export function meetingNotificationTitle(kind: MeetingNotificationKind, language: "en" | "ar" | "both" = "both", data: Record<string, unknown> = {}) {
  const [en, ar] = titles[kind];
  const lead: readonly [string, string] = kind === "MEETING_REMINDER" && data["reminder"] === "15M" ? ["Meeting starts in 15 minutes", "يبدأ الاجتماع خلال 15 دقيقة"] as const : kind === "MEETING_REMINDER" && data["reminder"] === "24H" ? ["Meeting tomorrow", "اجتماع غدًا"] as const : [en, ar] as const;
  return language === "en" ? lead[0] : language === "ar" ? lead[1] : `${lead[0]} · ${lead[1]}`;
}
