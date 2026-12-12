import { useEffect, useState } from "react";
import { View } from "react-native";
import { AppText, Button } from "@/components";
import { Panel, kit } from "@/components/MobileKit";
import { authClient } from "@/features/auth/client";
import { SlidePage } from "./PresentationEditor";
import DeckEngine from "./DeckEngine";
import type { DeckEngineProps, DeckEngineReply } from "./deckEngineTypes";
import type { Deck } from "@/domain/presentation/presentations";
export function OriginalPresentationNative({
  projectId,
  width,
}: {
  projectId: string;
  width: number;
}) {
  const [request, setRequest] = useState<DeckEngineProps["request"]>(null),
    [deck, setDeck] = useState<Deck | null>(null),
    [index, setIndex] = useState(0),
    [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    // Clear the previous project file immediately when its external identity changes.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDeck(null);
    setIndex(0);
    setError("");
    authClient
      .authorizedRequest<{ base64: string; name: string }>(
        "/projects/" + projectId + "/report-sources/PRESENTATION",
      )
      .then((f) => {
        if (active)
          setRequest({
            id: "source-" + Date.now(),
            operation: "import",
            base64: f.base64,
            name: f.name,
          });
      })
      .catch(() => {
        if (active) setError("Could not load the original presentation. Retry by reopening.");
      });
    return () => {
      active = false;
    };
  }, [projectId]);
  function result(reply: DeckEngineReply) {
    if (reply.type === "ready" || reply.id !== request?.id) return;
    setRequest(null);
    if (reply.type === "error") setError(reply.message);
    else if (reply.deck) setDeck(reply.deck);
  }
  return (
    <Panel>
      <DeckEngine request={request} onResult={result} />
      <AppText variant="heading">Original presentation · العرض الأصلي</AppText>
      {error ? (
        <AppText accessibilityRole="alert">{error}</AppText>
      ) : !deck ? (
        <AppText>Loading original slides…</AppText>
      ) : (
        <>
          <AppText>
            {index + 1} / {deck.slides.length} · Read only
          </AppText>
          <SlidePage deck={deck} index={index} width={width} />
          <View style={kit.wrap}>
            <Button title="Previous" disabled={!index} onPress={() => setIndex((i) => i - 1)} />
            <Button
              title="Next"
              disabled={index >= deck.slides.length - 1}
              onPress={() => setIndex((i) => i + 1)}
            />
          </View>
        </>
      )}
    </Panel>
  );
}
