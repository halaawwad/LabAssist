import { expect, it } from "vitest";
import { reviewState } from "../../../frontend/supervisor/src/state/supervisor/useFinalReportReviews";
it("adapts API timestamps to the existing review calendar fields without invalid dates", () => {
  const review = reviewState({
    project: { id: "p" },
    final: {
      submissions: [
        {
          id: "s",
          state: "SUBMITTED",
          submittedAt: "2026-12-03T12:20:30.000Z",
          reviewedAt: "2026-12-03T13:30:00.000Z",
        },
      ],
    },
    opened: {
      feedback: [
        {
          id: "f",
          body: "Check measurements",
          createdBy: "sup",
          createdAt: "2026-12-03T13:30:00.000Z",
          decision: "NEEDS_CHANGES",
        },
      ],
    },
  } as any);
  expect(review.feedback[0].date).toBe("2026-12-03");
  expect(review.submissions[0].reviewedAt).toBe("2026-12-03");
  expect(review.submissions[0].submittedAt).toBe("2026-12-03T12:20:30.000Z");
});
