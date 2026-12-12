import { useEffect, useState } from "react";
import type { SessionClient } from "../auth/session-client";
import type { SupervisorLearningPlan } from "../contracts/learning-hub";
import { supervisedLearningPlans } from "./client";

/** Read-only approved Learning Hub plans of the signed-in supervisor's projects, keyed by project id. */
export function useSupervisedLearningPlans(client: SessionClient, enabled = true) {
  const [plans, setPlans] = useState<Record<string, SupervisorLearningPlan>>({});
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    supervisedLearningPlans((path, method, body) => client.authorizedRequest(path, method, body)).then(
      (list) => {
        if (!active) return;
        setPlans(Object.fromEntries(list.map((plan) => [plan.projectId, plan])));
        setFailed(false);
      },
      () => active && setFailed(true),
    );
    return () => {
      active = false;
    };
  }, [client, enabled]);
  return { plans, failed };
}
