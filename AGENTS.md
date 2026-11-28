# AGENTS.md

This file defines stable agent behavior, independent of task progress. Modify it only when the user requests a change to these instructions.

## Change Discipline

- Make the smallest maintainable change that fully satisfies the request.
- Follow existing structure and naming conventions; reuse types, tools, and implementations.
- Avoid unrelated refactoring or reorganization. Remove obsolete code when replacing an implementation.
- Abstract only current responsibilities. Do not add layers for hypothetical extensions.

## Coding Style

- Prioritize readability. Choose names and structure that make the code's intent and flow easy to follow.
- Use blank lines to separate meaningful steps within a method. Keep related statements together when they contribute to the same calculation, decision, or action.

## Commit Discipline

- Use Conventional Commits with Korean descriptions.
- Check the working tree for existing changes at the start of a task. Before committing, review the staged diff and include only changes that belong to the task, even when edits share a file.
- Choose commit boundaries by meaningful, validated milestones. Group related edits across turns when they serve one milestone. A single turn may produce several commits when it completes distinct milestones.

## Design and Contracts

- Keep UI/UX, system logic, and data definitions separate.
- Let the engine determine legal actions and resolve their effects. The UI presents available choices and returns the player's selection.
- Preserve card identities and battle outcomes when porting existing mechanics. Document intentional changes to those contracts.
- Define values that represent game rules or tuning parameters in the constants or settings file for the feature that owns them. Use the named definition wherever the rule applies, including comparisons.
- Define data shared across files in one place and reuse it wherever it has the same meaning. Keep other implementation details close to their use.
- Do not hide errors. Translate them meaningfully at boundaries and preserve diagnostic evidence.

## Analysis and Preservation

- Preserve `original-app/` as the reference for inherited card data and battle behavior. Run experiments on separate copies.
- Support findings with reproducible observations. Use isolated browser data when investigating saves or imports.

## Validation and Reporting

- Verify rule changes with reproducible game scenarios and UI changes in the affected browser flow. Preserve existing validation criteria.
- For documentation changes, check the content and references.
- Report changes, checks performed, and remaining limitations concisely in Korean. Distinguish automated checks from manual browser play.
