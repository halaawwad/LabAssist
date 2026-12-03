# Repository cohorts: 25 current and 15 previous projects

The runtime development seed uses `backend/api/shared-data/20261202171300_repository_cohorts.json` and its versioned CJS update. `groups.json` records each source group and its files; `workspace.json` contains the corresponding data rows. The previous `repository-demo` name-overlay is historical and is no longer part of the runtime demo command.

- Current cohort: the existing CropBot identity for Noor and Hala, plus 24 distinct published repository groups.
- Previous cohort: 15 distinct earlier repository groups, retaining each original author list and supervisor list.
- Archive reports: one final report record, one presentation record and two explicitly synthetic weekly examples per previous project (60 records).
- 152 original file references remain attached to their own source projects. Original PDFs, DOCX and presentations are linked from the official repository rather than republished as generated documents.

The source is the Computer Engineering / Hardware collection at An-Najah:
https://repository.najah.edu/collections/15d6ab60-d6dd-4333-bb0a-2db1a16d5a77
Metadata was fetched from the repository API on 2026-12-02. The ATM, glove-wheelchair, Cocktail Production Line and String Art report covers were also checked for supervision/member information. Raw source spellings are retained in provenance; display names remove surrounding punctuation. Both supervisors are retained where the source lists two.

Published titles, authors, supervisors, issue dates and file references are sourced. Abstract text is an adapted summary; the original abstract is linked. Missing sections, example slides, tasks, weekly progress, registration states, account numbers, emails and operational dates are demonstration data, never original university records. No experimental results, grades or genuine supervisor approvals are fabricated. The current cohort is a registration simulation, not a claim that these published projects are still being registered at the university.

Existing account IDs, passwords, activation states, memberships and CropBot expenses remain intact. The update restores CropBot's name and labels its crop-monitoring placeholder for completion by Noor and Hala. New sourced-person accounts are pending activation and contain synthetic identifiers; their generated addresses are not verified contact details and no invitations are sent by the import.

Set `SHARED_PROJECT_DATA=true` in the root local environment and run:

```sh
docker compose up -d --build db-update
```

The updater is transactional, immutable and idempotent. Conflicting local edits abort the update instead of being overwritten. Imported cohort reports use a separate, narrowly scoped importer; generic private-report export remains excluded. `npm --prefix backend/api run db:demo:create` now creates a separate empty demo database from the same baseline, migrations and shared updates, rather than generating a second set of unrelated groups.

Verification:

```sh
npm --prefix backend/api run test:shared-data
```

Tests verify exact counts, membership identities, supervisor relationships, source/file domains, original-group separation, protected report scope and synthetic-content labels. Fresh-database and operational replay checks also verify account/finance preservation.

University identities are corrected only from the author-and-number evidence in student-identities.json. Unresolved repository students retain technical demo login identifiers for authentication constraints; these identifiers remain synthetic and, per the user’s development preference, are displayed and exported as stored. Email addresses derived from a confirmed number follow the app login convention and do not prove mailbox ownership. Existing account IDs, passwords, activation status and project history are preserved. Midibot contains a seven-digit number and conflicting author-number associations and is intentionally unresolved.
