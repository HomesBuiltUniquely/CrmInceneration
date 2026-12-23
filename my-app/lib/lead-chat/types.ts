/** Messages can be edited or deleted only within this window of createdAt. */
export const LEAD_CHAT_EDIT_WINDOW_MS = 60 * 60 * 1000;

export type ChatActor = {
  id: string;
  username: string;
  name: string;
};

export type LeadChatRecord = {
  /** Thread key (business lead identifier). */
  id: string;
  leadId: string;
  leadIdentifier: string;
  createdAt: string;
  updatedAt: string;
};

export type ReplyPreview = {
  id: string;
  senderName: string;
  senderUsername: string;
  preview: string;
  isDeleted: boolean;
};

export type LeadChatMessageDto = {
  id: string;
  chatId: string;
  senderId: string;
  senderName: string;
  senderUsername: string;
  message: string;
  replyToMessageId: string | null;
  replyTo: ReplyPreview | null;
  mentionedUserIds: string[];
  isEdited: boolean;
  editedAt: string | null;
  isDeleted: boolean;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
  canEdit: boolean;
  canDelete: boolean;
  seenByUserIds?: string[];
  /** Resolved reader display info from Hub (when available). */
  seenBy?: Array<{ id: string; name: string; username: string }>;
};

export type LeadChatPinDto = {
  id: string;
  chatId: string;
  messageId: string;
  pinnedBy: string;
  pinnedByName: string;
  pinnedAt: string;
  senderName: string;
  preview: string;
};

export type MentionUser = {
  id: string;
  username: string;
  name: string;
  role?: string;
};

export type LeadChatThread = {
  chat: LeadChatRecord;
  messages: LeadChatMessageDto[];
  pins: LeadChatPinDto[];
  searchResults: LeadChatMessageDto[];
  viewer: ChatActor;
  revision: string;
};
