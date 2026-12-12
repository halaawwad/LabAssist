import { Inject, Injectable } from "@nestjs/common";
import { ThrottlerGuard } from "@nestjs/throttler";
import { AuthService } from "../../auth/services/auth.service";
@Injectable()
export class ProjectReportThrottleGuard extends ThrottlerGuard {
  @Inject(AuthService) private readonly auth!: AuthService;
  protected async getTracker(request: Record<string, any>): Promise<string> {
    // Public auth and other endpoints retain their existing IP-based abuse limits.
    // Only a verified report session may have its own quota behind a campus NAT.
    const path = String(request.originalUrl ?? request.url ?? "").split("?")[0];
    const token = request.headers?.authorization;
    if (
      /^\/v1\/projects\/[^/]+\/(?:weekly-reports|report-workspaces|report-files|report-imports|report-sources)(?:\/|$)/.test(
        path,
      ) &&
      typeof token === "string" &&
      token.startsWith("Bearer ")
    ) {
      try {
        const session = await this.auth.authenticate(token.slice(7));
        return (
          "report-account:" +
          session.account.id +
          (path.includes("/report-files")
            ? ":assets"
            : path.includes("/report-sources")
              ? ":sources"
              : path.includes("/report-imports")
                ? ":imports"
                : ":workspace")
        );
      } catch {
        /* Invalid and revoked credentials share the anonymous IP quota. */
      }
    }
    return super.getTracker(request);
  }
}
