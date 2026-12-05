import { StarredMessages } from "../../../../shared/messaging/StarredMessages";
import { useEffect, useMemo, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import {
  ArrowLeft,
  BellOff,
  Check,
  CheckCheck,
  Copy,
  FileText,
  Forward,
  Info,
  LogOut,
  Menu,
  MessageCircle,
  Mic,
  MoreHorizontal,
  Paperclip,
  Pencil,
  Pin,
  Play,
  Plus,
  Reply,
  Search,
  Send,
  SmilePlus,
  Square,
  Trash2,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useStudentSettings } from "@/lib/studentSettings";
import { webClient } from "../../../../shared/auth/web-session";
import {
  formatTime,
  initialsOf,
  roleLabel,
  threadName,
  useMessaging,
  type Messaging,
  type MessagingMessage,
  type MessagingThread,
  type MessagingUser,
} from "../../../../shared/messaging/useMessaging";
import "./live-messages.css";

const REACTIONS = ["👍", "❤️", "😂", "🎉", "🙏"];
const kindOf = (thread: MessagingThread | undefined) =>
  !thread
    ? "Student"
    : thread.kind !== "DIRECT"
      ? "team"
      : thread.peerRole === "SUPERVISOR"
        ? "Supervisor"
        : thread.peerRole === "WORKSHOP_MANAGER" || thread.peerRole === "DEPARTMENT_HEAD"
          ? "Workshop"
          : "Student";
const detailOf = (thread: MessagingThread, members: number) =>
  thread.kind === "DIRECT"
    ? roleLabel(thread.peerRole)
    : thread.kind === "PROJECT"
      ? "Project updates · read only"
      : members
        ? `${members} members`
        : "Group conversation";
const muteLabel = {
  off: "Unmute",
  "8h": "Mute for 8 hours",
  "1w": "Mute for 1 week",
  indefinite: "Mute until I unmute",
} as const;

/** The original student Messages page, connected to the Sprint 5 communication API. */
export function LiveMessagesPage({
  initialConversation = "",
  initialDraft = "",
}: {
  initialConversation?: string;
  initialDraft?: string;
}) {
  const env = import.meta.env;
  const client = webClient(env);
  const base = String(env["VITE_API_URL"] || (env.DEV ? "http://127.0.0.1:3100/v1" : ""));
  const chat = useMessaging({ client, base, initialConversation, initialDraft });
  const { settings } = useStudentSettings();
  const navigate = useNavigate();
  const [menu, setMenu] = useState(false),
    [search, setSearch] = useState(""),
    [filter, setFilter] = useState("All"),
    [newChat, setNewChat] = useState(false),
    [chatSearchOpen, setChatSearchOpen] = useState(false),
    [chatQuery, setChatQuery] = useState(""),
    [infoOpen, setInfoOpen] = useState(false),
    [mobileChat, setMobileChat] = useState(!!initialConversation),
    [forwarding, setForwarding] = useState<MessagingMessage | null>(null),
    [pinsOpen, setPinsOpen] = useState(false),
    [renameOpen, setRenameOpen] = useState(false),
    [notice, setNotice] = useState("");
  const fileInput = useRef<HTMLInputElement>(null),
    thread = useRef<HTMLDivElement>(null),
    atBottom = useRef(true);
  const current = chat.current;
  const kind = kindOf(current);
  const name = threadName(current);
  const stick = () => {
    const box = thread.current;
    if (box && atBottom.current) box.scrollTop = box.scrollHeight;
  };
  useEffect(() => {
    atBottom.current = true;
  }, [chat.active]);
  useEffect(stick, [chat.messages.length, chat.active]);
  const open = (id: string) => {
    chat.open(id);
    if (!window.matchMedia?.("(min-width: 1500px)").matches) setInfoOpen(false);
    setChatQuery("");
    setChatSearchOpen(false);
    setMobileChat(true);
  };
  const visibleChats = chat.threads.filter(
    (c) =>
      (filter === "All" ||
        (filter === "Unread" && c.unread > 0) ||
        (filter === "Individual" && c.kind === "DIRECT") ||
        (filter === "Groups" && c.kind !== "DIRECT")) &&
      `${threadName(c)} ${roleLabel(c.peerRole)} ${c.lastMessage ?? ""}`
        .toLocaleLowerCase()
        .includes(search.trim().toLocaleLowerCase()),
  );
  const filterCount = (value: string) =>
    value === "Unread"
      ? chat.totals.unread
      : value === "Individual"
        ? chat.totals.individual
        : chat.totals.groups;
  const highlight = (id: string) =>
    setTimeout(() => {
      const element = document.getElementById(`chat-message-${id}`);
      element?.scrollIntoView?.({ behavior: "smooth", block: "center" });
      element?.classList.add("message-highlight");
      setTimeout(() => element?.classList.remove("message-highlight"), 1800);
    }, 80);
  const pinned = chat.messages.filter((m) => chat.pins.includes(m.id));
  const flash = (text: string) => {
    setNotice(text);
    setTimeout(() => setNotice(""), 2200);
  };

  return (
    <div className="messages-background min-h-screen">
      <div className="insight-shell">
        <StarredMessages chat={chat} />
        {menu && (
          <button
            className="fixed inset-0 z-30 bg-foreground/20 lg:hidden"
            aria-label="Close navigation overlay"
            onClick={() => setMenu(false)}
          />
        )}
        <WorkspaceSidebar
          active="Messages"
          open={menu}
          onClose={() => setMenu(false)}
          onSelect={(label) => {
            if (label === "Dashboard") void navigate({ to: "/" });
            else if (label === "My Project") void navigate({ to: "/project" });
            else if (label === "3D Lab") void navigate({ to: "/lab" });
            else if (label === "Component Catalog") void navigate({ to: "/catalog" });
            else if (label === "Team") void navigate({ to: "/project", search: { tab: "team" } });
            else if (label === "Reports")
              void navigate({ to: "/project", search: { tab: "reports" } });
          }}
          className="lg:sticky lg:top-4 lg:h-[calc(100vh-32px)]"
        />
        <main className="insight-main messages-main live-messages-main">
          <header className="project-page-heading">
            <div className="flex items-center gap-3">
              <button className="lg:hidden" aria-label="Open menu" onClick={() => setMenu(true)}>
                <Menu />
              </button>
              <div>
                <p className="insight-eyebrow">YOUR WORKSPACE / CONVERSATIONS</p>
                <h1>Good ideas start with a hello.</h1>
              </div>
            </div>
            <Button onClick={() => setNewChat(true)}>
              <Plus size={15} />
              New Message
            </Button>
          </header>

          <section
            className={`messages-workspace ${infoOpen && current ? "has-conversation-info" : ""} ${mobileChat ? "show-conversation" : ""}`}
          >
            <aside className="messages-list">
              <div className="messages-list-heading">
                <h2>Messages</h2>
                <span>{chat.threads.length}</span>
              </div>
              <label className="messages-search">
                <Search size={16} />
                <input
                  aria-label="Search conversations"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search your conversations…"
                />
              </label>
              <div className="messages-people-filters messages-list-filters">
                {["All", "Unread", "Individual", "Groups"].map((value) => (
                  <button
                    key={value}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value}
                    {value === "Unread" && <small>{filterCount(value)}</small>}
                  </button>
                ))}
              </div>
              <div className="messages-conversation-list">
                {chat.loading && <p className="messages-no-results">Loading conversations…</p>}
                {!chat.loading && !visibleChats.length && (
                  <p className="messages-no-results">No conversations match this filter.</p>
                )}
                {visibleChats.map((c) => (
                  <button
                    key={c.id}
                    className={`messages-conversation ${chat.active === c.id ? "is-active" : ""}`}
                    style={
                      c.unread > 0 && chat.active !== c.id
                        ? { backgroundColor: "#edf4e9" }
                        : undefined
                    }
                    onClick={() => open(c.id)}
                  >
                    <span className={`messages-avatar kind-${kindOf(c)}`}>
                      {c.kind !== "DIRECT" ? <Users size={20} /> : initialsOf(threadName(c))}
                    </span>
                    <span className="messages-conversation-copy">
                      <strong>
                        {threadName(c)}
                        {c.muted && (
                          <BellOff
                            size={11}
                            className="conversation-inline-marker"
                            aria-label="Muted"
                          />
                        )}
                      </strong>
                      <small>
                        {settings.messagePreviews
                          ? c.lastMessage ||
                            (c.lastActivity ? "Attachment" : "Say hello and start a conversation")
                          : "Message preview hidden"}
                      </small>
                    </span>
                    <span className="messages-conversation-meta">
                      <time>{c.lastActivity ? formatTime(c.lastActivity) : ""}</time>
                      {c.unread > 0 && <b>{c.unread}</b>}
                    </span>
                  </button>
                ))}
              </div>
              <div className="messages-list-footer">
                <MessageCircle size={16} />
                <p>
                  A team, a question, an idea.<small>Keep the conversation going.</small>
                </p>
              </div>
            </aside>
            <div className="messages-chat">
              {!current ? (
                <div className="messages-thread">
                  <div className="messages-empty">
                    <span>
                      <MessageCircle size={34} />
                    </span>
                    <h3>Your conversations live here.</h3>
                    <p>Choose a conversation on the left, or start a new message.</p>
                  </div>
                </div>
              ) : (
                <>
                  <header className="messages-chat-heading">
                    <button
                      className="messages-back"
                      aria-label="Back to conversations"
                      onClick={() => setMobileChat(false)}
                    >
                      <ArrowLeft size={18} />
                    </button>
                    <span className={`messages-avatar kind-${kind}`}>
                      {current.kind !== "DIRECT" ? <Users size={22} /> : initialsOf(name)}
                    </span>
                    <div>
                      <h2>{name}</h2>
                      <p className={chat.typing ? "live-typing-line" : undefined}>
                        {chat.typing ? "typing…" : detailOf(current, chat.members.length)}
                      </p>
                    </div>
                    <div className="messages-header-tools">
                      {!chat.connected && (
                        <span className="live-reconnecting" role="status">
                          Reconnecting…
                        </span>
                      )}
                      {!chat.readOnly && (
                        <button
                          aria-label="Search in conversation"
                          title="Search in conversation"
                          aria-pressed={chatSearchOpen}
                          onClick={() => {
                            setChatSearchOpen((value) => !value);
                            setChatQuery("");
                            chat.clearResults();
                          }}
                        >
                          <Search size={17} />
                        </button>
                      )}
                      <button
                        aria-label="Conversation details"
                        title="Conversation details"
                        aria-pressed={infoOpen}
                        onClick={() => setInfoOpen((value) => !value)}
                      >
                        <Info size={17} />
                      </button>
                      {!chat.readOnly && (
                        <button
                          aria-label="Pinned messages"
                          title="Pinned messages"
                          aria-pressed={pinsOpen}
                          onClick={() => setPinsOpen(true)}
                        >
                          <Pin size={17} />
                        </button>
                      )}
                      {!chat.readOnly && (
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <button aria-label="More conversation options" title="More options">
                              <MoreHorizontal size={17} />
                            </button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="live-menu">
                            {(current.muted
                              ? (["off"] as const)
                              : (["8h", "1w", "indefinite"] as const)
                            ).map((duration) => (
                              <DropdownMenuItem
                                key={duration}
                                onSelect={() => void chat.mute(duration)}
                              >
                                <BellOff size={14} /> {muteLabel[duration]}
                              </DropdownMenuItem>
                            ))}
                            {current.kind === "GROUP" && (
                              <>
                                <DropdownMenuSeparator />
                                <DropdownMenuItem onSelect={() => setRenameOpen(true)}>
                                  <Pencil size={14} /> Rename group
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  onSelect={() => {
                                    setInfoOpen(true);
                                    void chat.loadMembers();
                                  }}
                                >
                                  <Users size={14} /> Members
                                </DropdownMenuItem>
                                <DropdownMenuItem
                                  className="live-danger"
                                  onSelect={() => {
                                    void chat.leave();
                                    setInfoOpen(false);
                                    setMobileChat(false);
                                  }}
                                >
                                  <LogOut size={14} /> Leave group
                                </DropdownMenuItem>
                              </>
                            )}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      )}
                    </div>
                    <span className="messages-chat-label">Conversation</span>
                  </header>
                  {chatSearchOpen && (
                    <form
                      className="messages-in-chat-search"
                      onSubmit={(e) => {
                        e.preventDefault();
                        void chat.search(chatQuery);
                      }}
                    >
                      <Search size={16} />
                      <input
                        type="search"
                        autoFocus
                        aria-label="Search messages in this conversation"
                        placeholder="Search messages in this conversation…"
                        value={chatQuery}
                        onChange={(e) => setChatQuery(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === "Escape") {
                            setChatSearchOpen(false);
                            setChatQuery("");
                            chat.clearResults();
                          }
                        }}
                      />
                      <small>
                        {chat.results ? `${chat.results.length} results` : "Press Enter"}
                      </small>
                      <button
                        type="button"
                        aria-label="Close conversation search"
                        onClick={() => {
                          setChatSearchOpen(false);
                          setChatQuery("");
                          chat.clearResults();
                        }}
                      >
                        <X size={16} />
                      </button>
                    </form>
                  )}
                  {chat.results && (
                    <div className="live-search-results" aria-label="Search results">
                      {chat.results.map((r) => (
                        <button key={r.id} onClick={() => highlight(r.id)}>
                          {r.body}
                        </button>
                      ))}
                      {!chat.results.length && (
                        <p className="messages-no-results">
                          No matching messages. Try another word.
                        </p>
                      )}
                    </div>
                  )}
                  <div
                    ref={thread}
                    className="messages-thread"
                    aria-label="Conversation messages"
                    aria-live="polite"
                    onLoadCapture={stick}
                    onScroll={(e) => {
                      const box = e.currentTarget;
                      atBottom.current = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
                    }}
                  >
                    {!chat.messages.length ? (
                      <div className="messages-empty">
                        <span>
                          <MessageCircle size={34} />
                        </span>
                        <h3>
                          {current.kind === "DIRECT"
                            ? `Say hello to ${name.replace(/^Dr\.?\s+/i, "").split(" ")[0]}.`
                            : `Say hello to ${name}.`}
                        </h3>
                        <p>
                          {chat.readOnly
                            ? "Project updates will appear here."
                            : "Ask a question, share an idea, or start with a simple hello."}
                        </p>
                      </div>
                    ) : (
                      chat.messages.map((m) => (
                        <LiveBubble
                          key={m.id}
                          m={m}
                          chat={chat}
                          group={current.kind !== "DIRECT"}
                          onForward={() => setForwarding(m)}
                          onCopied={() => flash("Message copied.")}
                        />
                      ))
                    )}
                  </div>
                  {chat.readOnly ? (
                    <p className="live-read-only">
                      Project conversations are read only. Use your team or supervision group to
                      reply.
                    </p>
                  ) : (
                    <LiveComposer
                      chat={chat}
                      enterToSend={settings.enterToSend}
                      fileInput={fileInput}
                    />
                  )}
                </>
              )}
            </div>
            {current && infoOpen && (
              <LiveConversationDetails
                chat={chat}
                kind={kind}
                onClose={() => setInfoOpen(false)}
                onPins={() => setPinsOpen(true)}
                onRename={() => setRenameOpen(true)}
                onProgress={() => void navigate({ to: "/project" })}
                onMeeting={() => void navigate({ to: "/meetings" })}
              />
            )}
          </section>
          {(chat.error || notice) && (
            <p
              role={chat.error ? "alert" : "status"}
              className={`live-toast ${chat.error ? "is-error" : ""}`}
            >
              {chat.error || notice}
              {chat.error && (
                <button
                  onClick={() => {
                    chat.setError("");
                    void chat.reload();
                  }}
                >
                  Retry
                </button>
              )}
            </p>
          )}
        </main>
      </div>
      <NewMessageDialog
        open={newChat}
        onOpenChange={setNewChat}
        chat={chat}
        onOpened={() => setMobileChat(true)}
      />
      <Dialog open={!!forwarding} onOpenChange={(value) => !value && setForwarding(null)}>
        <DialogContent className="messages-person-dialog">
          <DialogHeader>
            <DialogTitle>Forward message</DialogTitle>
            <DialogDescription>
              Choose a conversation. The original sender and conversation stay private.
            </DialogDescription>
          </DialogHeader>
          <div className="messages-people-results">
            {chat.threads
              .filter((c) => c.kind !== "PROJECT")
              .map((c) => (
                <button
                  key={c.id}
                  onClick={() => {
                    if (forwarding)
                      void chat
                        .forward(forwarding, c.id)
                        .then((ok) => ok && flash(`Forwarded to ${threadName(c)}.`));
                    setForwarding(null);
                  }}
                >
                  <span className={`messages-avatar kind-${kindOf(c)}`}>
                    {c.kind !== "DIRECT" ? <Users size={18} /> : initialsOf(threadName(c))}
                  </span>
                  <span>
                    <strong>{threadName(c)}</strong>
                    <small>{c.kind === "DIRECT" ? roleLabel(c.peerRole) : "Group"}</small>
                  </span>
                  <Forward size={15} />
                </button>
              ))}
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={pinsOpen} onOpenChange={setPinsOpen}>
        <DialogContent className="messages-person-dialog">
          <DialogHeader>
            <DialogTitle>Pinned messages</DialogTitle>
            <DialogDescription>Pinned messages in {name}.</DialogDescription>
          </DialogHeader>
          <div className="messages-people-results">
            {pinned.map((m) => (
              <button
                key={m.id}
                onClick={() => {
                  setPinsOpen(false);
                  highlight(m.id);
                }}
              >
                <span className="messages-avatar kind-Student">
                  <Pin size={16} />
                </span>
                <span>
                  <strong>{chat.nameOf(m.senderId)}</strong>
                  <small>{m.body || m.attachments.map((f) => f.name).join(", ")}</small>
                </span>
                <b>{formatTime(m.createdAt)}</b>
              </button>
            ))}
            {!pinned.length && (
              <p className="messages-no-results">
                No pinned messages yet. Use a message's menu to pin it.
              </p>
            )}
          </div>
        </DialogContent>
      </Dialog>
      <RenameDialog
        open={renameOpen}
        onOpenChange={setRenameOpen}
        current={current?.name ?? ""}
        onSave={(value) => void chat.rename(value)}
      />
      <Dialog open={!!chat.preview} onOpenChange={(value) => !value && chat.closePreview()}>
        <DialogContent className="message-image-viewer live-preview">
          <DialogHeader>
            <DialogTitle>{chat.preview?.name}</DialogTitle>
          </DialogHeader>
          {chat.preview && (
            <>
              {chat.preview.mime.startsWith("image/") ? (
                <img src={chat.preview.url} alt={chat.preview.name} />
              ) : chat.preview.mime === "application/pdf" ? (
                <iframe title={chat.preview.name} src={chat.preview.url} />
              ) : chat.preview.mime.startsWith("audio/") ? (
                <audio controls src={chat.preview.url} />
              ) : (
                <p className="messages-directory-note">
                  Preview is not available for this file type.
                </p>
              )}
              <a href={chat.preview.url} download={chat.preview.name}>
                Download {chat.preview.name}
              </a>
            </>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function LiveBubble({
  m,
  chat,
  group,
  onForward,
  onCopied,
}: {
  m: MessagingMessage;
  chat: Messaging;
  group: boolean;
  onForward: () => void;
  onCopied: () => void;
}) {
  const mine = m.senderId === chat.account;
  const quoted = chat.replyTo(m);
  const seen = chat.seenBy(m);
  const pinned = chat.pins.includes(m.id);
  const mineReaction = m.reactions.find((r) => r.accountId === chat.account)?.reaction;
  const reactions = Object.entries(
    m.reactions.reduce<Record<string, number>>(
      (all, r) => ({ ...all, [r.reaction]: (all[r.reaction] ?? 0) + 1 }),
      {},
    ),
  );
  const actions = !m.deletedForEveryone && !chat.readOnly;
  return (
    <div id={`chat-message-${m.id}`} className={`message-row ${mine ? "outgoing" : "incoming"}`}>
      <div className={`message-bubble ${m.deletedForEveryone ? "is-deleted" : ""}`}>
        {actions && (
          <div className="message-actions">
            <button
              aria-label={`Reply to ${m.id}`}
              title="Reply"
              onClick={() => {
                chat.setReply(m);
                document
                  .querySelector<HTMLTextAreaElement>('textarea[aria-label="Message text"]')
                  ?.focus();
              }}
            >
              <Reply size={14} />
            </button>
            <button aria-label={`Forward ${m.id}`} title="Forward" onClick={onForward}>
              <Forward size={14} />
            </button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button aria-label={`More actions for ${m.id}`} title="More">
                  <MoreHorizontal size={14} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align={mine ? "end" : "start"} className="live-menu">
                <div className="live-reaction-row" role="group" aria-label="React">
                  {REACTIONS.map((emoji) => (
                    <button
                      key={emoji}
                      aria-pressed={mineReaction === emoji}
                      onClick={() => void chat.react(m, mineReaction === emoji ? null : emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
                {mineReaction && (
                  <DropdownMenuItem onSelect={() => void chat.react(m, null)}>
                    <SmilePlus size={14} /> Remove reaction
                  </DropdownMenuItem>
                )}
                {m.body && (
                  <DropdownMenuItem
                    onSelect={() => void chat.copy(m).then((ok) => ok && onCopied())}
                  >
                    <Copy size={14} /> Copy
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => void chat.toggleStar(m)}>
                  {m.starred ? "Unstar" : "Star"}
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void chat.togglePin(m)}>
                  <Pin size={14} /> {pinned ? "Unpin" : "Pin"}
                </DropdownMenuItem>
                {mine && m.body && (
                  <DropdownMenuItem onSelect={() => chat.startEdit(m)}>
                    <Pencil size={14} /> Edit
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => void chat.remove(m, false)}>
                  <Trash2 size={14} /> Delete for me
                </DropdownMenuItem>
                {mine && (
                  <DropdownMenuItem
                    className="live-danger"
                    onSelect={() => void chat.remove(m, true)}
                  >
                    <Trash2 size={14} /> Delete for everyone
                  </DropdownMenuItem>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        {m.forwarded && (
          <span className="message-forwarded">
            <Forward size={11} />
            Forwarded
          </span>
        )}
        {m.replyToId && (
          <button
            className="message-reply-quote"
            onClick={() =>
              document
                .getElementById(`chat-message-${m.replyToId}`)
                ?.scrollIntoView?.({ behavior: "smooth", block: "center" })
            }
          >
            <strong>{quoted ? chat.nameOf(quoted.senderId) : "Earlier message"}</strong>
            <span>
              {quoted
                ? quoted.deletedForEveryone
                  ? "Message deleted"
                  : quoted.body || quoted.attachments[0]?.name || "Attachment"
                : "Not loaded"}
            </span>
          </button>
        )}
        {group && !mine && <strong className="message-sender">{chat.nameOf(m.senderId)}</strong>}
        {m.deletedForEveryone ? (
          <p className="live-deleted">This message was deleted.</p>
        ) : (
          m.body && <p dir="auto">{m.body}</p>
        )}
        {!m.deletedForEveryone &&
          m.attachments.map((f) => <LiveAttachment key={f.fileId} chat={chat} file={f} />)}
        {reactions.length > 0 && (
          <div className="live-reactions" aria-label="Reactions">
            {reactions.map(([emoji, count]) => (
              <span key={emoji} className={mineReaction === emoji ? "is-mine" : ""}>
                {emoji}
                {count > 1 ? ` ${count}` : ""}
              </span>
            ))}
          </div>
        )}
        <footer>
          {m.starred && <span aria-label="Starred">&#9733;</span>}
          {pinned && <Pin size={10} className="message-star-marker" aria-label="Pinned" />}
          {m.edited && !m.deletedForEveryone && <span>Edited ·</span>}
          <time>{formatTime(m.createdAt)}</time>
          {mine &&
            (seen.length ? (
              <CheckCheck
                size={12}
                className="live-seen"
                aria-label={`Seen by ${seen.join(", ")}`}
              />
            ) : (
              <Check size={11} aria-label="Sent" />
            ))}
        </footer>
        {mine && group && seen.length > 0 && (
          <small className="live-seen-by">Seen by {seen.join(", ")}</small>
        )}
      </div>
    </div>
  );
}

function LiveAttachment({
  chat,
  file,
}: {
  chat: Messaging;
  file: MessagingMessage["attachments"][number];
}) {
  const image = file.mimeType.startsWith("image/");
  if (file.kind === "VOICE") {
    const url = chat.fileUrl(file.fileId);
    return (
      <div className="live-voice-note">
        <Mic size={14} />
        {url ? (
          <audio controls src={url} aria-label={`Voice note ${file.name}`} />
        ) : (
          <span>Loading voice note…</span>
        )}
        {file.durationMs ? <small>{Math.max(1, Math.round(file.durationMs / 1000))}s</small> : null}
      </div>
    );
  }
  const url = image ? chat.fileUrl(file.fileId) : undefined;
  return (
    <button
      className="message-file"
      onClick={() => void chat.openFile(file.fileId, file.name, file.mimeType)}
    >
      {image && url ? <img src={url} alt={file.name} /> : <FileText size={22} />}
      <span>{file.name}</span>
    </button>
  );
}

function LiveComposer({
  chat,
  enterToSend,
  fileInput,
}: {
  chat: Messaging;
  enterToSend: boolean;
  fileInput: React.RefObject<HTMLInputElement | null>;
}) {
  return (
    <form
      className="messages-composer"
      onSubmit={(e) => {
        e.preventDefault();
        void chat.send();
      }}
    >
      {(chat.reply || chat.editing) && (
        <div className="message-reply-draft">
          {chat.editing ? <Pencil size={16} /> : <Reply size={16} />}
          <div>
            <strong>
              {chat.editing
                ? "Editing your message"
                : `Replying to ${chat.reply!.senderId === chat.account ? "yourself" : chat.nameOf(chat.reply!.senderId)}`}
            </strong>
            <p>
              {(chat.editing ?? chat.reply)!.body ||
                (chat.editing ?? chat.reply)!.attachments[0]?.name}
            </p>
          </div>
          <button
            type="button"
            aria-label={chat.editing ? "Cancel editing" : "Cancel reply"}
            onClick={chat.cancelCompose}
          >
            <X size={15} />
          </button>
        </div>
      )}
      {chat.files.map((file, index) => (
        <div key={`${file.name}-${index}`} className="messages-attachment-draft">
          <Paperclip size={13} />
          <span>{file.name}</span>
          <button
            type="button"
            aria-label={`Remove ${file.name}`}
            onClick={() => chat.removeFile(index)}
          >
            <X size={14} />
          </button>
        </div>
      ))}
      {(chat.voice || chat.recording) && (
        <div className="messages-attachment-draft live-voice-draft">
          <Mic size={13} />
          {chat.recording ? (
            <span className="live-recording">Recording… press stop when you are done.</span>
          ) : (
            <audio controls src={chat.voice!.url} aria-label="Voice note preview" />
          )}
          <button type="button" aria-label="Cancel voice note" onClick={chat.cancelVoice}>
            <X size={14} />
          </button>
        </div>
      )}
      <div className="messages-compose-row">
        <button
          type="button"
          aria-label="Attach a file"
          title="Attach files"
          disabled={!!chat.editing}
          onClick={() => fileInput.current?.click()}
        >
          <Paperclip size={19} />
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          className="sr-only"
          aria-label="Choose message attachment"
          onChange={(e) => {
            chat.addFiles(Array.from(e.target.files ?? []));
            e.target.value = "";
          }}
        />
        <textarea
          aria-label="Message text"
          placeholder={chat.editing ? "Edit your message…" : "Write a message…"}
          value={chat.draft}
          maxLength={4000}
          onChange={(e) => chat.setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (enterToSend && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              void chat.send();
            }
            if (e.key === "Escape") chat.cancelCompose();
          }}
        />
        {chat.recording ? (
          <button
            type="button"
            className="live-mic is-recording"
            aria-label="Stop recording"
            title="Stop recording"
            onClick={chat.stopRecording}
          >
            <Square size={16} />
          </button>
        ) : (
          <button
            type="button"
            className="live-mic"
            aria-label="Record a voice note"
            title="Record a voice note"
            disabled={!!chat.editing}
            onClick={() => void chat.startRecording()}
          >
            <Mic size={19} />
          </button>
        )}
        <button
          type="submit"
          className="messages-send"
          aria-label={chat.editing ? "Save edit" : "Send message"}
          disabled={!chat.canSend && !(chat.editing && chat.draft.trim())}
        >
          {chat.editing ? <Check size={18} /> : <Send size={18} />}
        </button>
      </div>
      <p>
        {enterToSend
          ? "Enter to send · Shift + Enter for a new line"
          : "Enter for a new line · Use the send button"}
      </p>
    </form>
  );
}

function LiveConversationDetails({
  chat,
  kind,
  onClose,
  onPins,
  onRename,
  onProgress,
  onMeeting,
}: {
  chat: Messaging;
  kind: string;
  onClose: () => void;
  onPins: () => void;
  onRename: () => void;
  onProgress: () => void;
  onMeeting: () => void;
}) {
  const current = chat.current!;
  const [tab, setTab] = useState("Media");
  const [adding, setAdding] = useState(false);
  const images = chat.media.filter((f) => f.mime.startsWith("image/"));
  const others = chat.media.filter((f) => !f.mime.startsWith("image/"));
  const selected = tab === "Media" ? images : others;
  return (
    <aside
      className="conversation-details conversation-info-panel"
      aria-label="Conversation details"
    >
      <button
        className="conversation-info-close"
        aria-label="Close conversation details"
        onClick={onClose}
      >
        <X size={19} />
      </button>
      <div className="conversation-detail-profile">
        <span className={`messages-avatar kind-${kind}`}>
          {current.kind !== "DIRECT" ? <Users size={30} /> : initialsOf(threadName(current))}
        </span>
        <h3>{threadName(current)}</h3>
        <p>{detailOf(current, chat.members.length)}</p>
        {current.kind === "GROUP" && (
          <button className="conversation-group-photo-edit" onClick={onRename}>
            <Pencil size={15} />
            Rename group
          </button>
        )}
      </div>
      <div className="conversation-primary-actions">
        <Button onClick={onMeeting}>Meetings</Button>
        <Button variant="secondary" onClick={onProgress}>
          View Progress
        </Button>
      </div>
      {current.kind === "GROUP" && (
        <section className="conversation-info-section">
          <h3>Members</h3>
          <ul className="conversation-members">
            {chat.members.map((member) => (
              <li key={member.id}>
                <span className="conversation-member-avatar tone-green">
                  {initialsOf(member.fullName)}
                </span>
                <span>
                  <strong>{member.id === chat.account ? "You" : member.fullName}</strong>
                  <small>{roleLabel(member.role)}</small>
                </span>
                {member.id !== chat.account && (
                  <button
                    className="live-icon-button"
                    aria-label={`Remove ${member.fullName}`}
                    title="Remove from group"
                    onClick={() => void chat.removeMember(member.id)}
                  >
                    <UserMinus size={14} />
                  </button>
                )}
              </li>
            ))}
          </ul>
          {adding ? (
            <PeoplePicker
              chat={chat}
              exclude={chat.members.map((m) => m.id)}
              actionLabel="Add"
              onPick={(user) => void chat.addMember(user.id)}
              onClose={() => setAdding(false)}
            />
          ) : (
            <Button variant="secondary" onClick={() => setAdding(true)}>
              <UserPlus size={15} /> Add members
            </Button>
          )}
        </section>
      )}
      {current.kind !== "PROJECT" && (
        <section className="conversation-shared-media">
          <h3>Media & Files</h3>
          <p>Shared in {threadName(current)}</p>
          <div className="messages-people-filters" aria-label="Shared content filters">
            {["Media", "Files"].map((value) => (
              <button key={value} aria-pressed={tab === value} onClick={() => setTab(value)}>
                {value}
                <small>{value === "Media" ? images.length : others.length}</small>
              </button>
            ))}
          </div>
          <div className="message-files-list">
            {selected.map((file) => (
              <a
                key={`${file.messageId}:${file.fileId}`}
                href="#"
                onClick={(e) => {
                  e.preventDefault();
                  void chat.openFile(file.fileId, file.name, file.mime);
                }}
              >
                {file.mime.startsWith("audio/") ? <Play size={18} /> : <FileText size={18} />}
                <span>
                  {file.name}
                  <small>Open preview</small>
                </span>
              </a>
            ))}
            {!selected.length && (
              <p className="messages-no-results">No {tab.toLowerCase()} shared yet.</p>
            )}
          </div>
        </section>
      )}
      {current.kind !== "PROJECT" && (
        <div className="conversation-detail-actions">
          <Button variant="secondary" onClick={onPins}>
            <Pin size={15} />
            Pinned messages
          </Button>
          <Button
            variant="secondary"
            aria-pressed={current.muted}
            onClick={() => void chat.mute(current.muted ? "off" : "8h")}
          >
            <BellOff size={15} />
            {current.muted ? "Unmute conversation" : "Mute for 8 hours"}
          </Button>
          {current.kind === "GROUP" && (
            <Button
              variant="secondary"
              onClick={() => {
                void chat.leave();
                onClose();
              }}
            >
              <LogOut size={15} />
              Leave group
            </Button>
          )}
        </div>
      )}
      <p className="messages-directory-note">
        {current.muted
          ? `Muted${current.mutedUntil ? ` until ${new Date(current.mutedUntil).toLocaleString()}` : ""}.`
          : "Notifications are on for this conversation."}
      </p>
    </aside>
  );
}

const PEOPLE_FILTERS: [string, string][] = [
  ["all", "Everyone"],
  ["students", "Students"],
  ["supervisors", "Supervisors"],
  ["staff", "Staff"],
  ["my-students", "My students"],
  ["my-supervisors", "My supervisors"],
];
function PeoplePicker({
  chat,
  exclude = [],
  actionLabel,
  onPick,
  onClose,
  selected,
  onToggle,
}: {
  chat: Messaging;
  exclude?: string[];
  actionLabel: string;
  onPick: (user: MessagingUser) => void;
  onClose?: () => void;
  selected?: string[];
  onToggle?: (user: MessagingUser) => void;
}) {
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("all"),
    [users, setUsers] = useState<MessagingUser[]>([]),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    const timer = setTimeout(() => {
      chat
        .searchUsers(query, filter)
        .then((rows) => {
          if (live) {
            setUsers(rows);
            setFailed(false);
          }
        })
        .catch(() => {
          if (live) setFailed(true);
        });
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query, filter]); // eslint-disable-line react-hooks/exhaustive-deps
  const shown = useMemo(() => users.filter((u) => !exclude.includes(u.id)), [users, exclude]);
  return (
    <div className="live-people-picker">
      <label className="messages-search">
        <Search size={16} />
        <input
          aria-label="Search people"
          placeholder="Name, student number or employee number…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        {onClose && (
          <button type="button" aria-label="Close people search" onClick={onClose}>
            <X size={14} />
          </button>
        )}
      </label>
      <div className="messages-people-filters">
        {PEOPLE_FILTERS.map(([id, label]) => (
          <button key={id} type="button" aria-pressed={filter === id} onClick={() => setFilter(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="messages-people-results">
        {shown.map((p) => (
          <div key={p.id} className="live-person-row">
            <button
              type="button"
              onClick={() => onPick(p)}
              aria-label={`${actionLabel} ${p.fullName}`}
            >
              <span
                className={`messages-avatar kind-${p.role === "SUPERVISOR" ? "Supervisor" : p.role === "STUDENT" ? "Student" : "Workshop"}`}
              >
                {initialsOf(p.fullName)}
              </span>
              <span>
                <strong>{p.fullName}</strong>
                <small>{[roleLabel(p.role), p.accountNumber].filter(Boolean).join(" · ")}</small>
              </span>
              <b>{actionLabel}</b>
            </button>
            {onToggle && (
              <input
                type="checkbox"
                aria-label={`Select ${p.fullName} for a group`}
                checked={!!selected?.includes(p.id)}
                onChange={() => onToggle(p)}
              />
            )}
          </div>
        ))}
        {failed && (
          <p className="messages-no-results">People search is unavailable. Please retry.</p>
        )}
        {!failed && !shown.length && (
          <p className="messages-no-results">No matching people. Try another name or number.</p>
        )}
      </div>
    </div>
  );
}

function NewMessageDialog({
  open,
  onOpenChange,
  chat,
  onOpened,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  chat: Messaging;
  onOpened: () => void;
}) {
  const [selected, setSelected] = useState<MessagingUser[]>([]),
    [groupName, setGroupName] = useState("");
  const close = () => {
    onOpenChange(false);
    setSelected([]);
    setGroupName("");
  };
  return (
    <Dialog open={open} onOpenChange={(value) => (value ? onOpenChange(true) : close())}>
      <DialogContent className="messages-person-dialog">
        <DialogHeader>
          <DialogTitle>Start a conversation</DialogTitle>
          <DialogDescription>
            Find a student, supervisor or staff member. Tick people to create a group.
          </DialogDescription>
        </DialogHeader>
        {open && (
          <PeoplePicker
            chat={chat}
            actionLabel="Message"
            onPick={(user) =>
              void chat.openUser(user).then((ok) => {
                if (ok) {
                  onOpened();
                  close();
                }
              })
            }
            selected={selected.map((u) => u.id)}
            onToggle={(user) =>
              setSelected((list) =>
                list.some((u) => u.id === user.id)
                  ? list.filter((u) => u.id !== user.id)
                  : [...list, user],
              )
            }
          />
        )}
        {selected.length > 0 && (
          <form
            className="message-group-form"
            onSubmit={(e) => {
              e.preventDefault();
              void chat
                .createGroup(
                  groupName,
                  selected.map((u) => u.id),
                )
                .then((ok) => {
                  if (ok) {
                    onOpened();
                    close();
                  }
                });
            }}
          >
            <p className="messages-directory-note">{selected.map((u) => u.fullName).join(", ")}</p>
            <label htmlFor="live-group-name">
              Group name
              <input
                id="live-group-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={80}
                required
              />
            </label>
            <div className="profile-edit-footer">
              <Button type="button" variant="secondary" onClick={() => setSelected([])}>
                Clear
              </Button>
              <Button type="submit" disabled={!groupName.trim()}>
                <Users size={15} /> Create group
              </Button>
            </div>
          </form>
        )}
      </DialogContent>
    </Dialog>
  );
}

function RenameDialog({
  open,
  onOpenChange,
  current,
  onSave,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  current: string;
  onSave: (name: string) => void;
}) {
  const [name, setName] = useState(current);
  return (
    <Dialog
      open={open}
      onOpenChange={(value) => {
        if (value) setName(current);
        onOpenChange(value);
      }}
    >
      <DialogContent className="messages-person-dialog">
        <DialogHeader>
          <DialogTitle>Rename group</DialogTitle>
          <DialogDescription>Everyone in the group will see the new name.</DialogDescription>
        </DialogHeader>
        <form
          className="message-group-form"
          onSubmit={(e) => {
            e.preventDefault();
            if (!name.trim()) return;
            onSave(name);
            onOpenChange(false);
          }}
        >
          <label htmlFor="live-rename-group">
            Group name
            <input
              id="live-rename-group"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={80}
              required
            />
          </label>
          <div className="profile-edit-footer">
            <Button type="button" variant="secondary" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={!name.trim()}>
              Save Group
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
