import { createContext, useContext, type ReactNode } from "react";
import type { ImageSourcePropType } from "react-native";
import type { CommunicationMuteDuration } from "../../../shared/contracts/communication";

export type LiveAttachment = { uri: string; name: string; mime: string };
export type LiveMember = { id: string; name: string; role: string };

/**
 * Sprint 5 messaging capabilities the original NativeMessages screen shows when it runs against the
 * live API. In demo mode the context is absent and the screen behaves exactly as before.
 */
export type LiveMessagingExtras = {
  readOnly: boolean;
  typing: boolean;
  connected: boolean;
  muted: boolean;
  isGroup: boolean;
  members: LiveMember[];
  editingId: string | null;
  pinned: (id: string) => boolean;
  pinnedIds: string[];
  starredMessages: { id: string; conversationId: string; senderId: string; createdAt: string; body: string | null }[];
  edited: (id: string) => boolean;
  deleted: (id: string) => boolean;
  reactions: (id: string) => { emoji: string; count: number; mine: boolean }[];
  react: (id: string, emoji: string | null) => Promise<boolean>;
  togglePin: (id: string) => Promise<boolean>;
  remove: (id: string, everyone: boolean) => Promise<boolean>;
  forward: (id: string, destination: string) => Promise<boolean>;
  startEdit: (id: string) => string;
  cancelEdit: () => void;
  mute: (duration: CommunicationMuteDuration) => Promise<boolean>;
  leave: () => Promise<boolean>;
  searchPeople: (query: string) => Promise<LiveMember[]>;
  addMember: (id: string) => Promise<boolean>;
  removeMember: (id: string) => Promise<boolean>;
  createGroup: (name: string, members: string[]) => Promise<boolean>;
  openFile: (file: LiveAttachment) => Promise<void>;
  imageSource: (file: LiveAttachment) => ImageSourcePropType;
  voice: ReactNode;
  voiceReady: boolean;
};

export const LiveMessagingContext = createContext<LiveMessagingExtras | null>(null);
export const useLiveMessaging = () => useContext(LiveMessagingContext);
export const REACTIONS = ["👍", "❤️", "😂", "😮", "🙏"];
