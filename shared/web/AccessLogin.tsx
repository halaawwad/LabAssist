import { demoStudents } from "./domain";
import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, Eye, EyeOff, LockKeyhole, UserRound } from "lucide-react";
import { LabAssistBrand } from "./LabAssistBrand";
import "./access-login.css";
import workshopScene from "../../frontend/student/src/assets/login-workshop-backlight-sage.png";
import { openDepartment } from "../../frontend/student/src/lib/departmentUrl";
import {
  clearPendingDemo,
  installDemoBridge,
  isDemoBridgeFrame,
  isDemoRole,
  prepareDemoSignIn,
  type DemoRole,
} from "./demoSession";
import {
  apiMode,
  webClient,
  webAuthMessage,
  portalUrl,
  homePath,
  roleCode,
  type WebRole,
} from "../auth/web-session";
const roles = [
  {
    id: "student",
    label: "Student",
    identifier: "University email",
    example: demoStudents[0]!.email,
    number: "8-digit student number",
  },
  {
    id: "supervisor",
    label: "Supervisor",
    identifier: "University number",
    example: "1024",
    number: "4 digits",
  },
  {
    id: "workshop",
    label: "Workshop Manager",
    identifier: "Employee number",
    example: "10001",
    number: "5 digits",
  },
  {
    id: "department",
    label: "Department Head",
    identifier: "University number",
    example: "0",
    number: "Department administration",
  },
];
export function AccessLogin({ portalRole = "student" }: { portalRole?: WebRole }) {
  const real = apiMode(import.meta.env);
  const [role, setRole] = useState<DemoRole>(portalRole),
    [identifier, setIdentifier] = useState(""),
    [password, setPassword] = useState(""),
    [reveal, setReveal] = useState(false),
    [error, setError] = useState(""),
    [phase, setPhase] = useState("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const bridge = !real && isDemoBridgeFrame();
  useEffect(() => {
    if (bridge) return installDemoBridge(import.meta.env);
    const params = new URLSearchParams(window.location.search);
    const requested = params.get("role");
    if (!real && isDemoRole(requested)) {
      setRole(requested);
      if (params.get("signedOut") === "1") {
        setSignedOut(true);
        try {
          clearPendingDemo(requested);
        } catch {
          setError("Browser storage is unavailable. Allow local storage before using this demo.");
        }
      }
    }
    return undefined;
  }, [bridge, real]);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const current = roles.find((r) => r.id === role)!;
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (role === "student" && !/^\S+@\S+\.\S+$/.test(identifier.trim())) {
      setError(`Enter a valid ${current.identifier.toLowerCase()}.`);
      return;
    }
    if (
      (role === "supervisor" && !/^\d{4}$/.test(identifier)) ||
      (role === "workshop" && !/^\d{5}$/.test(identifier))
    ) {
      setError(`Enter your ${current.number.toLowerCase()} number.`);
      return;
    }
    if (real) {
      if (role !== portalRole) {
        try { window.location.assign(portalUrl(role, import.meta.env)); }
        catch (cause) { setError(cause instanceof Error ? cause.message : "Portal URL is not configured."); }
        return;
      }
      setError("");
      setPhase("connecting");
      try {
        await webClient(import.meta.env).login(
          roleCode[role],
          identifier.trim().toLowerCase(),
          password,
        );
        window.location.assign(homePath(role));
      } catch (cause) {
        setError(webAuthMessage(cause));
        setPhase("idle");
      }
      return;
    }
    if (identifier.trim().toLowerCase() !== current.example || password !== "Noor123!") {
      setError("Check your login details. Use the demo details below to try this preview.");
      return;
    }
    setError("");
    setPhase("connecting");
    timer.current = setTimeout(() => {
      setPhase("success");
      timer.current = setTimeout(() => {
        try {
          const destination = prepareDemoSignIn(role, import.meta.env);
          if (role === "department") openDepartment(destination);
          else window.location.assign(destination);
        } catch (cause) {
          setError(cause instanceof Error ? cause.message : "Could not open the demo workspace.");
          setPhase("idle");
        }
      }, 650);
    }, 1100);
  }
  if (bridge) return null;
  return (
    <main className={`access-login access-${phase}`}>
      <div className="access-grid" aria-hidden="true" />
      <svg
        className="access-background-circuit"
        viewBox="0 0 1600 900"
        preserveAspectRatio="xMidYMid slice"
        aria-hidden="true"
      >
        {[
          "M0 125 H65 L120 70 H370 L395 45 H650",
          "M0 150 H80 L135 95 H350",
          "M1600 155 H1530 L1470 95 H1240 L1205 60 H1000",
          "M1600 180 H1515 L1455 120 H1340",
          "M0 720 H80 L130 770 H310 L350 810 H580",
          "M0 745 H65 L115 795 H285",
          "M1600 735 H1525 L1470 790 H1310 L1275 825 H1080",
          "M1600 760 H1540 L1485 815 H1370",
        ].map((d, i) => (
          <g key={d} style={{ animationDelay: `${i * 0.7}s` }}>
            <path className="access-background-track" d={d} />
            <path className="access-background-signal" d={d} pathLength="100" />
          </g>
        ))}
        {[
          [350, 95],
          [650, 45],
          [1000, 60],
          [1340, 120],
          [285, 795],
          [580, 810],
          [1080, 825],
          [1370, 815],
        ].map(([cx, cy]) => (
          <circle key={`${cx}-${cy}`} cx={cx} cy={cy} r="4" />
        ))}
      </svg>
      <div className="access-layout">
        <div className="access-topbar">
          <a className="access-brand" href="/">
            <LabAssistBrand login />
          </a>
          <nav className="access-roles" aria-label="Account role">
            {roles.map((r) => (
              <button
                key={r.id}
                type="button"
                aria-pressed={role === r.id}
                disabled={phase !== "idle"}
                onClick={() => {
                  if (real && r.id !== portalRole) {
                    try { window.location.assign(portalUrl(r.id as WebRole, import.meta.env)); }
                    catch (cause) { setError(cause instanceof Error ? cause.message : "Portal URL is not configured."); }
                    return;
                  }
                  setRole(r.id as DemoRole);
                  setIdentifier("");
                  setPassword("");
                  setError("");
                }}
              >
                {r.label}
              </button>
            ))}
          </nav>
          <span className="access-top-note">YOUR CONNECTED WORKSPACE</span>
        </div>
        <img
          className="access-workshop-art"
          src={workshopScene}
          alt="Electronics workbench with a desk lamp, laptop, microcontroller and connected breadboard"
        />
        <div className="access-lab-motion" aria-hidden="true">
          <span className="access-led-halo" />
          <span className="access-lamp-halo" />
          <svg viewBox="0 0 1748 1020" preserveAspectRatio="none">
            <defs>
              <filter id="access-current-glow" x="-50%" y="-100%" width="200%" height="300%">
                <feGaussianBlur stdDeviation="2" />
              </filter>
            </defs>
            {[
              "M143 837 H215 L253 875 H316",
              "M143 861 H209 L247 900 H315 L338 914 H422",
              "M970 492 H1030 L1060 522 H1115 L1143 548 H1195",
            ].map((path, i) => (
              <g key={path} style={{ animationDelay: `${i * 1.4}s` }}>
                <path className="access-current-bloom" d={path} pathLength="100" />
                <path className="access-current" d={path} pathLength="100" />
              </g>
            ))}
          </svg>
        </div>
        <section className="access-card">
          <header>
            <span className="access-eyebrow">YOUR ACCESS CARD</span>
            <span className="access-card-status">
              <i />
              {real
                ? "Account access"
                : phase === "success"
                  ? "Demo connected"
                  : "Local demo workspace"}
            </span>
          </header>
          <h2>
            Welcome Back<span>.</span>
          </h2>
          <p>Sign in to your LabAssist workspace.</p>
          <form aria-label="Workspace login" onSubmit={submit}>
            <label htmlFor="access-id">{current.identifier}</label>
            <div className={"access-input " + (error ? "invalid" : "")}>
              <UserRound size={18} />
              <input
                id="access-id"
                aria-invalid={!!error}
                aria-describedby={error ? "access-error" : undefined}
                required
                value={identifier}
                disabled={phase !== "idle"}
                autoComplete="username"
                inputMode={role === "supervisor" || role === "workshop" ? "numeric" : "email"}
                placeholder={role === "student" ? "s12345678@stu.najah.edu" : current.example}
                onChange={(e) => {
                  setIdentifier(e.target.value);
                  setError("");
                }}
              />
            </div>
            <label htmlFor="access-password">Password</label>
            <div className={"access-input " + (error ? "invalid" : "")}>
              <LockKeyhole size={18} />
              <input
                id="access-password"
                placeholder="Password"
                required
                value={password}
                disabled={phase !== "idle"}
                type={reveal ? "text" : "password"}
                autoComplete="current-password"
                onChange={(e) => {
                  setPassword(e.target.value);
                  setError("");
                }}
              />
              <button
                type="button"
                aria-label={reveal ? "Hide password" : "Show password"}
                onClick={() => setReveal(!reveal)}
              >
                {reveal ? <EyeOff size={18} /> : <Eye size={18} />}
              </button>
            </div>
            {error && (
              <p className="access-error" role="alert" id="access-error">
                {error}
              </p>
            )}
            <button className="access-submit" disabled={phase !== "idle"}>
              {phase === "success" ? (
                <>
                  <Check size={20} />
                  Demo ready
                </>
              ) : phase === "connecting" ? (
                "Connecting your workspace - "
              ) : (
                <>
                  Log in
                  <ArrowRight size={19} />
                </>
              )}
            </button>
          </form>
          {!real && (
            <>
              <button
                className="access-demo"
                disabled={phase !== "idle"}
                onClick={() => {
                  setIdentifier(current.example);
                  setPassword("Noor123!");
                  setError("");
                }}
              >
                Use demo details <ArrowRight size={15} />
              </button>
              <div className="access-demo-details">
                {signedOut && (
                  <p role="status">Signed out. Your saved demo records remain on this device.</p>
                )}
                <p>
                  Demo: <strong>{current.example}</strong> · <strong>Noor123!</strong>
                </p>
                <p>Local preview only. No backend authentication or secure authorization.</p>
              </div>
            </>
          )}
          {real && (
            <a href="/login?access=forgot-password" className="access-demo">
              Forgot password?
            </a>
          )}
          <footer>
            <span>{current.number}</span>
            <span>BUILD - LEARN - CONNECT</span>
          </footer>
        </section>
      </div>
    </main>
  );
}
