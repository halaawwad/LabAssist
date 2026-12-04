import { apiMode, webClient } from "../../../../shared/auth/web-session";
import { useStudentSettings } from "@/lib/studentSettings";
import { LiveMessagesPage } from "@/components/LiveMessagesPage";
import { ConversationDetails } from "@/components/ConversationDetails";
import { MessageTools } from "@/components/MessageTools";
import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect, useRef, useState } from "react";
import {
  Info,
  BellOff,
  ArrowLeft,
  Bookmark,
  Check,
  Reply,
  Forward,
  Star,
  Images,
  Pencil,
  Camera,
  FileText,
  Menu,
  MessageCircle,
  Paperclip,
  Plus,
  Search,
  Send,
  Users,
  X,
} from "lucide-react";
import { WorkspaceSidebar } from "@/components/WorkspaceSidebar";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  people,
  useMessages,
  type ChatAttachment,
  type ChatPerson,
  type ChatMessage,
  type Conversation,
} from "@/lib/messages";
import { useStudentProfile } from "@/lib/studentProfile";
export const Route = createFileRoute("/messages")({
  validateSearch: (search: Record<string, unknown>): { chat?: string } =>
    typeof search["chat"] === "string" ? { chat: search["chat"] } : {},
  head: () => ({ meta: [{ title: "Messages | LabAssist" }] }),
  component: MessagesPage,
});
function MessagesPage() {
  const search = Route.useSearch();
  return apiMode(import.meta.env) ? (
    <LiveMessagesPage initialConversation={search.chat ?? ""} />
  ) : (
    <DemoMessagesPage />
  );
}
function DemoMessagesPage() {
  const routeSearch = Route.useSearch();
  const { settings } = useStudentSettings();
  const navigate = useNavigate(),
    { chats: localChats, setChats: setLocalChats } = useMessages(),
    { profile } = useStudentProfile();
  const real = apiMode(import.meta.env);
  const [liveChats, setLiveChats] = useState<Conversation[]>([]);
  const [sending, setSending] = useState(false);
  const pendingMessage = useRef<{ id: string; body: string; thread: string } | null>(null);
  const chats = real ? liveChats : localChats;
  const setChats = real ? setLiveChats : setLocalChats;
  const [menu, setMenu] = useState(false),
    [active, setActive] = useState(() =>
      real
        ? (routeSearch.chat ?? "")
        : chats.some((c) => c.id === routeSearch.chat)
          ? routeSearch.chat!
          : "saved",
    ),
    [search, setSearch] = useState(""),
    [newChat, setNewChat] = useState(false),
    [personSearch, setPersonSearch] = useState(""),
    [personKind, setPersonKind] = useState("All"),
    [text, setText] = useState(""),
    [attachment, setAttachment] = useState<ChatAttachment | null>(null),
    [error, setError] = useState(""),
    [mobileChat, setMobileChat] = useState(!!routeSearch.chat);
  const [reply, setReply] = useState<ChatMessage | null>(null),
    [forward, setForward] = useState<ChatMessage | null>(null),
    [toolMode, setToolMode] = useState<"forward" | "starred" | "media" | null>(null);
  const [groupEdit, setGroupEdit] = useState(false),
    [groupName, setGroupName] = useState(""),
    [groupPhoto, setGroupPhoto] = useState<string | undefined>(),
    [groupError, setGroupError] = useState("");
  const [filter, setFilter] = useState("All"),
    [chatSearchOpen, setChatSearchOpen] = useState(false),
    [chatQuery, setChatQuery] = useState(""),
    [infoOpen, setInfoOpen] = useState(false);

  const groupInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null),
    bottom = useRef<HTMLDivElement>(null),
    rawConversation = chats.find((c) => c.id === active) ?? {
      id: "",
      name: "",
      detail: "",
      initials: "",
      kind: "saved" as const,
      unread: 0,
      messages: [],
    },
    conversation =
      rawConversation.kind === "saved"
        ? { ...rawConversation, name: `${profile.name} (You)`, photo: profile.photo }
        : rawConversation;
  useEffect(() => {
    if (!real) return;
    let alive = true;
    const refresh = async () => {
      try {
        const client = webClient(import.meta.env);
        const rows = await client.authorizedRequest<
          {
            id: string;
            peerName: string;
            peerRole: string;
            unread: number;
            lastMessage: string | null;
          }[]
        >("/messages");
        const history = active
          ? await client.authorizedRequest<
              { id: string; body: string; mine: boolean; createdAt: string }[]
            >(`/messages/${active}`)
          : [];
        if (active && rows.some((row) => row.id === active && row.unread > 0))
          window.dispatchEvent(new Event("labassist:messages-read"));
        if (alive)
          setLiveChats(
            rows.map((row) => ({
              id: row.id,
              name: row.peerName,
              detail: row.peerRole,
              initials: row.peerName.slice(0, 2).toUpperCase(),
              kind:
                row.peerRole === "WORKSHOP_MANAGER"
                  ? "Workshop"
                  : row.peerRole === "SUPERVISOR"
                    ? "Supervisor"
                    : "Student",
              unread: row.id === active ? 0 : row.unread,
              messages:
                row.id === active
                  ? history.map((m) => ({
                      id: m.id,
                      text: m.body,
                      sender: m.mine ? "you" : row.peerName,
                      time: new Date(m.createdAt).toLocaleTimeString(),
                    }))
                  : row.lastMessage
                    ? [{ id: "preview", text: row.lastMessage, sender: row.peerName, time: "" }]
                    : [],
            })),
          );
      } catch {
        if (alive) setError("Could not load messages. Please retry.");
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 10000);
    return () => {
      alive = false;
      window.clearInterval(timer);
    };
  }, [active, real]);
  const open = (id: string) => {
    setActive(id);
    if (!window.matchMedia("(min-width: 1500px)").matches) setInfoOpen(false);
    setChatQuery("");
    setChatSearchOpen(false);
    setReply(null);
    if (!real) setChats((current) => current.map((c) => (c.id === id ? { ...c, unread: 0 } : c)));
    setText("");
    setAttachment(null);
    setError("");
    setMobileChat(true);
  };
  const start = (p: ChatPerson) => {
    if (!chats.some((c) => c.id === p.id))
      setChats((current) => [...current, { ...p, unread: 0, messages: [] }]);
    open(p.id);
    setNewChat(false);
  };
  const editGroup = () => {
    setGroupName(conversation.name);
    setGroupPhoto(conversation.photo);
    setGroupError("");
    setGroupEdit(true);
  };
  const readGroupPhoto = (file: File | undefined) => {
    if (!file) return;
    if (
      !["image/jpeg", "image/png", "image/webp"].includes(file.type) ||
      file.size > 5 * 1024 * 1024
    ) {
      setGroupError("Choose a JPG, PNG or WebP image under 5 MB.");
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => setGroupError("Could not open this photo.");
    reader.onload = () => {
      const url = String(reader.result),
        image = new Image();
      image.onload = () => {
        setGroupPhoto(url);
        setGroupError("");
      };
      image.onerror = () => setGroupError("This image could not be opened.");
      image.src = url;
    };
    reader.readAsDataURL(file);
  };
  const updateConversation = (change: Partial<typeof conversation>) =>
    setChats((list) => list.map((c) => (c.id === active ? { ...c, ...change } : c)));
  const visibleMessages = conversation.messages.filter((m) =>
    `${m.text} ${m.attachment?.name || ""}`
      .toLocaleLowerCase()
      .includes(chatQuery.trim().toLocaleLowerCase()),
  );
  const visibleChats = chats
    .map((c) =>
      c.kind === "saved" ? { ...c, name: `${profile.name} (You)`, photo: profile.photo } : c,
    )
    .filter(
      (c) =>
        (filter === "All" ||
          (filter === "Unread" && c.unread > 0) ||
          (filter === "Starred" && c.starred)) &&
        `${c.name} ${c.detail} ${c.messages.at(-1)?.text || ""}`
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
    );
  const normalized = personSearch.trim().toLocaleLowerCase();
  const matches = (real ? [] : people).filter(
    (p) =>
      (personKind === "All" || p.kind === personKind) &&
      `${p.name} ${p.detail}`.toLocaleLowerCase().includes(normalized),
  );
  const readFile = (file: File | undefined) => {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      setError("Choose a file under 5 MB.");
      return;
    }
    if (
      !["image/jpeg", "image/png", "image/webp", "application/pdf", "text/plain"].includes(
        file.type,
      )
    ) {
      setError("Choose a JPG, PNG, WebP, PDF or text file.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setAttachment({
        name: file.name,
        url: String(reader.result),
        image: file.type.startsWith("image/"),
      });
      setError("");
    };
    reader.onerror = () => setError("Could not open this file.");
    reader.readAsDataURL(file);
  };
  const send = () => {
    if (!text.trim() && !attachment) return;
    if (real) {
      if (!active || !text.trim() || attachment) {
        setError("Select a conversation and send a text message.");
        return;
      }
      if (sending) return;
      setSending(true);
      const body = text.trim(),
        client = webClient(import.meta.env);
      const pending = pendingMessage.current;
      const request =
        pending && pending.body === body && pending.thread === active
          ? Promise.resolve({ id: pending.id })
          : client.authorizedRequest<{ id: string }>("/messages/request-id");
      void request
        .then((item) => {
          pendingMessage.current = { id: item.id, body, thread: active };
          return client.authorizedRequest(`/messages/${active}`, "POST", {
            requestId: item.id,
            body,
          });
        })
        .then(async () => {
          pendingMessage.current = null;
          setText("");
          setReply(null);
          setError("");
          const history = await client.authorizedRequest<
            { id: string; body: string; mine: boolean; createdAt: string }[]
          >(`/messages/${active}`);
          setLiveChats((rows) =>
            rows.map((row) =>
              row.id === active
                ? {
                    ...row,
                    messages: history.map((m) => ({
                      id: m.id,
                      text: m.body,
                      sender: m.mine ? "you" : row.name,
                      time: new Date(m.createdAt).toLocaleTimeString(),
                    })),
                  }
                : row,
            ),
          );
        })
        .catch(() => setError("Could not send. Your message is preserved; please try again."))
        .finally(() => setSending(false));
      return;
    }
    const message = {
      id: crypto.randomUUID(),
      text: text.trim(),
      sender: "you",
      time: new Date().toLocaleTimeString("en-US", {
        timeZone: "Asia/Hebron",
        hour: "2-digit",
        minute: "2-digit",
      }),
      ...(attachment ? { attachment } : {}),
      ...(reply
        ? {
            reply: {
              id: reply.id,
              sender: reply.sender,
              text: reply.text || reply.attachment?.name || "Attachment",
            },
          }
        : {}),
    };
    setChats((current) =>
      current.map((c) => (c.id === active ? { ...c, messages: [...c.messages, message] } : c)),
    );
    setText("");
    setAttachment(null);
    setReply(null);
    requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: "nearest" }));
  };
  return (
    <div className="messages-background min-h-screen">
      <div className="insight-shell">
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
            if (label === "Dashboard") navigate({ to: "/" });
            else if (label === "My Project") navigate({ to: "/project" });
            else if (label === "3D Lab") navigate({ to: "/lab" });
            else if (label === "Component Catalog") navigate({ to: "/catalog" });
            else if (label === "Team") navigate({ to: "/project", search: { tab: "team" } });
            else if (label === "Reports") navigate({ to: "/project", search: { tab: "reports" } });
          }}
          className="lg:sticky lg:top-4 lg:h-[calc(100vh-32px)]"
        />
        <main className="insight-main messages-main">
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
            <Button
              onClick={() => {
                setNewChat(true);
                setPersonSearch("");
              }}
            >
              <Plus size={15} />
              New Message
            </Button>
          </header>

          <section
            className={`messages-workspace ${infoOpen ? "has-conversation-info" : ""} ${mobileChat ? "show-conversation" : ""}`}
          >
            <aside className="messages-list">
              <div className="messages-list-heading">
                <h2>Messages</h2>
                <span>{chats.length}</span>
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
                {["All", "Unread", "Starred"].map((value) => (
                  <button
                    key={value}
                    aria-pressed={filter === value}
                    onClick={() => setFilter(value)}
                  >
                    {value}
                    {value !== "All" && (
                      <small>
                        {
                          chats.filter((c) => (value === "Unread" ? c.unread > 0 : c.starred))
                            .length
                        }
                      </small>
                    )}
                  </button>
                ))}
              </div>
              <div className="messages-conversation-list">
                {!visibleChats.length && (
                  <p className="messages-no-results">No conversations match this filter.</p>
                )}
                {visibleChats.map((c) => (
                  <button
                    key={c.id}
                    className={`messages-conversation ${active === c.id ? "is-active" : ""}`}
                    style={
                      c.unread > 0 && active !== c.id ? { backgroundColor: "#edf4e9" } : undefined
                    }
                    onClick={() => open(c.id)}
                  >
                    <span className={`messages-avatar kind-${c.kind}`}>
                      {c.kind === "saved" ? (
                        <img src={profile.photo} alt="Your profile" />
                      ) : c.photo ? (
                        <img src={c.photo} alt="" />
                      ) : c.kind === "team" ? (
                        <Users size={20} />
                      ) : (
                        c.initials
                      )}
                    </span>
                    <span className="messages-conversation-copy">
                      <strong>
                        {c.name}
                        {c.starred && (
                          <Star
                            size={11}
                            fill="currentColor"
                            className="conversation-inline-marker"
                          />
                        )}
                        {c.muted && <BellOff size={11} className="conversation-inline-marker" />}
                      </strong>
                      <small>
                        {settings.messagePreviews
                          ? c.messages.at(-1)?.text ||
                            c.messages.at(-1)?.attachment?.name ||
                            (c.kind === "saved"
                              ? "Notes, links & things to keep"
                              : "Say hello and start a conversation")
                          : "Message preview hidden"}
                      </small>
                    </span>
                    <span className="messages-conversation-meta">
                      <time>{c.messages.at(-1)?.time}</time>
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
              <header className="messages-chat-heading">
                <button
                  className="messages-back"
                  aria-label="Back to conversations"
                  onClick={() => setMobileChat(false)}
                >
                  <ArrowLeft size={18} />
                </button>
                <span className={`messages-avatar kind-${conversation.kind}`}>
                  {conversation.kind === "saved" ? (
                    <img src={profile.photo} alt="Your profile" />
                  ) : conversation.photo ? (
                    <img src={conversation.photo} alt="Group photo" />
                  ) : conversation.kind === "team" ? (
                    <Users size={22} />
                  ) : (
                    conversation.initials
                  )}
                </span>
                <div>
                  <h2>{conversation.name}</h2>
                  <p>{conversation.detail}</p>
                </div>
                <div className="messages-header-tools">
                  <button
                    aria-label="Search in conversation"
                    title="Search in conversation"
                    aria-pressed={chatSearchOpen}
                    onClick={() => {
                      setChatSearchOpen((value) => !value);
                      setChatQuery("");
                    }}
                  >
                    <Search size={17} />
                  </button>
                  <button
                    aria-label="Conversation details"
                    title="Conversation details"
                    aria-pressed={infoOpen}
                    onClick={() => setInfoOpen((value) => !value)}
                  >
                    <Info size={17} />
                  </button>
                  {conversation.kind === "team" && (
                    <button
                      aria-label="Edit project group"
                      title="Edit group name & photo"
                      onClick={editGroup}
                    >
                      <Pencil size={17} />
                    </button>
                  )}
                  <button
                    aria-label="View starred messages"
                    title="Starred messages"
                    onClick={() => setToolMode("starred")}
                  >
                    <Star size={18} />
                  </button>
                </div>
                <span className="messages-chat-label">
                  {conversation.kind === "saved" ? "Only you" : "Conversation"}
                </span>
              </header>
              {chatSearchOpen && (
                <div className="messages-in-chat-search">
                  <Search size={16} />
                  <input
                    type="search"
                    autoFocus
                    aria-label="Search messages in this conversation"
                    placeholder="Search messages or attachment names…"
                    value={chatQuery}
                    onChange={(e) => setChatQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        setChatSearchOpen(false);
                        setChatQuery("");
                      }
                    }}
                  />
                  <small>{visibleMessages.length} results</small>
                  <button
                    aria-label="Close conversation search"
                    onClick={() => {
                      setChatSearchOpen(false);
                      setChatQuery("");
                    }}
                  >
                    <X size={16} />
                  </button>
                </div>
              )}
              <div
                className="messages-thread"
                aria-label="Conversation messages"
                aria-live="polite"
              >
                {!conversation.messages.length ? (
                  <div className="messages-empty">
                    <span>
                      {conversation.kind === "saved" ? (
                        <Bookmark size={34} />
                      ) : (
                        <MessageCircle size={34} />
                      )}
                    </span>
                    <h3>
                      {conversation.kind === "saved"
                        ? "A little space to save it all."
                        : `Say hello to ${conversation.name.split(" ")[0]}.`}
                    </h3>
                    <p>
                      {conversation.kind === "saved"
                        ? "Keep notes, useful links and files here, ready when you need them."
                        : "Ask a question, share an idea, or start with a simple hello."}
                    </p>
                  </div>
                ) : (
                  <>
                    <span className="messages-date-label">
                      Sample conversation · current session
                    </span>
                    {chatQuery.trim() && !visibleMessages.length && (
                      <p className="messages-no-results">No matching messages. Try another word.</p>
                    )}
                    {visibleMessages.map((m) => (
                      <div
                        id={`chat-message-${m.id}`}
                        key={m.id}
                        className={`message-row ${m.sender === "you" ? "outgoing" : "incoming"}`}
                      >
                        <div className="message-bubble">
                          <div className="message-actions">
                            <button
                              aria-label={`Reply to ${m.id}`}
                              title="Reply"
                              onClick={() => {
                                setReply(m);
                                document
                                  .querySelector<HTMLTextAreaElement>(
                                    'textarea[aria-label="Message text"]',
                                  )
                                  ?.focus();
                              }}
                            >
                              <Reply size={14} />
                            </button>
                            <button
                              aria-label={`Forward ${m.id}`}
                              title="Forward"
                              onClick={() => {
                                setForward(m);
                                setToolMode("forward");
                              }}
                            >
                              <Forward size={14} />
                            </button>
                            <button
                              aria-label={`${m.starred ? "Unstar" : "Star"} ${m.id}`}
                              title={m.starred ? "Remove star" : "Star message"}
                              aria-pressed={!!m.starred}
                              onClick={() =>
                                setChats((list) =>
                                  list.map((c) =>
                                    c.id === active
                                      ? {
                                          ...c,
                                          messages: c.messages.map((item) =>
                                            item.id === m.id
                                              ? { ...item, starred: !item.starred }
                                              : item,
                                          ),
                                        }
                                      : c,
                                  ),
                                )
                              }
                            >
                              <Star size={14} fill={m.starred ? "currentColor" : "none"} />
                            </button>
                          </div>
                          {m.forwarded && (
                            <span className="message-forwarded">
                              <Forward size={11} />
                              Forwarded
                            </span>
                          )}
                          {m.reply && (
                            <button
                              className="message-reply-quote"
                              onClick={() =>
                                document
                                  .getElementById(`chat-message-${m.reply!.id}`)
                                  ?.scrollIntoView({ behavior: "smooth", block: "center" })
                              }
                            >
                              <strong>{m.reply.sender === "you" ? "You" : m.reply.sender}</strong>
                              <span>{m.reply.text}</span>
                            </button>
                          )}
                          {conversation.kind === "team" && m.sender !== "you" && (
                            <strong className="message-sender">{m.sender}</strong>
                          )}
                          {m.text && <p dir="auto">{m.text}</p>}
                          {m.attachment && (
                            <a
                              href={m.attachment.url}
                              download={m.attachment.name}
                              className="message-file"
                            >
                              {m.attachment.image ? (
                                <img src={m.attachment.url} alt={m.attachment.name} />
                              ) : (
                                <FileText size={22} />
                              )}
                              <span>{m.attachment.name}</span>
                            </a>
                          )}
                          <footer>
                            {m.starred && (
                              <Star size={10} fill="currentColor" className="message-star-marker" />
                            )}
                            <time>{m.time}</time>
                            {m.sender === "you" && <Check size={11} aria-label="Saved locally" />}
                          </footer>
                        </div>
                      </div>
                    ))}
                  </>
                )}
                <div ref={bottom} />
              </div>
              <form
                className="messages-composer"
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                {reply && (
                  <div className="message-reply-draft">
                    <Reply size={16} />
                    <div>
                      <strong>
                        Replying to {reply.sender === "you" ? "yourself" : reply.sender}
                      </strong>
                      <p>{reply.text || reply.attachment?.name}</p>
                    </div>
                    <button type="button" aria-label="Cancel reply" onClick={() => setReply(null)}>
                      <X size={15} />
                    </button>
                  </div>
                )}
                {attachment && (
                  <div className="messages-attachment-draft">
                    <Paperclip size={13} />
                    <span>{attachment.name}</span>
                    <button
                      type="button"
                      aria-label="Remove attachment"
                      onClick={() => setAttachment(null)}
                    >
                      <X size={14} />
                    </button>
                  </div>
                )}
                {error && (
                  <p role="alert" className="text-xs text-destructive mb-2">
                    {error}
                  </p>
                )}
                <div className="messages-compose-row">
                  <button
                    type="button"
                    aria-label="Attach a file"
                    onClick={() => fileInput.current?.click()}
                  >
                    <Paperclip size={19} />
                  </button>
                  <input
                    ref={fileInput}
                    type="file"
                    className="sr-only"
                    aria-label="Choose message attachment"
                    accept="image/jpeg,image/png,image/webp,application/pdf,text/plain"
                    onChange={(e) => {
                      readFile(e.target.files?.[0]);
                      e.target.value = "";
                    }}
                  />
                  <textarea
                    aria-label="Message text"
                    placeholder={
                      active === "saved"
                        ? "Save a thought, a link, a reminder…"
                        : "Write a message…"
                    }
                    value={text}
                    maxLength={4000}
                    onChange={(e) => setText(e.target.value)}
                    onKeyDown={(e) => {
                      if (
                        settings.enterToSend &&
                        e.key === "Enter" &&
                        !e.shiftKey &&
                        !e.nativeEvent.isComposing
                      ) {
                        e.preventDefault();
                        send();
                      }
                    }}
                  />
                  <button
                    type="submit"
                    className="messages-send"
                    aria-label={active === "saved" ? "Save message" : "Send message"}
                    disabled={sending || (!text.trim() && !attachment)}
                  >
                    <Send size={18} />
                  </button>
                </div>
                <p>
                  {settings.enterToSend
                    ? `Enter to ${active === "saved" ? "save" : "send"} · Shift + Enter for a new line`
                    : "Enter for a new line · Use the send button"}
                </p>
              </form>
            </div>
            <ConversationDetails
              key={active}
              conversation={
                conversation.kind === "saved"
                  ? { ...conversation, photo: profile.photo }
                  : conversation
              }
              open={infoOpen}
              onClose={() => setInfoOpen(false)}
              onUpdate={updateConversation}
              onEditGroup={editGroup}
              onStarred={() => {
                setInfoOpen(false);
                setToolMode("starred");
              }}
              onProgress={() => {
                setInfoOpen(false);
                navigate({ to: "/project" });
              }}
              onMeeting={(request) => {
                const message: ChatMessage = {
                  id: crypto.randomUUID(),
                  text: request,
                  sender: "you",
                  time: new Date().toLocaleTimeString("en-US", {
                    timeZone: "Asia/Hebron",
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
                };
                setChats((list) =>
                  list.map((c) =>
                    c.id === active ? { ...c, messages: [...c.messages, message] } : c,
                  ),
                );
                setChatQuery("");
                requestAnimationFrame(() => bottom.current?.scrollIntoView({ block: "nearest" }));
              }}
            />
          </section>
        </main>
      </div>
      <Dialog open={groupEdit} onOpenChange={setGroupEdit}>
        <DialogContent className="messages-person-dialog">
          <DialogHeader>
            <DialogTitle>Edit project group</DialogTitle>
            <DialogDescription>
              Give your project conversation a name and a photo.
            </DialogDescription>
          </DialogHeader>
          <form
            className="message-group-form"
            onSubmit={(e) => {
              e.preventDefault();
              if (!groupName.trim()) return;
              setChats((list) =>
                list.map((c) =>
                  c.id === active && c.kind === "team"
                    ? {
                        ...c,
                        name: groupName.trim(),
                        ...(groupPhoto ? { photo: groupPhoto } : { photo: "" }),
                      }
                    : c,
                ),
              );
              setGroupEdit(false);
            }}
          >
            <div className="message-group-photo">
              <span>
                {groupPhoto ? <img src={groupPhoto} alt="New group photo" /> : <Users size={38} />}
              </span>
              <button type="button" onClick={() => groupInput.current?.click()}>
                <Camera size={14} />
                Choose photo
              </button>
              {groupPhoto && (
                <button
                  type="button"
                  onClick={() => {
                    setGroupPhoto(undefined);
                    setGroupError("");
                  }}
                >
                  Remove photo
                </button>
              )}
              <input
                ref={groupInput}
                type="file"
                className="sr-only"
                aria-label="Choose group photo"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => {
                  readGroupPhoto(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </div>
            <label htmlFor="message-group-name">
              Group name
              <input
                id="message-group-name"
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                maxLength={80}
                required
              />
            </label>
            {groupError && (
              <p role="alert" className="text-xs text-destructive">
                {groupError}
              </p>
            )}
            <p className="messages-directory-note">Changes stay during this session.</p>
            <div className="profile-edit-footer">
              <Button type="button" variant="secondary" onClick={() => setGroupEdit(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={!groupName.trim()}>
                Save Group
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>

      <MessageTools
        active={active}
        mode={toolMode}
        onClose={() => {
          setToolMode(null);
          setForward(null);
        }}
        forward={forward}
        onNavigate={(chat, message) => {
          open(chat);
          if (message)
            setTimeout(() => {
              const element = document.getElementById(`chat-message-${message}`);
              element?.scrollIntoView({ behavior: "smooth", block: "center" });
              element?.classList.add("message-highlight");
              setTimeout(() => element?.classList.remove("message-highlight"), 1800);
            }, 80);
        }}
      />
      <Dialog open={newChat} onOpenChange={setNewChat}>
        <DialogContent className="messages-person-dialog">
          <DialogHeader>
            <DialogTitle>Start a conversation</DialogTitle>
            <DialogDescription>
              Find a student or supervisor, or save a message to yourself.
            </DialogDescription>
          </DialogHeader>
          <button
            className="messages-self-choice"
            onClick={() => {
              open("saved");
              setNewChat(false);
            }}
          >
            <img src={profile.photo} alt="" />
            <span>
              <strong>{profile.name} (You)</strong>
              <small>Only you · Your personal space</small>
            </span>
            <Bookmark size={18} />
          </button>
          <label className="messages-search">
            <Search size={16} />
            <input
              aria-label="Search people"
              placeholder="Name, student number or department…"
              value={personSearch}
              onChange={(e) => setPersonSearch(e.target.value)}
            />
          </label>
          <div className="messages-people-filters">
            {["All", "Student", "Supervisor"].map((kind) => (
              <button
                key={kind}
                aria-pressed={personKind === kind}
                onClick={() => setPersonKind(kind)}
              >
                {kind === "All" ? "Everyone" : `${kind}s`}
              </button>
            ))}
          </div>
          <div className="messages-people-results">
            {matches.map((p) => (
              <button key={p.id} onClick={() => start(p)}>
                <span className={`messages-avatar kind-${p.kind}`}>{p.initials}</span>
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.detail}</small>
                </span>
                <b>{p.kind}</b>
              </button>
            ))}
            {!matches.length && (
              <p className="messages-no-results">
                No matching people. Try another name or student number.
              </p>
            )}
          </div>
          <p className="messages-directory-note">Sample directory for this local preview.</p>
        </DialogContent>
      </Dialog>
    </div>
  );
}
