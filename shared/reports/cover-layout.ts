/** A4 PDF points measured from the supplied CropBot reference. */
export const COVER = {
  width: 595.28,
  height: 841.89,
  titleTop: 164,
  titleSize: 24.8,
  subtitleTop: 215,
  subtitleSize: 17.2,
  markTop: 253,
  markSize: 34,
  peopleLeft: 155.9,
  peopleTop: 310,
  nameIndent: 14.2,
  bodySize: 12,
  lineHeight: 18,
  nameGap: 18,
  supervisorTop: 398,
  yearTop: 732,
} as const;
export const coverYear = (date: string) => /^\d{4}/.exec(date)?.[0] ?? "";

export const engineeringDepartment = (name: string) =>
  name.trim()
    ? name.trim() + (/engineering/i.test(name) ? " Department" : " Engineering Department")
    : "";
