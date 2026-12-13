-- name: roster :many
-- scope: team :workspace
SELECT * FROM seats WHERE workspace = :workspace ORDER BY id;

-- name: pin :exec
-- scope: team :workspace
INSERT INTO seats (workspace, agent, label, role, shape, hue, eyes, starters, section, ongoing)
SELECT :workspace, :agent, :label, :role, :shape, :hue, :eyes, :starters, :section, :ongoing
WHERE (SELECT COUNT(*) FROM seats WHERE workspace = :workspace) < 48
ON CONFLICT(workspace, agent) DO NOTHING;

-- name: change :exec
-- scope: team :workspace
UPDATE seats SET label=:label, role=:role, shape=:shape, hue=:hue, eyes=:eyes,
  starters=:starters, section=:section, ongoing=:ongoing, revision=revision+1
WHERE workspace=:workspace AND id=:id AND revision=:revision;

-- name: unpin :exec
-- scope: team :workspace
DELETE FROM seats WHERE workspace=:workspace AND id=:id AND revision=:revision AND bookmark=:bookmark;

-- name: remember :exec
-- scope: team :workspace
UPDATE seats SET bookmark=:session
WHERE workspace=:workspace AND id=:id AND ongoing=1 AND bookmark=:previous;

-- name: project_for_chat :many
SELECT * FROM seats WHERE workspace IN (
  SELECT workspace FROM seats WHERE bookmark=:session AND bookmark <> '' AND workspace <> ''
  ORDER BY id LIMIT 1
) ORDER BY id;
