import { StarredMessages } from "../../../../shared/messaging/StarredMessages";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  FileText,
  Forward,
  Info,
  LogOut,
  MessageCircle,
  MessageSquarePlus,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Reply,
  Search,
  Send,
  Square,
  Star,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { webClient } from "../../../../shared/auth/web-session";
import { ActionMenu, ReactionPicker } from "../../../../shared/messaging/ActionMenu";
import {
  PEOPLE_FILTERS,
  PEOPLE_FILTER_LABELS,
  usePeopleSearch,
} from "../../../../shared/messaging/usePeopleSearch";
import {
  initialsOf,
  roleLabel,
  threadName,
  useMessaging,
  type Messaging,
  type MessagingMessage,
} from "../../../../shared/messaging/useMessaging";
import "./live-department-messages.css";

type Filter = "all" | "starred" | "unread" | "individual" | "groups";
const STAR_KEY = "labassist.department.starredConversations";
const readStars = (): string[] => {
  try {
    const raw = JSON.parse(localStorage.getItem(STAR_KEY) ?? "[]");
    return Array.isArray(raw) ? raw.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
};
type Dialog = "new" | "forward" | "pins" | "rename" | null;
const time = (iso: string) =>
  new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

/** The original Department Head Messages screen, connected to the Sprint 5 communication API. */
export function LiveDepartmentMessages() {
  const env = import.meta.env;
  const chat = useMessaging({
    client: webClient(env),
    base: String(env["VITE_API_URL"] || (env.DEV ? "http://127.0.0.1:3100/v1" : "")),
  });
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState<Filter>("all"),
    [details, setDetails] = useState(false),
    [mobileChat, setMobileChat] = useState(false),
    [search, setSearch] = useState(false),
    [messageQuery, setMessageQuery] = useState(""),
    [dialog, setDialog] = useState<Dialog>(null),
    [forwarding, setForwarding] = useState<MessagingMessage | null>(null),
    [toast, setToast] = useState(""),
    [stars, setStarsState] = useState<string[]>(readStars);
  const setStars = (next: string[]) => {
    setStarsState(next);
    try {
      localStorage.setItem(STAR_KEY, JSON.stringify(next));
    } catch {
      /* storage unavailable: keep the in-memory list */
    }
  };
  const body = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const draftRef = useRef<HTMLTextAreaElement>(null);
  const atBottom = useRef(true);
  const person = chat.current;
  const firstId = chat.threads[0]?.id;
  useEffect(() => {
    if (!chat.active && firstId) chat.open(firstId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstId]);
  useEffect(() => {
    const box = body.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  });
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(""), 3000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  const filtered = chat.threads.filter(
    (a) =>
      (filter === "all" ||
        (filter === "starred"
          ? stars.includes(a.id)
          : filter === "unread"
            ? a.unread > 0
            : filter === "groups"
              ? a.kind !== "DIRECT"
              : a.kind === "DIRECT")) &&
      `${threadName(a)} ${a.lastMessage ?? ""}`.toLowerCase().includes(query.toLowerCase()),
  );
  const readOnly = person?.kind === "PROJECT";
  const composing = chat.editing ?? chat.reply;
  const jump = (id: string) =>
    document
      .getElementById(`dh-message-${id}`)
      ?.scrollIntoView?.({ block: "center", behavior: "smooth" });
  const closeSearch = () => {
    setSearch(false);
    setMessageQuery("");
    chat.clearResults();
  };
  const subtitle = !person
    ? ""
    : chat.typing
      ? "typing…"
      : person.kind === "DIRECT"
        ? roleLabel(person.peerRole)
        : person.kind === "PROJECT"
          ? "Project updates · read only"
          : `${chat.members.length} members`;

  return (
    <section className={"dh-messages dh-live-messages " + (mobileChat ? "dh-chat-open" : "")}>
      <aside className="dh-conversations">
        <StarredMessages chat={chat} />
        <header>
          <h2>Messages</h2>
          <span>{chat.threads.length}</span>
          <button
            className="dh-new-message"
            aria-label="New message"
            title="New message"
            onClick={() => setDialog("new")}
          >
            <MessageSquarePlus size={18} />
          </button>
        </header>
        <label className="dh-search">
          <Search size={17} />
          <input
            aria-label="Search conversations"
            placeholder="Search your conversations..."
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="dh-filters">
          {(["all", "starred", "unread", "individual", "groups"] as Filter[]).map((id) => (
            <button
              key={id}
              className={filter === id ? "active" : ""}
              onClick={() => setFilter(id)}
            >
              {id === "all"
                ? "All"
                : id === "starred"
                  ? "Starred"
                  : id === "unread"
                    ? "Unread"
                    : id === "individual"
                      ? "Individual"
                      : "Groups"}
              {id === "starred" && stars.length > 0 && <b>{stars.length}</b>}
              {id === "unread" && chat.totals.unread > 0 && <b>{chat.totals.unread}</b>}
            </button>
          ))}
        </div>
        <div className="dh-contacts">
          {filtered.map((a) => (
            <button
              className={"dh-contact " + (chat.active === a.id ? "active" : "")}
              key={a.id}
              onClick={() => {
                chat.open(a.id);
                setMobileChat(true);
                closeSearch();
                atBottom.current = true;
              }}
            >
              <span className={"dh-avatar " + (a.peerRole === "WORKSHOP_MANAGER" ? "blue" : "")}>
                {initialsOf(threadName(a))}
              </span>
              <span className="dh-copy">
                <strong>{threadName(a)}</strong>
                <small>
                  {a.lastMessage ||
                    (a.lastActivity
                      ? "Attachment"
                      : a.kind === "DIRECT"
                        ? roleLabel(a.peerRole)
                        : "Group conversation")}
                </small>
              </span>
              <span className="dh-contact-meta">
                {stars.includes(a.id) && (
                  <Star size={11} fill="currentColor" aria-label="Starred" />
                )}
                {a.muted && <BellOff size={11} aria-label="Muted" />}
                {a.lastActivity && <small>{time(a.lastActivity)}</small>}
                {a.unread > 0 && <b className="dh-unread">{a.unread}</b>}
              </span>
            </button>
          ))}
          {!filtered.length && <p className="dh-empty-copy">No conversations match your search.</p>}
        </div>
        <footer>
          <MessageCircle size={22} />
          <p>
            A team, a question, an idea.<small>Keep the conversation going.</small>
          </p>
        </footer>
      </aside>
      <section className="dh-thread">
        <header>
          <button
            className="dh-mobile-back"
            aria-label="Back to conversations"
            onClick={() => setMobileChat(false)}
          >
            <ArrowLeft size={20} />
          </button>
          <span className="dh-avatar">{person ? initialsOf(threadName(person)) : "?"}</span>
          <div className="dh-copy">
            <h3>{person ? threadName(person) : "Select a conversation"}</h3>
            <p>
              {subtitle}
              {!chat.connected && <span className="dh-reconnecting"> · Reconnecting…</span>}
            </p>
          </div>
          {person && !readOnly && (
            <button
              aria-label="Search messages"
              className={search ? "selected" : ""}
              onClick={() => (search ? closeSearch() : setSearch(true))}
            >
              <Search size={19} />
            </button>
          )}
          <button
            aria-label="Conversation info"
            className={details ? "selected" : ""}
            onClick={() => setDetails(!details)}
          >
            <Info size={19} />
          </button>
          {person && !readOnly && (
            <ActionMenu
              label="More options"
              trigger={<MoreHorizontal size={19} />}
              items={[
                {
                  label: "Pinned messages",
                  icon: <Pin size={15} />,
                  onSelect: () => setDialog("pins"),
                },
                ...(person.muted
                  ? [
                      {
                        label: "Unmute",
                        icon: <Bell size={15} />,
                        onSelect: () => void chat.mute("off"),
                      },
                    ]
                  : [
                      {
                        label: "Mute for 8 hours",
                        icon: <BellOff size={15} />,
                        onSelect: () => void chat.mute("8h"),
                      },
                      {
                        label: "Mute for 1 week",
                        icon: <BellOff size={15} />,
                        onSelect: () => void chat.mute("1w"),
                      },
                      {
                        label: "Mute until I unmute",
                        icon: <BellOff size={15} />,
                        onSelect: () => void chat.mute("indefinite"),
                      },
                    ]),
                {
                  label: "Rename group",
                  icon: <Pencil size={15} />,
                  onSelect: () => setDialog("rename"),
                  hidden: person.kind !== "GROUP",
                },
                {
                  label: "Leave group",
                  icon: <LogOut size={15} />,
                  onSelect: () => void chat.leave(),
                  danger: true,
                  hidden: person.kind !== "GROUP",
                },
              ]}
            />
          )}
        </header>
        {search && (
          <form
            className="dh-search dh-message-search"
            onSubmit={(e) => {
              e.preventDefault();
              void chat.search(messageQuery);
            }}
          >
            <Search size={17} />
            <input
              autoFocus
              aria-label="Search message text"
              placeholder="Search messages... (Enter)"
              value={messageQuery}
              onChange={(e) => setMessageQuery(e.target.value)}
            />
            {chat.results && <small>{chat.results.length} results</small>}
            <button type="button" aria-label="Close message search" onClick={closeSearch}>
              <X size={17} />
            </button>
          </form>
        )}
        {chat.results && (
          <ul className="dh-search-results">
            {chat.results.map((r) => (
              <li key={r.id}>
                <button onClick={() => jump(r.id)}>{r.body}</button>
              </li>
            ))}
            {!chat.results.length && <li className="dh-empty-copy">No messages match.</li>}
          </ul>
        )}
        <div
          className="dh-message-body"
          ref={body}
          onLoadCapture={() => {
            const box = body.current;
            if (box && atBottom.current) box.scrollTop = box.scrollHeight;
          }}
          onScroll={(e) => {
            const box = e.currentTarget;
            atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
          }}
        >
          <span className="dh-date">Your department conversations</span>
          {person && !chat.messages.length && (
            <div className="dh-start">
              <span>
                <MessageCircle size={31} />
              </span>
              <h3>Good conversations start here.</h3>
              <p>Send a message to {threadName(person)}.</p>
            </div>
          )}
          {chat.messages.map((m, index) => {
            const mine = m.senderId === chat.account;
            const quoted = chat.replyTo(m);
            const seen = chat.seenBy(m);
            const myReaction = m.reactions.find((r) => r.accountId === chat.account)?.reaction;
            const grouped = Object.entries(
              m.reactions.reduce<Record<string, number>>(
                (all, r) => ({ ...all, [r.reaction]: (all[r.reaction] ?? 0) + 1 }),
                {},
              ),
            );
            const pinned = chat.pins.includes(m.id);
            return (
              <article
                id={`dh-message-${m.id}`}
                className={"dh-message " + (mine ? "" : "dh-incoming")}
                key={m.id}
              >
                {!m.deletedForEveryone && !readOnly && (
                  <span className="dh-bubble-tools">
                    <button
                      aria-label="Reply"
                      title="Reply"
                      onClick={() => {
                        chat.setReply(m);
                        draftRef.current?.focus();
                      }}
                    >
                      <Reply size={14} />
                    </button>
                    <button
                      aria-label="Forward"
                      title="Forward"
                      onClick={() => {
                        setForwarding(m);
                        setDialog("forward");
                      }}
                    >
                      <Forward size={14} />
                    </button>
                    <ActionMenu
                      label="Message actions"
                      align={mine ? "end" : "start"}
                      trigger={<MoreHorizontal size={14} />}
                      header={
                        <ReactionPicker
                          current={myReaction}
                          onPick={(emoji) => void chat.react(m, emoji)}
                        />
                      }
                      items={[
                        {
                          label: "Remove reaction",
                          icon: <X size={15} />,
                          onSelect: () => void chat.react(m, null),
                          hidden: !myReaction,
                        },
                        {
                          label: "Copy",
                          icon: <Copy size={15} />,
                          onSelect: () =>
                            void chat.copy(m).then((ok) => ok && setToast("Message copied.")),
                          hidden: !m.body,
                        },
                        {
                          label: m.starred ? "Unstar" : "Star",
                          icon: <span>&#9733;</span>,
                          onSelect: () => void chat.toggleStar(m),
                        },
                        {
                          label: pinned ? "Unpin" : "Pin",
                          icon: <Pin size={15} />,
                          onSelect: () => void chat.togglePin(m),
                        },
                        {
                          label: "Edit",
                          icon: <Pencil size={15} />,
                          onSelect: () => {
                            chat.startEdit(m);
                            draftRef.current?.focus();
                          },
                          hidden: !mine || !m.body,
                        },
                        {
                          label: "Delete for me",
                          icon: <Trash2 size={15} />,
                          onSelect: () => void chat.remove(m, false),
                        },
                        {
                          label: "Delete for everyone",
                          icon: <Trash2 size={15} />,
                          onSelect: () => void chat.remove(m, true),
                          danger: true,
                          hidden: !mine,
                        },
                      ]}
                    />
                  </span>
                )}
                {!mine &&
                  person?.kind !== "DIRECT" &&
                  chat.messages[index - 1]?.senderId !== m.senderId && (
                    <strong className="dh-sender">{chat.nameOf(m.senderId)}</strong>
                  )}
                {m.forwarded && (
                  <small className="dh-forwarded">
                    <Forward size={11} /> Forwarded
                  </small>
                )}
                {m.replyToId && (
                  <button className="dh-quote" onClick={() => jump(m.replyToId!)}>
                    <strong>{quoted ? chat.nameOf(quoted.senderId) : ""}</strong>
                    <span>
                      {quoted
                        ? quoted.deletedForEveryone
                          ? "This message was deleted."
                          : quoted.body || quoted.attachments[0]?.name
                        : "…"}
                    </span>
                  </button>
                )}
                {!m.deletedForEveryone &&
                  m.attachments.map((f) =>
                    f.kind === "VOICE" ? (
                      <span className="dh-voice" key={f.fileId}>
                        <Mic size={15} />
                        {chat.fileUrl(f.fileId) ? (
                          <audio controls src={chat.fileUrl(f.fileId)} aria-label="Voice note" />
                        ) : (
                          <small>Voice note…</small>
                        )}
                      </span>
                    ) : (
                      <button
                        className="dh-file"
                        key={f.fileId}
                        onClick={() => void chat.openFile(f.fileId, f.name, f.mimeType)}
                      >
                        {f.mimeType.startsWith("image/") && chat.fileUrl(f.fileId) ? (
                          <img src={chat.fileUrl(f.fileId)} alt="" />
                        ) : (
                          <FileText size={17} />
                        )}
                        <span>{f.name}</span>
                      </button>
                    ),
                  )}
                {m.deletedForEveryone ? (
                  <p className="dh-deleted">This message was deleted.</p>
                ) : m.body ? (
                  <p dir="auto">{m.body}</p>
                ) : null}
                {grouped.length > 0 && (
                  <span className="dh-reactions">
                    {grouped.map(([emoji, n]) => (
                      <span key={emoji} className={myReaction === emoji ? "mine" : ""}>
                        {emoji}
                        {n > 1 ? ` ${n}` : ""}
                      </span>
                    ))}
                  </span>
                )}
                <footer>
                  {m.starred && <span aria-label="Starred">&#9733;</span>}
                  {pinned && <Pin size={11} aria-label="Pinned" />}
                  {m.edited && !m.deletedForEveryone && <small>Edited</small>}
                  <time>{time(m.createdAt)}</time>
                  {mine &&
                    (seen.length ? (
                      <CheckCheck size={13} aria-label={`Seen by ${seen.join(", ")}`} />
                    ) : (
                      <Check size={12} />
                    ))}
                </footer>
              </article>
            );
          })}
        </div>
        {chat.error && (
          <p role="alert">
            {chat.error}{" "}
            <button
              type="button"
              onClick={() => {
                chat.setError("");
                void chat.reload();
              }}
            >
              Retry
            </button>
          </p>
        )}
        {readOnly ? (
          <p className="dh-empty-copy">Project conversations are read only.</p>
        ) : (
          <>
            {composing && (
              <div className="dh-compose-context">
                {chat.editing ? <Pencil size={15} /> : <Reply size={15} />}
                <span>
                  <strong>
                    {chat.editing
                      ? "Editing your message"
                      : `Replying to ${chat.nameOf(chat.reply!.senderId)}`}
                  </strong>
                  <small>{composing.body || composing.attachments[0]?.name}</small>
                </span>
                <button aria-label="Cancel" onClick={chat.cancelCompose}>
                  <X size={15} />
                </button>
              </div>
            )}
            {chat.files.map((f, i) => (
              <div className="dh-compose-context" key={`${f.name}-${i}`}>
                <Paperclip size={15} />
                <span>
                  <strong>{f.name}</strong>
                </span>
                <button aria-label={`Remove ${f.name}`} onClick={() => chat.removeFile(i)}>
                  <X size={15} />
                </button>
              </div>
            ))}
            {(chat.voice || chat.recording) && (
              <div className="dh-compose-context">
                <Mic size={15} />
                {chat.recording ? (
                  <span className="dh-recording">Recording…</span>
                ) : (
                  <audio controls src={chat.voice!.url} aria-label="Voice note" />
                )}
                <button aria-label="Cancel voice note" onClick={chat.cancelVoice}>
                  <X size={15} />
                </button>
              </div>
            )}
            <form
              className="dh-composer"
              onSubmit={(e) => {
                e.preventDefault();
                atBottom.current = true;
                void chat.send();
              }}
            >
              <input
                className="dh-hidden-file"
                ref={fileRef}
                type="file"
                multiple
                tabIndex={-1}
                aria-hidden="true"
                onChange={(e) => {
                  chat.addFiles(Array.from(e.target.files ?? []));
                  e.target.value = "";
                }}
              />
              <button
                type="button"
                className="dh-compose-icon"
                aria-label="Attach files"
                title="Attach files"
                disabled={!person || !!chat.editing}
                onClick={() => fileRef.current?.click()}
              >
                <Paperclip size={18} />
              </button>
              <textarea
                ref={draftRef}
                aria-label="Message"
                placeholder="Write a message..."
                value={chat.draft}
                onChange={(e) => chat.setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    atBottom.current = true;
                    void chat.send();
                  }
                  if (e.key === "Escape") chat.cancelCompose();
                }}
                maxLength={4000}
                rows={1}
              />
              {chat.recording ? (
                <button
                  type="button"
                  className="dh-compose-icon dh-recording"
                  aria-label="Stop recording"
                  onClick={chat.stopRecording}
                >
                  <Square size={16} />
                </button>
              ) : (
                <button
                  type="button"
                  className="dh-compose-icon"
                  aria-label="Record a voice note"
                  title="Record a voice note"
                  disabled={!person || !!chat.editing}
                  onClick={() => void chat.startRecording()}
                >
                  <Mic size={18} />
                </button>
              )}
              <button
                disabled={
                  chat.sending || !person || (!chat.canSend && !(chat.editing && chat.draft.trim()))
                }
                aria-label="Send message"
              >
                <Send size={18} />
                <span>{chat.editing ? "Save" : "Send"}</span>
              </button>
            </form>
          </>
        )}
      </section>
      {details && person && (
        <aside className="dh-details">
          <button
            className="dh-close-info"
            aria-label="Close conversation info"
            onClick={() => setDetails(false)}
          >
            <X size={19} />
          </button>
          <span className="dh-avatar large">{initialsOf(threadName(person))}</span>
          <h2>{threadName(person)}</h2>
          <p>{person.kind === "DIRECT" ? roleLabel(person.peerRole) : subtitle}</p>
          <button
            className="dh-star-conversation"
            onClick={() =>
              setStars(
                stars.includes(person.id)
                  ? stars.filter((id) => id !== person.id)
                  : [...stars, person.id],
              )
            }
          >
            <Star size={17} fill={stars.includes(person.id) ? "currentColor" : "none"} />
            {stars.includes(person.id) ? "Unstar conversation" : "Star conversation"}
          </button>
          {!readOnly && (
            <button
              className="dh-star-conversation"
              onClick={() => void chat.mute(person.muted ? "off" : "8h")}
            >
              {person.muted ? <Bell size={17} /> : <BellOff size={17} />}
              {person.muted ? "Unmute conversation" : "Mute for 8 hours"}
            </button>
          )}
          {person.kind === "GROUP" && <DepartmentMembers chat={chat} />}
          {!readOnly && (
            <section>
              <h4>MEDIA &amp; FILES</h4>
              {chat.media.length ? (
                chat.media.map((f) => (
                  <button
                    className="dh-file dh-detail-file"
                    key={`${f.messageId}:${f.fileId}`}
                    onClick={() => void chat.openFile(f.fileId, f.name, f.mime)}
                  >
                    <FileText size={15} />
                    <span>{f.name}</span>
                  </button>
                ))
              ) : (
                <p>No files shared yet.</p>
              )}
            </section>
          )}
          {!readOnly && (
            <section>
              <h4>PINNED</h4>
              <button className="dh-file dh-detail-file" onClick={() => setDialog("pins")}>
                <Pin size={15} />
                <span>{chat.pins.length} pinned messages</span>
              </button>
            </section>
          )}
          {person.kind === "GROUP" && (
            <button className="dh-leave" onClick={() => void chat.leave()}>
              <LogOut size={16} /> Leave group
            </button>
          )}
        </aside>
      )}
      {dialog === "new" && <DepartmentNewMessage chat={chat} onClose={() => setDialog(null)} />}
      {dialog === "forward" && forwarding && (
        <DhDialog
          title="Forward message"
          subtitle="Choose a conversation. The original sender stays private."
          onClose={() => setDialog(null)}
        >
          {chat.threads
            .filter((c) => c.kind !== "PROJECT")
            .map((c) => (
              <button
                className="dh-contact"
                key={c.id}
                onClick={() => {
                  void chat
                    .forward(forwarding, c.id)
                    .then((ok) => ok && setToast(`Forwarded to ${threadName(c)}.`));
                  setDialog(null);
                }}
              >
                <span className="dh-avatar">{initialsOf(threadName(c))}</span>
                <span className="dh-copy">
                  <strong>{threadName(c)}</strong>
                  <small>
                    {c.kind === "DIRECT" ? roleLabel(c.peerRole) : "Group conversation"}
                  </small>
                </span>
              </button>
            ))}
        </DhDialog>
      )}
      {dialog === "pins" && person && (
        <DhDialog
          title="Pinned messages"
          subtitle={threadName(person)}
          onClose={() => setDialog(null)}
        >
          {chat.messages
            .filter((m) => chat.pins.includes(m.id))
            .map((m) => (
              <button
                className="dh-contact"
                key={m.id}
                onClick={() => {
                  setDialog(null);
                  setTimeout(() => jump(m.id), 60);
                }}
              >
                <Pin size={15} />
                <span className="dh-copy">
                  <strong>{chat.nameOf(m.senderId)}</strong>
                  <small>{m.body || m.attachments.map((f) => f.name).join(", ")}</small>
                </span>
              </button>
            ))}
          {!chat.pins.length && <p className="dh-empty-copy">No pinned messages yet.</p>}
        </DhDialog>
      )}
      {dialog === "rename" && person && (
        <DhDialog
          title="Rename group"
          subtitle={threadName(person)}
          onClose={() => setDialog(null)}
        >
          <form
            className="dh-group-form"
            onSubmit={(e) => {
              e.preventDefault();
              const name = String(new FormData(e.currentTarget).get("name") ?? "").trim();
              if (name) void chat.rename(name);
              setDialog(null);
            }}
          >
            <input
              name="name"
              required
              maxLength={80}
              defaultValue={person.name}
              aria-label="Group name"
            />
            <button className="dh-primary">Save</button>
          </form>
        </DhDialog>
      )}
      {chat.preview && (
        <DhDialog title={chat.preview.name} subtitle="Preview" onClose={chat.closePreview} wide>
          <div className="dh-preview">
            {chat.preview.mime.startsWith("image/") ? (
              <img src={chat.preview.url} alt={chat.preview.name} />
            ) : chat.preview.mime === "application/pdf" ? (
              <iframe title={chat.preview.name} src={chat.preview.url} />
            ) : chat.preview.mime.startsWith("audio/") ? (
              <audio controls src={chat.preview.url} />
            ) : (
              <p>Preview is not available for this file type.</p>
            )}
            <a className="dh-primary" href={chat.preview.url} download={chat.preview.name}>
              Download
            </a>
          </div>
        </DhDialog>
      )}
      {toast && (
        <p className="dh-toast" role="status">
          {toast}
        </p>
      )}
    </section>
  );
}

function DhDialog({
  title,
  subtitle,
  onClose,
  children,
  wide,
}: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  wide?: boolean;
}) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [onClose]);
  return (
    <div
      className="dh-live-backdrop"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <section
        className={"dh-live-dialog " + (wide ? "wide" : "")}
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <header>
          <div>
            <h2>{title}</h2>
            {subtitle && <p>{subtitle}</p>}
          </div>
          <button aria-label="Close" onClick={onClose}>
            <X size={18} />
          </button>
        </header>
        <div className="dh-live-dialog-body">{children}</div>
      </section>
    </div>
  );
}

