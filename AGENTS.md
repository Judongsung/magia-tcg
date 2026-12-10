# AGENTS.md

This file defines stable agent behavior, independent of task progress. Modify it only when the user requests a change to these instructions.

## Change Discipline

- Make the smallest maintainable change that fully satisfies the request.
- Follow existing structure and naming conventions; reuse types, tools, and implementations.
- Avoid unrelated refactoring or reorganization. Remove obsolete code when replacing an implementation.
- Abstract only current responsibilities. Do not add layers for hypothetical extensions.

## Coding Style

- Prioritize readability. Choose names and structure that make the code's intent and flow easy to follow.
- Group related declarations, leave a blank line before the logic that uses them, and separate a standalone return from the previous step with a blank line. A single-statement guard can stay on one line.
- Give meaningful identifiers a named constant even when their value is a string. This includes game rules, action and event IDs, storage keys, and UI states. DOM markup and selectors, diagnostic messages, and test examples may use literals directly.
- Name fixed constants and their named members in `UPPER_SNAKE_CASE`. Keep serialized values, data fields, and dictionary keys that match external IDs in their contract spelling.
- Keep a constant used by one file near its use. Put shared identifiers and independently adjustable balance settings in the owning feature's file under `src/constants/`.
- Prefer keyed handler maps for dispatch. Use a `switch` only when it offers a clear advantage over a handler map.

## Commit Discipline

- Use Conventional Commits with Korean descriptions.
- Check the working tree for existing changes at the start of a task. Before committing, review the staged diff and include only changes that belong to the task, even when edits share a file.
- Choose commit boundaries by meaningful, validated milestones. Group related edits across turns when they serve one milestone. A single turn may produce several commits when it completes distinct milestones.

## Design and Contracts

- Keep UI/UX, system logic, and data definitions separate.
- Consult [the effect development guide](docs/effect-development-guide.md) before adding or changing battle effects. Update it in the same change when its design principles or workflow change.
- Consult [the text style guide](docs/text-style-guide.md) when writing or editing in-game text.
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
