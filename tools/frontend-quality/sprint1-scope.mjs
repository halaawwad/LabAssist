/** Explicit Sprint 1 source ownership; other department features retain their broader baseline. */
export const sprint1Groups = {
  shared: [
    "shared/auth/session-client.ts",
    "shared/auth/web-session.ts",
    "shared/auth/WebSessionBoundary.tsx",
    "shared/auth/WebAccountAccess.tsx",
    "shared/auth/useAccountAdmin.ts",
  ],
  web: [
    "shared/web/AccessLogin.tsx",
    "frontend/department/src/components/AccountAdministration.tsx",
  ],
  native: [
    "mobile/src/app/native/login.tsx",
    "mobile/src/features/auth/AccountAccessScreen.tsx",
    "mobile/src/features/auth/client.ts",
    "mobile/src/state/NativeSession.tsx",
    "mobile/src/features/department/AccountAdministration.tsx",
  ],
};
