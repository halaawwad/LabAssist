-- Prisma requires composite uniqueness for these one-to-one relations.
-- The leading message_id primary key already guarantees these constraints.
SET search_path=labassist_student,public;
ALTER TABLE chat_message_deletions ADD CONSTRAINT chat_deletion_message_sender_key UNIQUE(message_id,sender_id);
ALTER TABLE chat_message_pins ADD CONSTRAINT chat_pin_message_conversation_key UNIQUE(message_id,conversation_id);