function DepartmentMembers({ chat }: { chat: Messaging }) {
  const [adding, setAdding] = useState(false);
  const people = usePeopleSearch(chat.searchUsers, adding);
  return (
    <section>
      <h4>MEMBERS</h4>
      {chat.members.map((m) => (
        <p className="dh-member" key={m.id}>
          <span className="dh-avatar small">{initialsOf(m.fullName)}</span>
          <span className="dh-copy">
            <strong>{m.id === chat.account ? "You" : m.fullName}</strong>
            <small>{roleLabel(m.role)}</small>
          </span>
          {m.id !== chat.account && (
            <button
              aria-label={`Remove ${m.fullName}`}
              onClick={() => void chat.removeMember(m.id)}
            >
              <UserMinus size={14} />
            </button>
          )}
        </p>
      ))}
      {adding ? (
        <>
          <label className="dh-search">
            <Search size={15} />
            <input
              autoFocus
              aria-label="Find people"
              placeholder="Name or number..."
              value={people.query}
              onChange={(e) => people.setQuery(e.target.value)}
            />
          </label>
          {people.people
            .filter((p) => !chat.members.some((m) => m.id === p.id))
            .slice(0, 6)
            .map((p) => (
              <button
                className="dh-file dh-detail-file"
                key={p.id}
                aria-label={`Add ${p.fullName}`}
                onClick={() => void chat.addMember(p.id)}
              >
                <UserPlus size={14} />
                <span>{p.fullName}</span>
              </button>
            ))}
          <button className="dh-file dh-detail-file" onClick={() => setAdding(false)}>
            <X size={14} />
            <span>Done</span>
          </button>
        </>
      ) : (
        <button className="dh-file dh-detail-file" onClick={() => setAdding(true)}>
          <UserPlus size={14} />
          <span>Add members</span>
        </button>
      )}
    </section>
  );
}

