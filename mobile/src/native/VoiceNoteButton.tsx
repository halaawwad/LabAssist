import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Mic, Square, X } from "lucide-react-native";
import {
  RecordingPresets,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  useAudioRecorder,
} from "expo-audio";
import { AppText } from "@/components";
import { TouchTarget as Pressable } from "@/components/TouchTarget";
import { useCopy } from "@/components/MobileKit";

type Voice = { uri: string; durationMs: number } | null;

/** Voice-note control sized like the original composer icons (Sprint 5 voice messages). */
export function VoiceNoteButton({
  onVoice,
  onError,
}: {
  onVoice: (voice: Voice) => void;
  onError: () => void;
}) {
  const t = useCopy();
  const recorder = useAudioRecorder(RecordingPresets.HIGH_QUALITY);
  const [recording, setRecording] = useState(false),
    [ready, setReady] = useState<Voice>(null);
  const started = useRef(0),
    alive = useRef(true),
    busy = useRef(false);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      if (recorder.getStatus().isRecording) void recorder.stop().catch(() => undefined);
      void setAudioModeAsync({ allowsRecording: false }).catch(() => undefined);
    };
  }, [recorder]);
  const start = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (!(await requestRecordingPermissionsAsync()).granted) throw Error("permission");
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      if (!alive.current) return;
      recorder.record();
      started.current = Date.now();
      setRecording(true);
      setReady(null);
      onVoice(null);
    } catch {
      onError();
    } finally {
      busy.current = false;
    }
  };
  const stop = async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false });
      const voice = recorder.uri
        ? { uri: recorder.uri, durationMs: Math.min(Date.now() - started.current, 86_400_000) }
        : null;
      setReady(voice);
      onVoice(voice);
    } catch {
      onError();
    } finally {
      setRecording(false);
      busy.current = false;
    }
  };
  const seconds = ready ? Math.max(1, Math.round(ready.durationMs / 1000)) : 0;
  return (
    <View style={{ flexDirection: "row", alignItems: "center" }}>
      {ready && (
        <View style={{ flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 6 }}>
          <AppText style={{ fontSize: 12, color: "#58664f" }}>
            {t("Voice", "صوت")} {Math.floor(seconds / 60)}:{String(seconds % 60).padStart(2, "0")}
          </AppText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={t("Remove voice note", "إزالة الرسالة الصوتية")}
            onPress={() => {
              setReady(null);
              onVoice(null);
            }}
            style={{ width: 32, height: 32, alignItems: "center", justifyContent: "center" }}
          >
            <X size={15} color="#718164" />
          </Pressable>
        </View>
      )}
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={
          recording
            ? t("Stop recording", "إيقاف التسجيل")
            : t("Record a voice note", "تسجيل رسالة صوتية")
        }
        onPress={() => void (recording ? stop() : start())}
        style={{
          width: 44,
          height: 44,
          alignItems: "center",
          justifyContent: "center",
          borderRadius: 14,
          backgroundColor: recording ? "#f6e3df" : "transparent",
        }}
      >
        {recording ? (
          <Square size={18} color="#b15b4e" fill="#b15b4e" />
        ) : (
          <Mic size={21} color="#839173" />
        )}
      </Pressable>
    </View>
  );
}
