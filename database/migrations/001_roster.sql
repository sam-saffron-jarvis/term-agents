CREATE TABLE seats (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  workspace TEXT NOT NULL CHECK(length(workspace) <= 256),
  agent TEXT NOT NULL CHECK(length(agent) BETWEEN 1 AND 128),
  label TEXT NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
  role TEXT NOT NULL CHECK(length(role) <= 120),
  shape INTEGER NOT NULL CHECK(shape BETWEEN 0 AND 7),
  hue INTEGER NOT NULL CHECK(hue BETWEEN 0 AND 8),
  eyes INTEGER NOT NULL CHECK(eyes BETWEEN 0 AND 3),
  starters TEXT NOT NULL CHECK(length(starters) <= 1400),
  section TEXT NOT NULL DEFAULT '' CHECK(length(section) <= 40),
  ongoing INTEGER NOT NULL DEFAULT 1 CHECK(ongoing IN (0,1)),
  bookmark TEXT NOT NULL DEFAULT '' CHECK(length(bookmark) <= 256),
  revision INTEGER NOT NULL DEFAULT 1,
  UNIQUE (workspace, agent)
) STRICT;

CREATE INDEX seat_bookmarks ON seats(bookmark) WHERE bookmark <> '';
