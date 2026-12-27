-- Deja los permisos normales: reanuda las escrituras, o los fija después de una migración.
-- Requiere permissions.sql en la misma sesión y, si hay una pausa, runvista.previous_api = 'stopped'.
SELECT pg_temp.runvista_restore() AS result;
