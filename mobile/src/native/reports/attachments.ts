import { Platform } from "react-native";
import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import type { ReportAttachment } from "@/domain/workspace";
export async function attachmentURI(uri: string, mime: string) {
  if (Platform.OS === "web") {
    const bytes = new Uint8Array(await (await fetch(uri)).arrayBuffer());
    let binary = "";
    for (let i = 0; i < bytes.length; i += 32768)
      binary += String.fromCharCode(...bytes.subarray(i, i + 32768));
    return `data:${mime};base64,${btoa(binary)}`;
  }
  return `data:${mime};base64,${await new File(uri).base64()}`;
}
export async function downloadAttachment(attachment: ReportAttachment) {
  if (Platform.OS === "web") {
    const link = document.createElement("a");
    link.href = attachment.uri;
    link.download = attachment.name;
    document.body.append(link);
    link.click();
    link.remove();
    return;
  }
  const file = new File(Paths.cache, attachment.name.replace(/[^a-zA-Z0-9._-]/g, "_"));
  await file.write(Uint8Array.from(atob(attachment.uri.split(",")[1]), (c) => c.charCodeAt(0)));
  if (!(await Sharing.isAvailableAsync())) throw Error("Sharing is unavailable on this device.");
  await Sharing.shareAsync(file.uri, { mimeType: attachment.mime });
}
