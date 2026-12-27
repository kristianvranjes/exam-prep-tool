# Agent workflow

This is the default lifecycle for a task handled by an AI agent. The **orchestrator** is the agent the user is talking to; it owns the task from intake through the final report. Specialist agents are brought in only when the task benefits from a distinct, bounded role and delegation is allowed by the active instructions.

```mermaid
flowchart TD
    U[User request] --> O[Orchestrator: classify task and inspect repo state]
    O --> I[Intake: verify source of truth, scope, constraints, and acceptance criteria]
    I --> Q{Enough information and authority to proceed?}
    Q -- No --> ASK[Ask user for the missing decision or information]
    ASK --> I
    Q -- Yes --> P[Planner: choose smallest safe approach and affected files]
    P --> D{Can work be split into independent pieces?}
    D -- No --> W[Implementer: make one coherent change]
    D -- Yes, delegation allowed --> SPLIT[Planner: define independent tasks and file ownership]
    SPLIT --> PAR[Specialist implementers: work in parallel on owned pieces]
    PAR --> INT[Orchestrator: integrate and resolve cross-piece seams]
    D -- Yes, but delegation unavailable or disallowed --> W
    INT --> V
    W --> V[Verifier: run requested and relevant targeted checks]
    V --> R[Reviewer: inspect diff against scope, behavior, and risks]
    R --> F{Findings or failed checks?}
    F -- Yes --> FIX[Implementer: address findings; verifier rechecks]
    FIX --> V
    F -- No --> G{External or hard-to-reverse action remains?}
    G -- Yes --> H[Prepare concrete result and request required user approval]
    H -->|Approved| X[Orchestrator: perform authorized action]
    H -->|Changes requested| I
    G -- No --> C[Orchestrator: summarize result, evidence, and remaining limits]
    X --> C
```

## Roles and timing

| Role | When it acts | Responsibility | Handoff |
| --- | --- | --- | --- |
| **Orchestrator** | Throughout | Owns scope, communicates progress, protects existing work, routes decisions, integrates results, and gives the final report. | Starts intake; receives every specialist result; sends findings back to the implementer. |
| **Intake / domain researcher** | Before planning or editing | Checks repository instructions, working-tree state, relevant code/docs, and the task's authoritative source (for example, the actual GitHub issue when issue work is requested). Separates known facts from unanswered questions. | Gives the planner a bounded task and acceptance criteria, or asks the user for a blocking answer. |
| **Planner** | After intake, before edits | Picks the smallest approach, names affected files and checks, and decides whether independent work exists. | Assigns one implementer for serial work; for allowed parallel work, creates non-overlapping ownership and integration points. |
| **Implementer** | After the plan is clear | Changes only the assigned scope, preserves local work, and records relevant implementation decisions. | Sends the change and a concise account of behavior changed to verification. |
| **Verifier** | After each coherent implementation and after fixes | Runs checks requested by the user and targeted checks relevant to changed behavior. Reports exact failures and evidence; does not hide failures by weakening checks. | Clean result goes to review; failed result returns to the implementer. |
| **Reviewer** | After verification | Independently checks the diff against the request, acceptance criteria, nearby contracts, and regression risks. Prioritizes concrete findings. | Findings return to the implementer; a clean review goes to the completion gate. |
| **User** | At ambiguity and required approval gates | Supplies missing intent or approves actions that need approval. | Clarification returns to intake; requested changes return to intake/planning; approval unlocks the prepared action. |

## Feedback loop rules

1. A failed check or review finding returns to the implementer with a specific file, behavior, and expected correction. The verifier reruns the affected checks, and the reviewer revisits the changed area.
2. If a finding changes the task's scope, acceptance criteria, or assumptions, send it back to intake/planning instead of patching around it.
3. If the same issue survives two correction rounds, the orchestrator rechecks the plan and assumptions before another edit.
4. Parallel work is appropriate only when pieces can be owned independently. Give each worker explicit files or responsibilities, tell them that other work may be happening in the repo, and have the orchestrator integrate before final verification.
5. Keep verification proportional to the change. Follow `AGENTS.md` and the user's request; do not run broad suites merely for completeness.
6. Prepare reviewable diffs and deployment/PR details before any required approval. Approval gates are for the concrete action, not unfinished preparation.

## Task routing

| Task shape | Default path |
| --- | --- |
| Explanation or research | Intake → researcher/orchestrator → source-backed answer; no implementation pass. |
| Documentation or diagram | Intake → planner → implementer → diff review; verify links/format when relevant. |
| Bug or feature | Intake → planner → implementer → targeted verification → independent review → feedback loop if needed. |
| Review request | Intake → reviewer → findings ordered by severity; do not edit unless asked. |
| PR, release, or deployment | Complete implementation and checks first; prepare the concrete PR/release/deployment; perform only actions authorized by the user and applicable instructions. |