function DepartmentNewMessage({ chat, onClose }: { chat: Messaging; onClose: () => void }) {
  const people = usePeopleSearch(chat.searchUsers, true);
  const [selected, setSelected] = useState<string[]>([]);
  const [groupName, setGroupName] = useState("");
  return (
    <DhDialog
      title="New message"
      subtitle="Find a student, supervisor or staff member. Tick people to create a group."
      onClose={onClose}
    >
      <label className="dh-search">
        <Search size={17} />
        <input
          autoFocus
          aria-label="Find people"
          placeholder="Name, student or employee number..."
          value={people.query}
          onChange={(e) => people.setQuery(e.target.value)}
        />
      </label>
      <div className="dh-filters">
        {PEOPLE_FILTERS.map((id) => (
          <button
            key={id}
            className={people.filter === id ? "active" : ""}
            onClick={() => people.setFilter(id)}
          >
            {PEOPLE_FILTER_LABELS[id].en}
          </button>
        ))}
      </div>
      <div className="dh-people">
        {people.people.map((p) => (
          <div className="dh-person" key={p.id}>
            <button
              className="dh-contact"
              aria-label={`Message ${p.fullName}`}
              onClick={() => void chat.openUser(p).then((ok) => ok && onClose())}
            >
              <span className="dh-avatar">{initialsOf(p.fullName)}</span>
              <span className="dh-copy">
                <strong>{p.fullName}</strong>
                <small>{[roleLabel(p.role), p.accountNumber].filter(Boolean).join(" · ")}</small>
              </span>
            </button>
            <input
              type="checkbox"
              aria-label={`Add ${p.fullName} to a new group`}
              checked={selected.includes(p.id)}
              onChange={() =>
                setSelected((list) =>
                  list.includes(p.id) ? list.filter((id) => id !== p.id) : [...list, p.id],
                )
              }
            />
          </div>
        ))}
        {!people.people.length && <p className="dh-empty-copy">No matching people.</p>}
      </div>
      {selected.length > 0 && (
        <form
          className="dh-group-form"
          onSubmit={(e) => {
            e.preventDefault();
            void chat.createGroup(groupName, selected).then((ok) => ok && onClose());
          }}
        >
          <input
            value={groupName}
            required
            maxLength={80}
            placeholder="Group name"
            aria-label="Group name"
            onChange={(e) => setGroupName(e.target.value)}
          />
          <button className="dh-primary" disabled={!groupName.trim()}>
            <Users size={16} /> Create group ({selected.length})
          </button>
        </form>
      )}
    </DhDialog>
  );
}
