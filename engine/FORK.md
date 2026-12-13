# melvor2sim fork

`engine/melvor2sim/` is a fork of [jtwilli/melvor2sim](https://github.com/jtwilli/melvor2sim), kept as a plain
directory (no submodule or subtree). The MIT licence is `melvor2sim/LICENSE`.

## Upstream base

Upstream commit `091ae1a0adbc5d886d73d9e517b9054e47e2879e` (2026-11-17, "Add GP planner and Combat GP tabs; cost
sightings logs properly"), the upstream head when checked on 2026-12-02. In Idle Atlas's first snapshot every file
matched that commit's blob except `read_save.py` and `unpack_melvor.py` (the first two local changes below), and no
other upstream commit matched more files.

## Local changes

- `read_save.py`: reads save versions 31, 32 (an extra per-tab flag in the bank) and 33 (the same tab
  layout plus a trailing item-to-tab assignment section that the app does not need).
- `unpack_melvor.py`: accepts a bare `.pck` pack (a file that starts with `GDPC`).
- `calculator.py`, `planner.py`: shop orders with item costs become gated conversion steps, and route stages check
  their GP spend against the balance.
- `game_api.py` (`best`): removed the unused local `gold` (ruff F841). No behaviour change.
- `read_save.py`: `write_decoded(path)` decodes one save into `paths.SAVE` and returns the state and its active bonuses; `main()` calls it
  and prints the summary. The app's backend calls it in-process. No behaviour change for the CLI.
- `calculator.py`: `action_summary` gives one action's numbers for Idle Atlas (interval, XP per action, XP/hr on
  its own and with its input chain, gross and net GP, upstream and cycle time, shop cost, raw inputs) from the
  existing `chain_row` and `expand`; `custom_rate` builds a rate row for a player-typed action with the save's
  skill-wide XP and interval bonuses and optional per-completion item inputs/outputs. `planner.py`: `xp_table(up_to)` replaces `_xp_table` (same `XP`);
  `skill_pet(skill, owned, pets)` finds the skill's base pet in the game's Pet table (the ChancePerExperience
  trigger on the skill's XP with the smallest ScaleFactor: 13,034,431 for skill pets, 104,273,167 for master
  pets) and whether the save has it; `pet_chance(xp, scale)` is 1 in ScaleFactor per XP. `calculator.py`:
  `GOLD` names the GP currency id the rates and shop costs use (`MelvorBase:GoldPieces`; a save keys it
  `GoldPieces`). No change to existing outputs.
- `tests/`: added `test_save_bank_v32.py`, `test_shop_purchase_sources.py` and `test_action_summary.py`.
- Packaging: `pyproject.toml` and `melvor2sim/__init__.py` make it the package `melvor2sim` (`pip install -e engine`;
  this replaces `requirements.txt`). Sibling imports are package-relative and the `sys.path` inserts are gone, so the
  scripts run as `python -I -m melvor2sim.<module>`; the README, docstrings and the in-game panel's `loader.gd` use
  that form. `paths.DATA_DIR` (env `MELVOR2SIM_DATA`, default `melvor2sim/data/`) is the only place a data path is
  built; every other module takes `paths.RAW`, `TABLES`, `SAVE` or `CALC`.
- README: install and command lines for the package; its "Idle Atlas integration changes" section points here.

## Pulling upstream fixes

1. Diff upstream between the base commit above and its new head:
   `git diff 091ae1a..<new> -- <files>` in a clone of upstream.
2. Apply that diff to `engine/melvor2sim/` by hand. Keep the local changes above; for new modules, make sibling
   imports package-relative and take data paths from `paths`.
3. Run `python -m unittest discover -s engine/melvor2sim/tests` and the live journeys, then update the base commit
   here.
