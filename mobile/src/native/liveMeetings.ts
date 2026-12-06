import { createContext, useContext } from "react";
import type { MeetingUnreadCounts } from "../../../shared/meetings/attention";
import type { MeetingNote } from "../../../shared/contracts/meetings";

/** Sprint 5 meeting details the original StudentMeetingsPanel shows when it runs on the live API. */
export type LiveMeetingsExtras = {
  unread: MeetingUnreadCounts;
  loading: boolean;
  notes: (id: string) => MeetingNote[];
  addNote: (id: string, body: string, visibility: "PRIVATE" | "PUBLIC") => Promise<boolean>;
  deleteNote: (id: string, note: MeetingNote) => Promise<boolean>;
  cancel: (id: string, reason: string) => Promise<boolean>;
  openChat: () => void;
  typeLabel: (id: string) => string;
  error: string;
};
export const LiveMeetingsContext = createContext<LiveMeetingsExtras | null>(null);
export const useLiveMeetings = () => useContext(LiveMeetingsContext);
