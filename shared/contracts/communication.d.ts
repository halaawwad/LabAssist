/** Shared foundation types; these are not yet exposed by the legacy message APIs. */
export type CommunicationGroupScope = 'MANUAL' | 'PROJECT_STUDENTS' | 'PROJECT_SUPERVISOR';
export type CommunicationAttachmentKind = 'FILE' | 'VOICE';

export type CommunicationUserFilter = 'all' | 'students' | 'supervisors' | 'staff' | 'my-students' | 'my-supervisors';
export interface CommunicationUser {
  id: string;
  fullName: string;
  role: string;
  accountNumber: string | null;
}
export interface OpenDirectConversationRequest { peerId: string; }
export interface SendDirectMessageRequest { requestId: string; body: string; }
export interface DirectMessagePreview {
  id: string;
  senderId: string;
  sequence: string;
  createdAt: string;
  body: string | null;
  deletedForEveryone: boolean;
  edited: boolean;
  forwarded: boolean;
  starred: boolean;
  replyToId: string | null;
  reactions: CommunicationReaction[];
  attachments: CommunicationAttachment[];
  readByAccountIds: string[];
}
/** History is ordered newest first; pass the last sequence as before to fetch the next page. */
export interface CommunicationHistoryQuery { before?: string; }
export interface CommunicationConversation {
  id: string;
  kind: 'DIRECT' | 'GROUP' | 'PROJECT';
  name: string;
  peerId: string | null;
  peerName: string | null;
  peerRole: string | null;
  lastMessage: string | null;
  lastActivity: string | null;
  unread: number;
  muted: boolean;
  mutedUntil: string | null;
}
export interface CreateCommunicationGroupRequest { name: string; members: string[]; }
export interface RenameCommunicationGroupRequest { name: string; }
export interface CommunicationGroupMemberRequest { accountId: string; }
export interface MarkCommunicationReadRequest { messageId: string; }
export interface CommunicationUnreadCount { total: number; }
export interface ReplyMessageRequest { requestId: string; body: string; replyToId: string; }
export interface ForwardMessageRequest { requestId: string; sourceMessageId: string; }
export interface EditMessageRequest { body: string; }
export interface SetMessageReactionRequest { reaction: string; }
export type CommunicationMuteDuration = 'off' | '8h' | '1w' | 'indefinite';
export interface SetCommunicationMuteRequest { duration: CommunicationMuteDuration; }
export interface CommunicationPin { messageId: string; pinnedBy: string; createdAt: string; }
export interface UploadedCommunicationFile { id: string; name: string; mime: string; size: number; }
export interface SendCommunicationFilesRequest { requestId: string; files: string[]; body?: string; voiceFileId?: string; durationMs?: number; }
export interface CommunicationMediaFile { messageId: string; fileId: string; name: string; mime: string; size: string; createdAt: string; }

export interface CommunicationAttachment {
  fileId: string;
  kind: CommunicationAttachmentKind;
  name: string;
  mimeType: string;
  durationMs: number | null;
}

export interface CommunicationReaction {
  accountId: string;
  reaction: string;
}

export interface CommunicationMessage {
  id: string;
  conversationId: string;
  senderId: string;
  sequence: string;
  createdAt: string;
  replyToId: string | null;
  /** The source conversation and original sender must not be exposed. */
  forwarded: boolean;
  /** Globally deleted messages are rendered as a placeholder. */
  body: string | null;
  deletedForEveryone: boolean;
  attachments: CommunicationAttachment[];
  reactions: CommunicationReaction[];
  readByAccountIds: string[];
}
