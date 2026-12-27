### Fixed
- `browser.end` now gives up only the agent's control and keeps the opened page alive beside the
  pane for the person, instead of closing agent-opened pages and leaving the browser panel empty.
  Use `browser.close` to close a page and its panel.
