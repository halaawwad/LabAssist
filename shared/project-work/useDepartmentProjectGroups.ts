import type { Workbook, Column } from "../department/workbook";
import type { ImportReview } from "../department/records";
import { useCallback, useEffect, useRef, useState } from "react";
import { ApiError, type Account, type SessionClient } from "../auth/session-client";
import type { ProjectGroupInput, ProjectGroupList } from "../contracts/project-work";
import type { DepartmentAccount, DepartmentGroup } from "../department/records";

const path = "/department/project-groups";

export function useDepartmentProjectGroups(client: SessionClient | null, active: boolean) {
  const [data, setData] = useState<ProjectGroupList>();
  const [allAccounts, setAccounts] = useState<DepartmentAccount[]>([]);
  const [loadFailed, setLoadFailed] = useState(false);
  const [saving, setSaving] = useState(false);
  const [termSelection,setTermSelection] = useState<string>();
  const sequence = useRef(0);
  const busy = useRef(false);

  const reload = useCallback(async () => {
    if (!client || !active) return;
    const version = ++sequence.current;
    setLoadFailed(false);
    try {
      const [result, people] = await Promise.all([
        client.authorizedRequest<ProjectGroupList>(path),
        client.authorizedRequest<Account[]>("/accounts"),
      ]);
      if (version !== sequence.current) return;
      setData(result);
      setAccounts(
        people
          .filter((person) => person.role !== "DEPARTMENT_HEAD")
          .map<DepartmentAccount>((person) => ({
            id: person.id,
            name: person.fullName,
            email: person.email,
            number: person.universityNumber ?? person.employeeNumber ?? "",
            demoIdentity: person.demoIdentity,
            role:
              person.role === "STUDENT"
                ? "Student"
                : person.role === "SUPERVISOR"
                  ? "Supervisor"
                  : "Workshop Manager",
            active: person.status === "ACTIVE",
            status:
              person.status === "ACTIVE" ||
              person.status === "PENDING_ACTIVATION" ||
              person.status === "REFERENCE_ONLY"
                ? person.status
                : "DISABLED",
            linked: false,
            invited: false,
          })),
      );
    } catch {
      if (sequence.current === version) setLoadFailed(true);
    }
  }, [client, active]);

  useEffect(() => {
    if (!active) return;
    void reload();
    return () => {
      sequence.current++;
    };
  }, [active, reload]);

  const terms=data?.terms ?? [...new Map((data?.groups??[]).map(group=>[group.termId,{id:group.termId,name:group.termName,readOnly:!data?.openTerms.some(term=>term.id===group.termId)}])).values()];
  const selectedTermId=terms.some(term=>term.id===termSelection)?termSelection:data?.openTerms[0]?.id??terms[0]?.id;
  const selectedTerm=terms.find(term=>term.id===selectedTermId);
  const readOnly=selectedTerm?.readOnly ?? false;
  const memberIds=data?.roster?.filter(member=>member.termId===selectedTermId && (readOnly||!member.leftAt)).map(member=>member.accountId);
  const accounts=memberIds ? allAccounts.filter(account=>memberIds.includes(account.id)) : allAccounts;
  async function changeMembership(accountId:string,remove=false) {
    if(!client||!selectedTermId||readOnly||busy.current)throw Error('Select an active semester.');
    busy.current=true;setSaving(true);
    try { await client.authorizedRequest(path+'/terms/'+selectedTermId+'/people/'+accountId,remove?'DELETE':'POST');await reload(); }
    catch(cause){throw Error(cause instanceof ApiError&&cause.status===409?'Reassign this person’s active groups before removing them from the semester.':'Could not update semester membership. Refresh and retry.');}
    finally{busy.current=false;setSaving(false);}
  }
  async function save(group: DepartmentGroup, confirmedTransfer: boolean) {
    if (!client || busy.current || !group.termId) return false;
    const input: ProjectGroupInput = {
      title: group.title ?? "",
      projectNumber: group.projectNumber ?? "",
      termId: group.termId,
      studentIds: group.studentIds,
      supervisorIds: group.supervisorIds,
      studentSupervisors: group.studentIds.map((studentId) => ({ studentId, supervisorId: group.studentSupervisors?.find((a) => a.studentId === studentId && group.supervisorIds.includes(a.supervisorId ?? ""))?.supervisorId ?? (group.supervisorIds.length === 1 ? group.supervisorIds[0]! : "") })),
      confirmedTransfer,
      expectedUpdatedAt: group.updatedAt,
    };
    busy.current = true;
    setSaving(true);
    try {
      await client.authorizedRequest(
        group.updatedAt ? path + "/" + group.id : path,
        group.updatedAt ? "PATCH" : "POST",
        input,
      );
      await reload();
      return true;
    } catch (error) {
      if (error instanceof ApiError && error.status === 409) {
        throw Error(
          "The group changed, the code is taken, or a transfer needs confirmation. Refresh groups and try again.",
        );
      }
      throw Error("Could not save. Check the term, team size, and supervisor capacity.");
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }

  async function importWorkbook(
    workbook: Workbook,
    mapping: Record<Column, number>,
    keepExisting: string[],
    transfers: boolean,
  ) {
    if (!client || busy.current) throw Error("Wait for the current operation to finish.");
    const termId = selectedTermId;
    if(readOnly) throw Error("Previous semesters are read-only. Select the current semester for import.");
    if (!termId) throw Error("No active term is available for import.");
    busy.current = true;
    setSaving(true);
    try {
      const payload = { workbook, mapping, keepExisting, transfers, termId };
      const preview = await client.authorizedRequest<ImportReview>(path + "/import", "POST", {
        ...payload,
        confirm: false,
      });
      if (preview.errors.length || preview.rows.some((row) => row.errors.length)) return preview;
      const result = await client.authorizedRequest<ImportReview>(path + "/import", "POST", {
        ...payload,
        confirm: true,
      });
      if (!result.errors.length && !result.rows.some((row) => row.errors.length)) await reload();
      return result;
    } finally {
      busy.current = false;
      setSaving(false);
    }
  }
  return {
    groups: (data?.groups ?? []).filter(group=>!selectedTermId||group.termId===selectedTermId),
    allGroups: data?.groups ?? [],
    openTerms: (data?.openTerms ?? []).filter(term=>term.id===selectedTermId),
    allAccounts,terms,selectedTermId,selectedTerm,readOnly,memberIds,
    setSelectedTermId:(id:string)=>{if(!busy.current)setTermSelection(id);},
    addToTerm:(id:string)=>changeMembership(id),
    removeFromTerm:(id:string)=>changeMembership(id,true),
    accounts,
    saving,
    loadFailed,
    reload,
    save,
    importWorkbook,
  };
}
